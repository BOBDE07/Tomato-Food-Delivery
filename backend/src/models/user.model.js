import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import crypto from "crypto";

const OTP_EXPIRY_MS = 10 * 60 * 1000; // 10 minutes

const userSchema = new mongoose.Schema(
    {
        fullname: {
            type: String,
            required: [true, "Full name is required."],
            trim: true,
        },
        email: {
            type: String,
            required: [true, "Email is required."],
            trim: true,
            lowercase: true,
            unique: true,
            match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Please provide a valid email address."],
        },
        password: {
            type: String,
            required: [true, "Password is required."],
            minlength: [6, "Password must be at least 6 characters."],
            select: false,
        },
        mobileNumber: {
            type: String,
            required: [true, "Mobile number is required."],
            trim: true,
            unique: true,
        },
        role: {
            type: String,
            enum: ["user", "owner", "deliveryBoy"],
            default: "user",
            required: true,
        },
        resetOTP: {
            type: String,
            select: false,
        },
        isOtpVerified: {
            type: Boolean,
            default: false,
            select: false,
        },
        otpExpired: {
            type: Date,
            select: false,
        },
        otpAttempts: {
            type: Number,
            default: 0,
            select: false,
        },
    },
    { timestamps: true }
);

// Hash password automatically before saving (only when created or changed)
userSchema.pre("save", async function () {
    if (!this.isModified("password")) return;
    this.password = await bcrypt.hash(this.password, 12);
});

// Compare candidate password against stored hash
userSchema.methods.comparePassword = async function (candidatePassword) {
    return bcrypt.compare(candidatePassword, this.password);
};

// Generate a 6-digit OTP, store its SHA-256 hash, and return the raw OTP for emailing
userSchema.methods.createResetOTP = function () {
    const rawOtp = crypto.randomInt(100000, 1000000).toString();

    this.resetOTP = crypto.createHash("sha256").update(rawOtp).digest("hex");
    this.otpExpired = new Date(Date.now() + OTP_EXPIRY_MS);
    this.isOtpVerified = false;
    this.otpAttempts = 0;

    return rawOtp;
};

// Constant-time comparison for incoming OTP
userSchema.methods.verifyResetOTP = function (candidateOtp) {
    if (!this.resetOTP || !candidateOtp) return false;

    const hashedCandidate = crypto
        .createHash("sha256")
        .update(String(candidateOtp))
        .digest("hex");

    const storedBuf = Buffer.from(this.resetOTP, "hex");
    const candidateBuf = Buffer.from(hashedCandidate, "hex");

    if (storedBuf.length !== candidateBuf.length) return false;
    return crypto.timingSafeEqual(storedBuf, candidateBuf);
};

// Wipe OTP state after successful reset or lockout
userSchema.methods.clearResetOTP = function () {
    this.resetOTP = undefined;
    this.otpExpired = undefined;
    this.isOtpVerified = false;
    this.otpAttempts = 0;
};

export const User = mongoose.model("User", userSchema);