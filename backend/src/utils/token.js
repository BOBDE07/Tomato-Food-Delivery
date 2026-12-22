import jwt from "jsonwebtoken";

const tokenGenerate = (userId) => {
    if (!userId) {
        throw new Error("Cannot generate JWT: userId is required.");
    }

    if (!process.env.JWT_SECRET_KEY) {
        throw new Error("FATAL: JWT_SECRET_KEY is not defined in environment.");
    }

    return jwt.sign(
        { userId: String(userId) },
        process.env.JWT_SECRET_KEY,
        {
            expiresIn: process.env.JWT_EXPIRES_IN || "30d",
            algorithm: "HS256",
        }
    );
};

export default tokenGenerate;