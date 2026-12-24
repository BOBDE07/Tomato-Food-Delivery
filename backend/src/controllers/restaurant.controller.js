import fs from "fs";
import { Restaurant } from "../models/restaurant.model.js";
import { FoodItem } from "../models/foodItems.model.js";
import uploadOnCloudinary from "../utils/cloudinary.util.js";

const removeTempFile = (filePath) => {
    if (filePath && fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
    }
};

const createEditRestaurant = async (req, res) => {
    try {
        const { restaurantName, city, state, address, isOpen } = req.body;

        let restaurant = await Restaurant.findOne({ owner: req.userId });

        // CREATE FLOW
        if (!restaurant) {
            if (!restaurantName || !city || !state || !address) {
                removeTempFile(req.file?.path);
                return res.status(400).json({
                    success: false,
                    message: "restaurantName, city, state, and address are required.",
                });
            }

            if (!req.file) {
                return res.status(400).json({
                    success: false,
                    message: "Restaurant image is required.",
                });
            }

            const uploadedImage = await uploadOnCloudinary(req.file.path);
            console.log("REQ FILE:", req.file);
            if (!uploadedImage) {
                return res.status(500).json({
                    success: false,
                    message: "Failed to upload restaurant image.",
                });
            }

            restaurant = await Restaurant.create({
                restaurantName,
                city,
                state,
                address,
                restaurantImage: uploadedImage.secure_url,
                restaurantImagePublicId: uploadedImage.public_id,
                owner: req.userId,
            });

            await restaurant.populate("owner", "-password");

            return res.status(201).json({
                success: true,
                message: "Restaurant created successfully.",
                data: restaurant,
            });
        }

        // EDIT FLOW
        const updateData = {};
        if (restaurantName !== undefined) updateData.restaurantName = restaurantName;
        if (city !== undefined) updateData.city = city;
        if (state !== undefined) updateData.state = state;
        if (address !== undefined) updateData.address = address;
        if (isOpen !== undefined) updateData.isOpen = isOpen;

        if (req.file) {
            const uploadedImage = await uploadOnCloudinary(req.file.path);
            // console.log("REQ FILE:", req.file);
            if (!uploadedImage) {
                return res.status(500).json({
                    success: false,
                    message: "Failed to upload new restaurant image.",
                });
            }
            updateData.restaurantImage = uploadedImage.secure_url;
            updateData.restaurantImagePublicId = uploadedImage.public_id;
        }

        restaurant = await Restaurant.findByIdAndUpdate(
            restaurant._id,
            updateData,
            { new: true, runValidators: true }
        )
            .populate("owner", "-password")
            .populate("items");

        return res.status(200).json({
            success: true,
            message: "Restaurant updated successfully.",
            data: restaurant,
        });
    } catch (error) {
        removeTempFile(req.file?.path);
        console.log("Error while creating/editing restaurant:", error);
        return res.status(500).json({
            success: false,
            message: error.message || "Error while creating/editing restaurant.",
        });
    }
};

const deleteRestaurant = async (req, res) => {
    try {
        const restaurant = await Restaurant.findOneAndDelete({
            owner: req.userId,
        });

        if (!restaurant) {
            return res.status(404).json({
                success: false,
                message: "Restaurant not found for this owner.",
            });
        }

        // Cascade delete all food items belonging to this restaurant
        await FoodItem.deleteMany({ restaurant: restaurant._id });

        return res.status(200).json({
            success: true,
            message: "Restaurant and its food items deleted successfully.",
        });
    } catch (error) {
        console.log("Error while deleting restaurant:", error);
        return res.status(500).json({
            success: false,
            message: "Error while deleting restaurant.",
        });
    }
};

const getRestaurantByCity = async (req, res) => {
    try {
        const { city } = req.params;

        const restaurant = await Restaurant.find({
            city: { $regex: new RegExp(`^${city}$`, "i") }
        }).populate('items')

        if (!restaurant) {
            return res.status(400).json({
                success: false,
                message: 'Shops not found.'
            });
        }

        return res.status(200).json({
            success: true,
            message: 'All restaurants of your current city',
            restaurant
        })

    } catch (error) {
        return res.status(400).json({
            success: false,
            message: 'Restaurant not found in your current city.'
        });
    }
}

export {
    createEditRestaurant,
    deleteRestaurant,
    getRestaurantByCity
};