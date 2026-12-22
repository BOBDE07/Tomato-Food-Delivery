import 'dotenv/config' ;
import nodemailer from 'nodemailer' ;

const transporter = nodemailer.createTransport({
    service: "Gmail",
    port:465 ,
    secure: true , 
    auth: {
        user: process.env.EMAIL_USER, 
        pass: process.env.EMAIL_PASS
    },
})


const sendOtp = async (to , otp) =>{
    await transporter.sendMail({
        from: process.env.EMAIL_USER , 
        to , 
        subject: 'Reset your password', 
        html:`
            <p>Your OTP for password reset is <b>${otp}<b>. It expires in 10 minutes.
        `
    })
}

export default sendOtp ; 