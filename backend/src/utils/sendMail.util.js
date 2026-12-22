import nodemailer from "nodemailer";

const SMTP_PORT = Number(process.env.SMTP_PORT) || 465;

const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || "smtp.gmail.com",
    port: SMTP_PORT,
    secure: SMTP_PORT === 465, // true for 465 (SSL), false for 587 (STARTTLS)
    auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS,
    },
    connectionTimeout: 10_000, // 10s fail-fast if port is blocked
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
});

const sendOtp = async (to, otp) => {
    if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) {
        throw new Error("SMTP credentials (EMAIL_USER / EMAIL_PASS) are missing.");
    }

    if (!to || !otp) {
        throw new Error("Recipient email and OTP are required.");
    }

    const fromAddress = process.env.EMAIL_FROM || process.env.EMAIL_USER;

    const info = await transporter.sendMail({
        from: fromAddress,
        to,
        subject: "Your Password Reset OTP",
        text: `Your OTP for password reset is ${otp}. It expires in 10 minutes. If you did not request this, you can safely ignore this email.`,
        html: `
            <div style="font-family: Arial, sans-serif; line-height: 1.5; color: #222;">
                <p>Your OTP for password reset is:</p>
                <p style="font-size: 24px; font-weight: bold; letter-spacing: 4px;">${otp}</p>
                <p>This code expires in <strong>10 minutes</strong>. If you did not request a password reset, ignore this email.</p>
            </div>
        `,
    });

    return info;
};

export default sendOtp;