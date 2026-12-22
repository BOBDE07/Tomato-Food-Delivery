import express from "express";
import {
    resetPassword,
    sendOTP,
    userLogin,
    userLogOut,
    userRegister,
    verifyOTP,
} from "../controllers/auth.controller.js";

const authRouter = express.Router();

authRouter.post("/register", userRegister);
authRouter.post("/login", userLogin);
authRouter.post("/logout", userLogOut);
authRouter.post("/send-otp", sendOTP);
authRouter.post("/verify-otp", verifyOTP);
authRouter.post("/reset-password", resetPassword);

export default authRouter;