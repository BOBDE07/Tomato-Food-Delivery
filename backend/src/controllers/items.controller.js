import fs from "fs";
import mongoose from "mongoose";
import { FoodItem } from "../models/foodItems.model.js";
import { Restaurant } from "../models/restaurant.model.js";
import uploadOnCloudinary from "../utils/cloudinary.util.js";

// Helper to clean up local temp file if validation fails before Cloudinary upload
const removeTempFile = (filePath) => {
    if (filePath && fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
    }
};

const addItem = async (req, res) => {
    try {
        const { foodName, description, category, foodType, foodPrice } = req.body;

        if (!foodName || !category || !foodType || foodPrice === undefined) {
            removeTempFile(req.file?.path);
            return res.status(400).json({
                success: false,
                message: "foodName, category, foodType, and foodPrice are required.",
            });
        }

        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: "Food image is required.",
            });
        }

        const restaurant = await Restaurant.findOne({ owner: req.userId });
        if (!restaurant) {
            removeTempFile(req.file.path);
            return res.status(404).json({
                success: false,
                message: "Restaurant not found for this owner.",
            });
        }

        const uploadedImage = await uploadOnCloudinary(req.file.path);
        if (!uploadedImage) {
            return res.status(500).json({
                success: false,
                message: "Failed to upload food image.",
            });
        }

        const item = await FoodItem.create({
            foodName,
            description,
            category,
            foodType,
            foodPrice: Number(foodPrice),
            foodImage: uploadedImage.secure_url,
            foodImagePublicId: uploadedImage.public_id,
            restaurant: restaurant._id,
        });

        // Keep Restaurant.items in sync
        await Restaurant.findByIdAndUpdate(restaurant._id, {
            $push: { items: item._id },
        });

        return res.status(201).json({
            success: true,
            message: "Food item added successfully.",
            data: item,
        });
    } catch (error) {
        removeTempFile(req.file?.path);
        console.log("Error while adding the item:", error);
        return res.status(500).json({
            success: false,
            message: error.message || "Error while adding the item.",
        });
    }
};

const editFoodItem = async (req, res) => {
    try {
        const { itemId } = req.params;

        if (!mongoose.Types.ObjectId.isValid(itemId)) {
            removeTempFile(req.file?.path);
            return res.status(400).json({
                success: false,
                message: "Invalid item ID.",
            });
        }

        const restaurant = await Restaurant.findOne({ owner: req.userId });
        if (!restaurant) {
            removeTempFile(req.file?.path);
            return res.status(404).json({
                success: false,
                message: "Restaurant not found for this owner.",
            });
        }

        const existingItem = await FoodItem.findOne({
            _id: itemId,
            restaurant: restaurant._id,
        });

        if (!existingItem) {
            removeTempFile(req.file?.path);
            return res.status(404).json({
                success: false,
                message: "Food item not found or unauthorized.",
            });
        }

        const { foodName, description, category, foodType, foodPrice, isAvailable } = req.body;
        const updateData = {};

        if (foodName !== undefined) updateData.foodName = foodName;
        if (description !== undefined) updateData.description = description;
        if (category !== undefined) updateData.category = category;
        if (foodType !== undefined) updateData.foodType = foodType;
        if (foodPrice !== undefined) updateData.foodPrice = Number(foodPrice);
        if (isAvailable !== undefined) updateData.isAvailable = isAvailable;

        if (req.file) {
            const uploadedImage = await uploadOnCloudinary(req.file.path);
            if (!uploadedImage) {
                return res.status(500).json({
                    success: false,
                    message: "Failed to upload new food image.",
                });
            }
            updateData.foodImage = uploadedImage.secure_url;
            updateData.foodImagePublicId = uploadedImage.public_id;
        }

        const updatedItem = await FoodItem.findByIdAndUpdate(itemId, updateData, {
            new: true,
            runValidators: true,
        });

        return res.status(200).json({
            success: true,
            message: "Food item updated successfully.",
            data: updatedItem,
        });
    } catch (error) {
        removeTempFile(req.file?.path);
        console.log("Error while editing food item:", error);
        return res.status(500).json({
            success: false,
            message: error.message || "Error while editing food item.",
        });
    }
};

const deleteFoodItem = async (req, res) => {
    try {
        const { itemId } = req.params;

        if (!mongoose.Types.ObjectId.isValid(itemId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid item ID.",
            });
        }

        const restaurant = await Restaurant.findOne({ owner: req.userId });
        if (!restaurant) {
            return res.status(404).json({
                success: false,
                message: "Restaurant not found for this owner.",
            });
        }

        const deletedItem = await FoodItem.findOneAndDelete({
            _id: itemId,
            restaurant: restaurant._id,
        });

        if (!deletedItem) {
            return res.status(404).json({
                success: false,
                message: "Food item not found or unauthorized.",
            });
        }

        // Remove the item reference from Restaurant.items
        await Restaurant.findByIdAndUpdate(restaurant._id, {
            $pull: { items: deletedItem._id },
        });

        return res.status(200).json({
            success: true,
            message: "Food item deleted successfully.",
        });
    } catch (error) {
        console.log("Error while deleting food item:", error);
        return res.status(500).json({
            success: false,
            message: "Error while deleting food item.",
        });
    }
};

const getFoodItemByCity = async (req, res) => {
    try {
        const { city } = req.params;

        if (!city) {
            return res.status(400).json({
                success: false,
                message: 'City is required.'
            });
        }

        const restaurant = await Restaurant.find({
            city: { $regex: new RegExp(`^${city}$`, "i") }
        }).populate('items')

        if (!restaurant) {
            return res.status(400).json({
                success: false,
                message: 'Restaurant not found.'
            });
        }

        const restaurantIds = restaurant.map((restaurant) => restaurant._id)

        const items = await FoodItem.find({ restaurant: { $in: restaurantIds } })
        return res.status(200).json({
            success: true,
            items
        })


    } catch (error) {
        console.log('Error while getting items by city: ', error);
        return res.status(500).json({
            success: false,
            message: `Error while getting items by city: ${message.error}`
        });

    }
}

// Rating and review controller on food item and restaurant

export {
    addItem,
    editFoodItem,
    deleteFoodItem,
    getFoodItemByCity
};