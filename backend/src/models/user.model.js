import mongoose from "mongoose";

const userSchema = new mongoose.Schema({
    fullname: {
        type:String , 
        required: true , 
        trim: true , 
    }, 
    email:{
        type:String , 
        required: true , 
        trim: true , 
        lowercase: true , 
        unique: true , 
        
    }, 
    password: {
        type: String , 
        required: true , 
        trim: true , 
        minlength: [6 , 'Password must be at least 6 character.']
    }, 
    mobileNumber: {
        type: String , 
        required: true ,
        trim: true , 
    }, 
    role:{
        type: String , 
        enum : ['user', 'owner' , 'deliveryBoy'] ,
        required: true 
    },
    resetOTP: {
        type: String, 
    }, 
    isOtpVerified:{
        type: Boolean,
        default: false 
    },
    otpExpired: {
        type: Date 
    }

}, {timestamps: true }) ; 

export const User = mongoose.model('User' , userSchema)



