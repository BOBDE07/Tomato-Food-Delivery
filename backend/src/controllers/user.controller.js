import { User } from "../models/user.model.js";

const getCurrentUser = async (req, res) => {
    try {
        const userId = req.userId;

        if (!userId) {
            return res.status(401).json({
                success: false,
                message: "Unauthorized. User ID missing from request.",
            });
        }

        const user = await User.findById(userId)
            .select("fullname email mobileNumber role createdAt updatedAt")
            .lean();

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User not found.",
            });
        }

        return res.status(200).json({
            success: true,
            message: "User fetched successfully.",
            user,
        });
    } catch (error) {
        console.error("Error in getCurrentUser:", error);
        return res.status(500).json({
            success: false,
            message: "Internal server error.",
        });
    }
};

export { getCurrentUser };