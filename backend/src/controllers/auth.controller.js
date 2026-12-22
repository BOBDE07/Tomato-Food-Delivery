import { User } from "../models/user.model.js";
import tokenGenerate from "../utils/token.js";
import sendOtp from "../utils/sendMail.util.js";

const MAX_OTP_ATTEMPTS = 5;
const RESET_WINDOW_MS = 10 * 60 * 1000; // 10 minutes after OTP verification to set new password
const ALLOWED_ROLES = ["user", "owner", "deliveryBoy"];

const COOKIE_OPTIONS = {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
};

// Always return an explicit safe subset of user fields
const sanitizeUser = (user) => ({
    _id: user._id,
    fullname: user.fullname,
    email: user.email,
    mobileNumber: user.mobileNumber,
    role: user.role,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
});

const userRegister = async (req, res) => {
    try {
        const { fullname, email, password, mobileNumber, role } = req.body;

        if (
            [fullname, email, password, mobileNumber].some(
                (field) => !field?.toString().trim()
            )
        ) {
            return res.status(400).json({
                success: false,
                message: "All fields are required.",
            });
        }

        const normalizedEmail = email.trim().toLowerCase();
        const normalizedMobile = String(mobileNumber).trim();
        const assignedRole = role ? String(role).trim() : "user";

        if (!/^\d{10}$/.test(normalizedMobile)) {
            return res.status(400).json({
                success: false,
                message: "Mobile number must be exactly 10 digits.",
            });
        }

        if (String(password).length < 6) {
            return res.status(400).json({
                success: false,
                message: "Password must be at least 6 characters.",
            });
        }

        if (!ALLOWED_ROLES.includes(assignedRole)) {
            return res.status(400).json({
                success: false,
                message: `Invalid role. Allowed roles: ${ALLOWED_ROLES.join(", ")}.`,
            });
        }

        const existingUser = await User.findOne({
            $or: [{ email: normalizedEmail }, { mobileNumber: normalizedMobile }],
        });

        if (existingUser) {
            return res.status(409).json({
                success: false,
                message: "User is already registered with this email or mobile number.",
            });
        }

        // Pass raw password — user.model.js pre('save') hook hashes it automatically
        const user = await User.create({
            fullname: fullname.trim(),
            email: normalizedEmail,
            password,
            mobileNumber: normalizedMobile,
            role: assignedRole,
        });

        const token = await tokenGenerate(user._id);

        res.cookie("token", token, COOKIE_OPTIONS);

        return res.status(201).json({
            success: true,
            message: "User registered successfully.",
            user: sanitizeUser(user),
            token,
        });
    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({
                success: false,
                message: "Email or mobile number is already registered.",
            });
        }

        if (error.name === "ValidationError") {
            const firstMessage = Object.values(error.errors)[0]?.message;
            return res.status(400).json({
                success: false,
                message: firstMessage || "Validation failed.",
            });
        }

        console.error("Error while registering user:", error);
        return res.status(500).json({
            success: false,
            message: "Internal server error while creating user.",
        });
    }
};

const userLogin = async (req, res) => {
    try {
        const { email, password, mobileNumber } = req.body;

        if ((!email?.trim() && !mobileNumber?.toString().trim()) || !password) {
            return res.status(400).json({
                success: false,
                message: "Email or mobile number and password are required.",
            });
        }

        const query = email?.trim()
            ? { email: email.trim().toLowerCase() }
            : { mobileNumber: String(mobileNumber).trim() };

        // Explicitly opt in to password because schema has select: false
        const user = await User.findOne(query).select("+password");

        if (!user) {
            return res.status(401).json({
                success: false,
                message: "Invalid credentials.",
            });
        }

        const isPasswordValid = await user.comparePassword(password);

        if (!isPasswordValid) {
            return res.status(401).json({
                success: false,
                message: "Invalid credentials.",
            });
        }

        const token = await tokenGenerate(user._id);

        res.cookie("token", token, COOKIE_OPTIONS);

        return res.status(200).json({
            success: true,
            message: "User logged in successfully.",
            user: sanitizeUser(user),
            token,
        });
    } catch (error) {
        console.error("Error while logging in user:", error);
        return res.status(500).json({
            success: false,
            message: "Internal server error while logging in.",
        });
    }
};

const userLogOut = async (req, res) => {
    try {
        const { maxAge, ...clearOptions } = COOKIE_OPTIONS;
        res.clearCookie("token", clearOptions);

        return res.status(200).json({
            success: true,
            message: "User logged out successfully.",
        });
    } catch (error) {
        console.error("Error while logging out user:", error);
        return res.status(500).json({
            success: false,
            message: "Internal server error.",
        });
    }
};

const sendOTP = async (req, res) => {
    try {
        const { email } = req.body;

        if (!email?.trim()) {
            return res.status(400).json({
                success: false,
                message: "Email is required.",
            });
        }

        const normalizedEmail = email.trim().toLowerCase();
        const user = await User.findOne({ email: normalizedEmail });

        // Generic response prevents attackers from enumerating registered emails
        if (!user) {
            return res.status(200).json({
                success: true,
                message: "If an account exists with this email, an OTP has been sent.",
            });
        }

        const rawOtp = user.createResetOTP();
        await user.save({ validateBeforeSave: false });

        try {
            await sendOtp(normalizedEmail, rawOtp);
        } catch (mailError) {
            // Roll back OTP state if email delivery fails
            user.clearResetOTP();
            await user.save({ validateBeforeSave: false });
            console.error("Error while sending OTP email:", mailError);

            return res.status(502).json({
                success: false,
                message: "Failed to send OTP email. Please try again later.",
            });
        }

        return res.status(200).json({
            success: true,
            message: "If an account exists with this email, an OTP has been sent.",
        });
    } catch (error) {
        console.error("Error in sendOTP:", error);
        return res.status(500).json({
            success: false,
            message: "Internal server error while sending OTP.",
        });
    }
};

const verifyOTP = async (req, res) => {
    try {
        const { email, otp } = req.body;

        if (!email?.trim() || !otp?.toString().trim()) {
            return res.status(400).json({
                success: false,
                message: "Email and OTP are required.",
            });
        }

        const normalizedEmail = email.trim().toLowerCase();
        const user = await User.findOne({ email: normalizedEmail }).select(
            "+resetOTP +otpExpired +isOtpVerified +otpAttempts"
        );

        if (!user || !user.resetOTP || !user.otpExpired) {
            return res.status(400).json({
                success: false,
                message: "Invalid or expired OTP.",
            });
        }

        if (user.otpExpired.getTime() < Date.now()) {
            user.clearResetOTP();
            await user.save({ validateBeforeSave: false });
            return res.status(400).json({
                success: false,
                message: "OTP has expired. Please request a new one.",
            });
        }

        if (user.otpAttempts >= MAX_OTP_ATTEMPTS) {
            user.clearResetOTP();
            await user.save({ validateBeforeSave: false });
            return res.status(429).json({
                success: false,
                message: "Too many invalid attempts. Please request a new OTP.",
            });
        }

        const isValid = user.verifyResetOTP(String(otp).trim());

        if (!isValid) {
            user.otpAttempts += 1;

            if (user.otpAttempts >= MAX_OTP_ATTEMPTS) {
                user.clearResetOTP();
                await user.save({ validateBeforeSave: false });
                return res.status(429).json({
                    success: false,
                    message: "Too many invalid attempts. Please request a new OTP.",
                });
            }

            await user.save({ validateBeforeSave: false });
            return res.status(400).json({
                success: false,
                message: "Invalid or expired OTP.",
            });
        }

        // Mark verified, consume OTP, and grant a bounded 10-min window to submit new password
        user.isOtpVerified = true;
        user.resetOTP = undefined;
        user.otpAttempts = 0;
        user.otpExpired = new Date(Date.now() + RESET_WINDOW_MS);
        await user.save({ validateBeforeSave: false });

        return res.status(200).json({
            success: true,
            message: "OTP verified successfully.",
        });
    } catch (error) {
        console.error("Error while verifying OTP:", error);
        return res.status(500).json({
            success: false,
            message: "Internal server error while verifying OTP.",
        });
    }
};

const resetPassword = async (req, res) => {
    try {
        const { email, newPassword } = req.body;

        if (!email?.trim() || !newPassword) {
            return res.status(400).json({
                success: false,
                message: "Email and new password are required.",
            });
        }

        if (String(newPassword).length < 6) {
            return res.status(400).json({
                success: false,
                message: "Password must be at least 6 characters.",
            });
        }

        const normalizedEmail = email.trim().toLowerCase();
        const user = await User.findOne({ email: normalizedEmail }).select(
            "+isOtpVerified +otpExpired +resetOTP +otpAttempts"
        );

        if (!user || !user.isOtpVerified) {
            return res.status(400).json({
                success: false,
                message: "OTP verification required.",
            });
        }

        if (!user.otpExpired || user.otpExpired.getTime() < Date.now()) {
            user.clearResetOTP();
            await user.save({ validateBeforeSave: false });
            return res.status(400).json({
                success: false,
                message: "Password reset session expired. Please request a new OTP.",
            });
        }

        // Assign raw password — pre('save') hook validates and hashes it
        user.password = newPassword;
        user.clearResetOTP();
        await user.save();

        // Clear any existing auth cookie after a password change
        const { maxAge, ...clearOptions } = COOKIE_OPTIONS;
        res.clearCookie("token", clearOptions);

        return res.status(200).json({
            success: true,
            message: "Password reset successfully.",
        });
    } catch (error) {
        console.error("Error while resetting password:", error);
        return res.status(500).json({
            success: false,
            message: "Internal server error while resetting password.",
        });
    }
};

export {
    userRegister,
    userLogin,
    userLogOut,
    sendOTP,
    verifyOTP,
    resetPassword,
};