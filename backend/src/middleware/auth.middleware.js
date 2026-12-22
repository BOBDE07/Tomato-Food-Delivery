import jwt from "jsonwebtoken";
import { User } from "../models/user.model.js";

const isAuth = async (req, res, next) => {
    try {
        if (!process.env.JWT_SECRET_KEY) {
            console.error("FATAL: JWT_SECRET_KEY is not defined in environment.");
            return res.status(500).json({
                success: false,
                message: "Server authentication configuration error.",
            });
        }

        // Accept token from HTTP-only cookie OR Authorization: Bearer <token> header
        const authHeader = req.headers.authorization;
        const bearerToken =
            authHeader && authHeader.startsWith("Bearer ")
                ? authHeader.split(" ")[1]
                : null;

        const token = req.cookies?.token || bearerToken;

        if (!token) {
            return res.status(401).json({
                success: false,
                message: "Authentication required. Token not found.",
            });
        }

        const decoded = jwt.verify(token, process.env.JWT_SECRET_KEY);

        if (!decoded?.userId) {
            return res.status(401).json({
                success: false,
                message: "Invalid token payload.",
            });
        }

        const user = await User.findById(decoded.userId).select("_id role email");

        if (!user) {
            return res.status(401).json({
                success: false,
                message: "User belonging to this token no longer exists.",
            });
        }

        req.user = user;
        req.userId = user._id;

        return next();
    } catch (error) {
        if (error.name === "TokenExpiredError") {
            return res.status(401).json({
                success: false,
                message: "Token expired. Please log in again.",
            });
        }

        if (error.name === "JsonWebTokenError" || error.name === "NotBeforeError") {
            return res.status(401).json({
                success: false,
                message: "Invalid token. Authentication failed.",
            });
        }

        console.error("Error in auth middleware:", error);
        return res.status(500).json({
            success: false,
            message: "Internal server error.",
        });
    }
};

// Optional RBAC helper for your restaurant/food-item routes: e.g. authorizeRoles("owner")
export const authorizeRoles = (...allowedRoles) => {
    return (req, res, next) => {
        if (!req.user || !allowedRoles.includes(req.user.role)) {
            return res.status(403).json({
                success: false,
                message: "Forbidden. You do not have permission to perform this action.",
            });
        }
        return next();
    };
};

export default isAuth;