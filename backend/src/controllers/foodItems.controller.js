import mongoose from "mongoose";
import fs from "fs/promises";

import { FoodItem } from "../models/foodItems.model.js";
import { Restaurant } from "../models/restaurant.model.js";

import uploadOnCloudinary, { deleteFromCloudinary } from "../utils/cloudinary.util.js";

const ALLOWED_CATEGORIES = [
    "Pizza",
    "Burgers",
    "North Indian",
    "South Indian",
    "Sandwiches",
    "Chinese",
    "Fast Food",
    "Breads",
    "Main Course",
    "Starters",
];

const ALLOWED_FOOD_TYPES = ["Veg", "Non Veg"];

// Safely remove temporary files.
const removeTempFile = async (filePath) => {
    if (!filePath) return;

    try {
        await fs.unlink(filePath);
    } catch (error) {
        if (error.code !== "ENOENT") {
            console.error("Temporary file cleanup failed:", error);
        }
    }
};

// Safely delete Cloudinary images.
const cleanupCloudinaryImage = async (publicId) => {
    if (!publicId) return;

    try {
        await deleteFromCloudinary(publicId);
    } catch (error) {
        console.error("Cloudinary cleanup failed:", error);
    }
};

const addFoodItem = async (req, res) => {

    let uploadedImage = null;
    let createdFoodItem = null;

    const tempFilePath = req.file?.path;

    try {

        const { foodName, description, category, foodType, foodPrice, restaurantId } = req.body;

        // 1. Validate required fields.
        if (
            typeof foodName !== "string" ||
            !foodName.trim() ||
            !category ||
            !foodType ||
            foodPrice === undefined ||
            foodPrice === null ||
            foodPrice === ""
        ) {
            return res.status(400).json({
                success: false,
                message: "All required fields are required.",
            });
        }

        // 2. Validate food name.
        if (foodName.trim().length > 100) {
            return res.status(400).json({
                success: false,
                message: "Food name cannot exceed 100 characters.",
            });
        }

        // 3. Validate food price.
        const parsedFoodPrice = Number(foodPrice);
        if (
            !Number.isFinite(parsedFoodPrice) ||
            parsedFoodPrice < 0
        ) {
            return res.status(400).json({
                success: false,
                message: "Please provide a valid food price.",
            });
        }

        // 4. Validate category.
        if (!ALLOWED_CATEGORIES.includes(category)) {
            return res.status(400).json({
                success: false,
                message: "Invalid food category.",
            });
        }

        // 5. Validate food type.
        if (!ALLOWED_FOOD_TYPES.includes(foodType)) {
            return res.status(400).json({
                success: false,
                message: "Invalid food type.",
            });
        }


        // 6. Validate restaurant ID.
        if (
            !restaurantId ||
            !mongoose.isValidObjectId(restaurantId)
        ) {
            return res.status(400).json({
                success: false,
                message: "Valid restaurant ID is required.",
            });
        }

        // 7. Validate food image.
        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: "Food image is required.",
            });
        }

        if (!req.file.mimetype?.startsWith("image/")) {
            return res.status(400).json({
                success: false,
                message: "Only image files are allowed.",
            });
        }

        // 8. Verify restaurant ownership.
        const restaurant = await Restaurant.findOne({
            _id: restaurantId,
            owner: req.user._id,
        });

        if (!restaurant) {
            return res.status(404).json({
                success: false,
                message: "Restaurant not found.",
            });
        }

        // 9. Upload image to Cloudinary.
        uploadedImage = await uploadOnCloudinary(tempFilePath);

        if (
            !uploadedImage ||
            !uploadedImage.secure_url ||
            !uploadedImage.public_id
        ) {
            return res.status(502).json({
                success: false,
                message: "Failed to upload food image.",
            });
        }

        // 10. Create FoodItem.
        createdFoodItem = await FoodItem.create({
            foodName: foodName.trim(),
            description: description?.trim() || "",
            category,
            foodType,
            foodPrice: parsedFoodPrice,

            foodImage: uploadedImage.secure_url,
            foodImagePublicId: uploadedImage.public_id,

            restaurant: restaurant._id,
        });

        // 11. Add FoodItem reference to Restaurant.
        const updatedRestaurant = await Restaurant.findOneAndUpdate(
            {
                _id: restaurant._id,
                owner: req.user._id,
            },
            {
                $addToSet: {
                    items: createdFoodItem._id,
                },
            },
            {
                new: true,
            }
        );
        if (!updatedRestaurant) {
            throw new Error(
                "Restaurant could not be updated."
            );
        }

        // 12. Return success response.
        return res.status(201).json({
            success: true,
            message: "Food item added successfully.",
            foodItem: createdFoodItem,
        });


    } catch (error) {
        console.error("Error while adding food item:", error);

        // Compensating cleanup if something fails.
        if (createdFoodItem) {
            try {
                await Restaurant.updateOne(
                    {
                        _id: createdFoodItem.restaurant,
                        owner: req.user._id,
                    },
                    {
                        $pull: {
                            items: createdFoodItem._id,
                        },
                    }
                );
            } catch (cleanupError) {
                console.error("Restaurant reference cleanup failed:", cleanupError);
            }
            try {
                await FoodItem.deleteOne({
                    _id: createdFoodItem._id,
                });
            } catch (cleanupError) {
                console.error("FoodItem deletion failed:", cleanupError);
            }
        }

        // Delete newly uploaded Cloudinary image.
        if (uploadedImage?.public_id) {
            await cleanupCloudinaryImage(
                uploadedImage.public_id
            );
        }
        return res.status(500).json({
            success: false,
            message: "Error while adding the food item.",
        });

    } finally {
        // Remove temporary file if it still exists.
        await removeTempFile(tempFilePath);
    }
};

const updateFoodItem = async (req, res) => {
    let uploadedImage = null;
    const tempFilePath = req.file?.path;
    try {
        // 1. Extract IDs.
        const { foodItemId } = req.params;
        const { restaurantId } = req.body;

        // 2. Validate IDs.
        if (!foodItemId || !mongoose.isValidObjectId(foodItemId)) {
            return res.status(400).json({
                success: false,
                message: "Valid food item ID is required.",
            });
        }
        if (!restaurantId || !mongoose.isValidObjectId(restaurantId)) {
            return res.status(400).json({
                success: false,
                message: "Valid restaurant ID is required.",
            });
        }

        // 3. Verify restaurant ownership.
        const restaurant = await Restaurant.findOne({
            _id: restaurantId,
            owner: req.user._id,
        });
        if (!restaurant) {
            return res.status(404).json({
                success: false,
                message: "Restaurant not found.",
            });
        }

        // 4. Find FoodItem belonging to this restaurant.
        const existingFoodItem = await FoodItem.findOne({
            _id: foodItemId,
            restaurant: restaurant._id,
        });
        if (!existingFoodItem) {
            return res.status(404).json({
                success: false,
                message: "Food item not found.",
            });
        }

        // 5. Extract allowed update fields.
        const {
            foodName,
            description,
            category,
            foodType,
            foodPrice,
            isAvailable,
        } = req.body;

        // 6. Ensure at least one field or image is provided.
        const hasBodyUpdates = [
            "foodName",
            "description",
            "category",
            "foodType",
            "foodPrice",
            "isAvailable",
        ].some((field) =>
            Object.prototype.hasOwnProperty.call(req.body, field)
        );
        if (!hasBodyUpdates && !req.file) {
            return res.status(400).json({
                success: false,
                message: "At least one field or image is required to update.",
            });
        }

        // 7. Validate and update foodName.
        if (foodName !== undefined) {
            if (
                typeof foodName !== "string" ||
                foodName.trim().length < 2 ||
                foodName.trim().length > 100
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Food name must contain 2 to 100 characters.",
                });
            }
            existingFoodItem.foodName = foodName.trim();
        }

        // 8. Validate and update description.
        if (description !== undefined) {
            if (typeof description !== "string") {
                return res.status(400).json({
                    success: false,
                    message: "Description must be a string.",
                });
            }
            existingFoodItem.description = description.trim();
        }

        // 9. Validate and update category.
        if (category !== undefined) {
            if (!ALLOWED_CATEGORIES.includes(category)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid food category.",
                });
            }
            existingFoodItem.category = category;
        }

        // 10. Validate and update foodType.
        if (foodType !== undefined) {
            if (!ALLOWED_FOOD_TYPES.includes(foodType)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid food type.",
                });
            }
            existingFoodItem.foodType = foodType;
        }

        // 11. Validate and update foodPrice.
        if (foodPrice !== undefined) {
            if (
                foodPrice === "" ||
                foodPrice === null ||
                !Number.isFinite(Number(foodPrice)) ||
                Number(foodPrice) < 0
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Please provide a valid food price.",
                });
            }
            existingFoodItem.foodPrice = Number(foodPrice);
        }

        // 12. Validate and update availability.
        if (isAvailable !== undefined) {
            let parsedAvailability;
            if (typeof isAvailable === "boolean") {
                parsedAvailability = isAvailable;
            } else if (isAvailable === "true") {
                parsedAvailability = true;
            } else if (isAvailable === "false") {
                parsedAvailability = false;
            } else {
                return res.status(400).json({
                    success: false,
                    message: "isAvailable must be true or false.",
                });
            }

            existingFoodItem.isAvailable = parsedAvailability;
        }

        // 13. Upload new image if provided.
        const oldImagePublicId = existingFoodItem.foodImagePublicId;
        if (req.file) {
            if (!req.file.mimetype?.startsWith("image/")) {
                return res.status(400).json({
                    success: false,
                    message: "Only image files are allowed.",
                });
            }

            uploadedImage = await uploadOnCloudinary(tempFilePath);
            if (
                !uploadedImage ||
                !uploadedImage.secure_url ||
                !uploadedImage.public_id
            ) {
                return res.status(502).json({
                    success: false,
                    message: "Failed to upload image on Cloudinary.",
                });
            }

            existingFoodItem.foodImage = uploadedImage.secure_url;
            existingFoodItem.foodImagePublicId = uploadedImage.public_id;
        }

        // 14. Save updated FoodItem.
        await existingFoodItem.save();

        // 15. Delete old Cloudinary image after successful save.
        if (
            uploadedImage?.public_id &&
            oldImagePublicId &&
            oldImagePublicId !== uploadedImage.public_id
        ) {
            await cleanupCloudinaryImage(oldImagePublicId);
        }

        // 16. Return success response.
        return res.status(200).json({
            success: true,
            message: "Food item updated successfully.",
            foodItem: existingFoodItem,
        });
    } catch (error) {
        console.error("Error while updating food item:", error);
        // If the database update failed, delete the newly uploaded image.
        if (uploadedImage?.public_id) {
            await cleanupCloudinaryImage(uploadedImage.public_id);
        }

        return res.status(500).json({
            success: false,
            message: "Error while updating food item.",
        });
    } finally {
        await removeTempFile(tempFilePath);
    }
};


const deleteFoodItem = async (req, res) => {
    const { restaurantId, foodItemId } = req.params;
    try {
        // 1. Validate MongoDB IDs
        if (
            !mongoose.isValidObjectId(restaurantId) ||
            !mongoose.isValidObjectId(foodItemId)
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid restaurant ID or food item ID.",
            });
        }

        // 2. Verify restaurant ownership
        const restaurant = await Restaurant.findOne({
            _id: restaurantId,
            owner: req.user._id,
        });

        if (!restaurant) {
            return res.status(404).json({
                success: false,
                message: "Restaurant not found or unauthorized.",
            });
        }

        const session = await mongoose.startSession();
        let deletedFoodItem;

        try {
            await session.withTransaction(async () => {

                // 3. Find and delete the food item
                deletedFoodItem = await FoodItem.findOneAndDelete({
                    _id: foodItemId,
                    restaurant: restaurantId,
                }).session(session);

                if (!deletedFoodItem) {
                    const error = new Error("Food item not found.");
                    error.statusCode = 404;
                    throw error;
                }

                // 4. Remove food item ID from restaurant
                const updateResult = await Restaurant.updateOne(
                    {
                        _id: restaurantId,
                        owner: req.user._id,
                    },
                    {
                        $pull: {
                            items: deletedFoodItem._id,
                        },
                    },
                    { session }
                );

                if (updateResult.matchedCount !== 1) {
                    throw new Error("Failed to update restaurant.");
                }
            });

        } finally {
            await session.endSession();
        }

        // 5. Delete image from Cloudinary after DB transaction succeeds
        if (deletedFoodItem.foodImagePublicId) {
            try {
                await deleteFromCloudinary(
                    deletedFoodItem.foodImagePublicId
                );
            } catch (cloudinaryError) {
                console.error(
                    "Cloudinary image cleanup failed:",
                    cloudinaryError
                );
            }
        }

        // 6. Return success response
        return res.status(200).json({
            success: true,
            message: "Food item deleted successfully.",
        });
    } catch (error) {
        console.error("Error while deleting food item:", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message:
                error.statusCode === 404
                    ? error.message
                    : "Error while deleting food item.",
        });
    }
};

const getFoodItems = async (req, res) => {
    try {
        const { restaurantId } = req.params;

        // 1. Validate restaurant ID
        if (!mongoose.isValidObjectId(restaurantId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid restaurant ID.",
            });
        }

        // 2. Check whether restaurant exists
        const restaurant = await Restaurant.findById(restaurantId);
        if (!restaurant) {
            return res.status(404).json({
                success: false,
                message: "Restaurant not found.",
            });
        }

        // 3. Extract query parameters
        const {
            page = 1,
            limit = 10,
            category,
            foodType,
            search,
            sort = "newest",
            isAvailable = "true",
        } = req.query;

        // 4. Validate pagination
        const currentPage = Number(page);
        const pageLimit = Number(limit);
        if (
            !Number.isInteger(currentPage) ||
            !Number.isInteger(pageLimit) ||
            currentPage < 1 ||
            pageLimit < 1 ||
            pageLimit > 50
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid pagination parameters.",
            });
        }

        // 5. Validate filters
        if (
            category &&
            !ALLOWED_CATEGORIES.includes(category)
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid food category.",
            });
        }

        if (
            foodType &&
            !["Veg", "Non Veg"].includes(foodType)
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid food type.",
            });
        }

        if (!["true", "false"].includes(isAvailable)) {
            return res.status(400).json({
                success: false,
                message: "Invalid availability filter.",
            });
        }

        // 6. Build MongoDB query
        const filter = {
            restaurant: restaurantId,
            isAvailable: isAvailable === "true",
        };

        if (category) {
            filter.category = category;
        }

        if (foodType) {
            filter.foodType = foodType;
        }

        if (search?.trim()) {
            filter.foodName = {
                $regex: search.trim(),
                $options: "i",
            };
        }

        // 7. Sorting
        const sortOptions = {
            newest: { createdAt: -1 },
            price_asc: { foodPrice: 1 },
            price_desc: { foodPrice: -1 },
            rating: { "rating.average": -1 },
        };

        if (!sortOptions[sort]) {
            return res.status(400).json({
                success: false,
                message: "Invalid sorting option.",
            });
        }

        // 8. Pagination calculation
        const skip = (currentPage - 1) * pageLimit;

        // 9. Fetch food items and total count
        const [foodItems, totalItems] = await Promise.all([
            FoodItem.find(filter)
                .sort(sortOptions[sort])
                .skip(skip)
                .limit(pageLimit)
                .lean(),

            FoodItem.countDocuments(filter),
        ]);

        // 10. Return response
        return res.status(200).json({
            success: true,
            message: "Food items fetched successfully.",
            data: {
                foodItems,
                pagination: {
                    currentPage,
                    totalPages: Math.ceil(totalItems / pageLimit),
                    totalItems,
                    pageLimit,
                    hasNextPage: currentPage * pageLimit < totalItems,
                    hasPreviousPage: currentPage > 1,
                },
            },
        });

    } catch (error) {
        console.error("Error while fetching food items:", error);
        return res.status(500).json({
            success: false,
            message: "Error while fetching food items.",
        });
    }
};

// Rating and review controller on food item and restaurant

export {
    addFoodItem,
    updateFoodItem,
    deleteFoodItem,
    getFoodItems
};