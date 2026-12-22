import mongoose from "mongoose";
import { User } from "../models/user.model.js";
import bcrypt from 'bcryptjs'
import tokenGenerate from "../utils/token.js";
import sendOtp from "../utils/sendMail.util.js";



const userRegister = async (req, res) => {

    try {
        const { fullname, email, password, mobileNumber, role } = req.body;

        if (
            [fullname, email, password, mobileNumber].some((field) => !field?.toString().trim())
        ) {
            return res.status(400).json({
                success: false,
                message: "All fields are required."
            });
        }

        const existingUser = await User.findOne({
            $or: [{ mobileNumber }, { email }]
        })

        if (existingUser) {
            return res.status(400).json({
                success: false,
                message: "User is already registered. Please go to Login Page."
            });
        }

        if (!/^\d{10}$/.test(String(mobileNumber))) {
            return res.status(400).json({
                success: false,
                message: "Mobile number must be exactly 10 digits."
            });
        }


        const hashedPassword = await bcrypt.hash(password, 10);

        const user = await User.create({
            fullname,
            email,
            password:hashedPassword,
            mobileNumber,
            role: role || 'user'
        })

        const token = tokenGenerate(user._id);

        // Set HTTP-only cookie
        res.cookie("token", token, {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "strict",
            maxAge: 30 * 24 * 60 * 60 * 1000
        });

        return res.status(200).json({
            success: true,
            message: 'User created successfully.',
            user,
            token,
        })
    } catch (error) {
        console.log('Error while Creating user: ', error);
        return res.status(500).json({
            success: false,
            message: 'Error while Creating user'
        })

    }

}


const userLogin = async (req, res) => {

    try {
        const { email, password, mobileNumber } = req.body;

        if ((!email && !mobileNumber) || !password) {
            return res.status(400).json({
                success: false,
                message: "Email or mobile number and password are required."
            });
        }

        // Find user using email OR mobile number
        const query = email?.trim()
            ? { email: email.trim().toLowerCase() }
            : { mobileNumber: String(mobileNumber).trim() };

        const user = await User.findOne(query);

        // compare password 
        const isPasswordValid = await bcrypt.compare(password, user.password);

        if (!isPasswordValid) {
            return res.status(400).json({
                success: false,
                message: 'Invalid Credentials'
            })
        }

        const token = tokenGenerate(user._id);

        // Set HTTP-only cookie
        res.cookie("token", token, {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "strict",
            maxAge: 30 * 24 * 60 * 60 * 1000
        });

        return res.status(200).json({
            success: true,
            message: 'User created successfully.',
            user,
            token,
        })
    } catch (error) {
        console.log('Error while Login user: ', error);
        return res.status(500).json({
            success: false,
            message: 'Error while Login User'
        })

    }

}


const userLogOut = async (req, res) => {
    try {
        res.clearCookie("token", {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "strict",
            path: "/"
        });

        return res.status(200).json({
            success: true,
            message: "User logged out successfully."
        });

    } catch (error) {
        console.error("Error while user logout:", error);

        return res.status(500).json({
            success: false,
            message: "Internal server error."
        });
    }
};

const sendOTP = async (req , res) => {
    try {
        // first find the user in DB
        const { email } = req.body;

        const user = await User.findOne({ email }) ; 

        if( !user ) {
            return res.status(400).json({
                success:false , 
                message: 'User not found in DB.'
            })
        }

        const otp = Math.floor(1000 + Math.random() * 9000).toString() ; // random otp number generation

        user.resetOTP = otp 

        user.otpExpired = Date.now() + 10 * 60 * 1000 // otp ka expire hone ka time 
        
        user.isOtpVerified = false  

        await user.save() ;

        await sendOtp(email , otp ) ; 

        return res.status(200).json({
            success: false , 
            message: "Otp send successfully."
        })
    } catch (error) {
        console.log('Error while while sending otp: ', error);
        return res.status(500).json({
            success: false , 
            message: 'Error while sending otp'
        })
        
    }
}

const verifyOTP = async (req ,res ) =>{
    try {
        const { email , otp } = req.body ; 

        const user = await User.findOne({ email }) ; 
        if(!user || !user.resetOTP != otp || user.otpExpired < Date.now() ) {
            return res.status(400).json({
                success: false , 
                message: 'Invalid/Expired otp'
            })
        }

        user.isOtpVerified = true ;

        user.resetOTP = undefined ;

        user.otpExpired= undefined ;

        await user.save() ;

        return res.status(200).json({
            success:true ,
            message: 'OTP verified Successfully.'
        })
    } catch (error) {
        console.log('Error while verifying otp: ', error);
        return res.status(500).json({
            success:false ,
            message: 'Error while verifying otp'
        })
        
    }
} 

const resetPassword = async ( req , res ) => {
    try {
        const { email , newPassword } = req.body ; 

        const user = await User.findOne({ email }) ; 
        if(!user || !user.isOtpVerified) {
            return res.status(400).json({
                success: false , 
                message: 'OTP verification required.'
            })
        }
        
        const newHashedPassword = await bcrypt.hash(newPassword , 10) ;

        user.password = newHashedPassword ; 

        user.isOtpVerified = false , 

        await user.save() ; 

        return res.status(200).json({
            success: true , 
            message: "PAssword reset successfully."
        })

    } catch (error) {
        console.log('Error while reset password: ', error);
        return res.status(500).json({
            success: false , 
            message:"error while reset password"
        })
        
    }
}



export {
    userRegister , 
    userLogin,
    userLogOut,
    sendOTP , 
    verifyOTP , 
    resetPassword
}