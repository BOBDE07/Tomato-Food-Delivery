import mongoose from "mongoose";
import { Restaurant } from "../models/restaurant.model.js";
import { FoodItem } from "../models/foodItems.model.js";
import uploadOnCloudinary, { deleteFromCloudinary } from "../utils/cloudinary.util.js";


const createRestaurant = async (req, res) => {
    try {
        const { restaurantName, city, state, address, isOpen, location } = req.body;

        // Validate required fields
        if (
            !restaurantName ||
            !city ||
            !state ||
            !address ||
            isOpen === undefined
        ) {
            // console.log('Error while get info fron req.body: ' )

            return res.status(400).json({
                success: false,
                message: "All fields are required."
            });
        }

        // Validate restaurant image
        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: "Restaurant image is required."
            });
        }

        const coordinates = location?.coordinates;

        if (
            !Array.isArray(coordinates) ||
            coordinates.length !== 2 ||
            !Number.isFinite(coordinates[0]) ||
            !Number.isFinite(coordinates[1]) ||
            coordinates[0] < -180 ||
            coordinates[0] > 180 ||
            coordinates[1] < -90 ||
            coordinates[1] > 90
        ) {
            return res.status(400).json({
                success: false,
                message: "A valid restaurant location is required."
            });
        }

        // console.log("REQ FILE:", req.file);
        // console.log("FILE PATH:", req.file?.path);

        // Upload image to Cloudinary
        const restaurantImage = await uploadOnCloudinary(req.file.path);

        if (!restaurantImage?.secure_url) {
            return res.status(400).json({
                success: false,
                message: "Failed to upload restaurant image."
            });
        }

        // Create restaurant
        const restaurant = await Restaurant.create({
            restaurantName,
            owner: req.user._id,
            restaurantImage: restaurantImage.secure_url,
            restaurantImagePublicId: restaurantImage.public_id,
            city,
            state,
            address,
            isOpen,
            location: {
                type: "Point",
                coordinates
            }
        });

        return res.status(200).json({
            success: true,
            message: "Restaurant created successfully.",
            restaurant
        });

    } catch (error) {
        console.log("Error while creating restaurant:", error);

        return res.status(500).json({
            success: false,
            message: "Error while creating restaurant."
        });
    }
};

const editRestaurant = async (req, res) => {
    let newImagePublicId = null;
    let databaseUpdated = false;

    try {
        const { _id: restaurantId } = req.params;

        // 1. Validate restaurant ID
        if (!mongoose.isValidObjectId(restaurantId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid restaurant ID."
            });
        }

        // 2. Find restaurant
        const restaurant = await Restaurant.findById(restaurantId);

        if (!restaurant) {
            return res.status(404).json({
                success: false,
                message: "Restaurant not found in DB."
            });
        }

        // 3. Check ownership
        if (restaurant.owner.toString() !== req.user._id.toString()) {
            return res.status(403).json({
                success: false,
                message: "You are not authorized to update this restaurant."
            });
        }

        // 4. Extract updated details
        const {
            restaurantName,
            address,
            city,
            state,
            location,
            isOpen
        } = req.body;

        // 5. Validate text fields
        const fields = [restaurantName, address, city, state];

        if (
            fields.some(
                (field) => typeof field !== "string" || !field.trim()
            )
        ) {
            return res.status(400).json({
                success: false,
                message: "Please fill all the fields."
            });
        }

        // 6. Parse location
        let parsedLocation;

        try {
            parsedLocation = typeof location === "string"
                ? JSON.parse(location)
                : location;
        } catch {
            return res.status(400).json({
                success: false,
                message: "Invalid restaurant location format."
            });
        }

        // 7. Validate coordinates
        const coordinates = parsedLocation?.coordinates;

        if (
            !Array.isArray(coordinates) ||
            coordinates.length !== 2 ||
            !Number.isFinite(coordinates[0]) ||
            !Number.isFinite(coordinates[1]) ||
            coordinates[0] < -180 ||
            coordinates[0] > 180 ||
            coordinates[1] < -90 ||
            coordinates[1] > 90
        ) {
            return res.status(400).json({
                success: false,
                message: "A valid restaurant location is required."
            });
        }

        // 8. Validate isOpen if provided
        let restaurantIsOpen;

        if (isOpen !== undefined) {
            if (
                isOpen !== true &&
                isOpen !== false &&
                isOpen !== "true" &&
                isOpen !== "false"
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid restaurant availability status."
                });
            }

            restaurantIsOpen = isOpen === true || isOpen === "true";
        }

        // 9. Save old image public ID
        const oldImagePublicId = restaurant.restaurantImagePublicId;

        // 10. Upload new image only if provided
        if (req.file) {
            const uploadedImage = await uploadOnCloudinary(req.file.path);

            if (!uploadedImage?.secure_url) {
                return res.status(400).json({
                    success: false,
                    message: "Failed to upload image on Cloudinary."
                });
            }

            newImagePublicId = uploadedImage.public_id;

            restaurant.restaurantImage = uploadedImage.secure_url;
            restaurant.restaurantImagePublicId = uploadedImage.public_id;
        }

        // 11. Update restaurant details
        restaurant.restaurantName = restaurantName.trim();
        restaurant.address = address.trim();
        restaurant.city = city.trim();
        restaurant.state = state.trim();

        restaurant.location = {
            type: "Point",
            coordinates
        };

        if (restaurantIsOpen !== undefined) {
            restaurant.isOpen = restaurantIsOpen;
        }

        // 12. Save updated restaurant
        await restaurant.save();

        databaseUpdated = true;

        // 13. Delete old image after successful DB update
        if (req.file && oldImagePublicId) {
            try {
                await deleteFromCloudinary(oldImagePublicId);
            } catch (imageError) {
                console.error(
                    "Failed to delete old restaurant image:",
                    imageError
                );
            }
        }

        return res.status(200).json({
            success: true,
            message: "Restaurant details are updated successfully.",
            restaurant
        });

    } catch (error) {
        console.error("Error while updating restaurant:", error);

        // Cleanup newly uploaded image if DB update failed
        if (newImagePublicId && !databaseUpdated) {
            try {
                await deleteFromCloudinary(newImagePublicId);
            } catch (cleanupError) {
                console.error(
                    "Failed to cleanup new restaurant image:",
                    cleanupError
                );
            }
        }

        return res.status(500).json({
            success: false,
            message: "Internal Server Error.",
            error: process.env.NODE_ENV === "development"
                ? error.message
                : undefined
        });
    }
};

const getRestaurant = async (req, res) => {
    try {
        const { _id: restaurantId } = req.params;

        // Validate restaurant ID
        if (!mongoose.isValidObjectId(restaurantId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid restaurant ID."
            });
        }

        // Find restaurant
        const restaurant = await Restaurant.findById(restaurantId);

        if (!restaurant) {
            return res.status(404).json({
                success: false,
                message: "Restaurant not found in DB."
            });
        }

        return res.status(200).json({
            success: true,
            message: "Restaurant fetched successfully.",
            restaurant
        });

    } catch (error) {
        console.error("Error while fetching restaurant:", error);

        return res.status(500).json({
            success: false,
            message: "Internal Server Error."
        });
    }
};


// const deleteRestaurant = async (req, res) => {
//     try {
//         const restaurant = await Restaurant.findOneAndDelete({
//             owner: req.userId,
//         });

//         if (!restaurant) {
//             return res.status(404).json({
//                 success: false,
//                 message: "Restaurant not found for this owner.",
//             });
//         }

//         // Cascade delete all food items belonging to this restaurant
//         await FoodItem.deleteMany({ restaurant: restaurant._id });

//         return res.status(200).json({
//             success: true,
//             message: "Restaurant and its food items deleted successfully.",
//         });
//     } catch (error) {
//         console.log("Error while deleting restaurant:", error);
//         return res.status(500).json({
//             success: false,
//             message: "Error while deleting restaurant.",
//         });
//     }
// };


const deleteRestaurant = async (req, res) => {
    try {
        const { _id: restaurantId } = req.params;

        if (!mongoose.isValidObjectId(restaurantId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid restaurant ID.",
            });
        }

        const restaurant = await Restaurant.findOne({
            _id: restaurantId,
            owner: req.userId,
            isDeleted: false,
        });

        if (!restaurant) {
            return res.status(404).json({
                success: false,
                message: "Restaurant not found.",
            });
        }

        // Prevent deletion if active orders exist.
        // Add this check when your Order model is ready.

        restaurant.isDeleted = true;
        restaurant.isOpen = false;

        await restaurant.save();

        await FoodItem.updateMany(
            { restaurant: restaurant._id },
            { $set: { isAvailable: false } }
        );

        return res.status(200).json({
            success: true,
            message: "Restaurant deleted successfully.",
        });

    } catch (error) {
        console.error("Error while deleting restaurant:", error);

        return res.status(500).json({
            success: false,
            message: "Internal Server Error.",
        });
    }
};


// const getRestaurantByCity = async (req, res) => {
//     try {
//         const { city } = req.params;

//         const restaurant = await Restaurant.find({
//             city: { $regex: new RegExp(`^${city}$`, "i") }
//         }).populate('items')

//         if (!restaurant) {
//             return res.status(400).json({
//                 success: false,
//                 message: 'Shops not found.'
//             });
//         }

//         return res.status(200).json({
//             success: true,
//             message: 'All restaurants of your current city',
//             restaurant
//         })

//     } catch (error) {
//         return res.status(400).json({
//             success: false,
//             message: 'Restaurant not found in your current city.'
//         });
//     }
// }

const getAllRestaurantByCity = async (req, res) => {
    try {
        const { city } = req.params;

        // 1. Validate city
        if (!city || !city.trim()) {
            return res.status(400).json({
                success: false,
                message: "City is required."
            });
        }

        // 2. Pagination
        const page = Number(req.query.page) || 1;
        const limit = Number(req.query.limit) || 10;

        if (
            !Number.isInteger(page) ||
            !Number.isInteger(limit) ||
            page < 1 ||
            limit < 1 ||
            limit > 50
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid pagination parameters."
            });
        }

        const skip = (page - 1) * limit;

        // 3. Escape regex special characters
        const escapedCity = city.trim().replace(
            /[.*+?^${}()|[\]\\]/g,
            "\\$&"
        );

        // 4. Find restaurants
        const restaurants = await Restaurant.find({
            city: {
                $regex: new RegExp(`^${escapedCity}$`, "i")
            },
            isDeleted: { $ne: true }
        })
            .populate({
                path: "items",
                match: { isAvailable: { $ne: false } }
            })
            .skip(skip)
            .limit(limit)
            .sort({ createdAt: -1 });

        // 5. Check restaurants
        if (!restaurants.length) {
            return res.status(404).json({
                success: false,
                message: "No restaurant found in your city."
            });
        }

        // 6. Return restaurants
        return res.status(200).json({
            success: true,
            message: "All restaurants found in your city.",
            currentPage: page,
            totalRestaurants: await Restaurant.countDocuments({
                city: {
                    $regex: new RegExp(`^${escapedCity}$`, "i")
                },
                isDeleted: { $ne: true }
            }),
            restaurants
        });

    } catch (error) {
        console.error("Error while fetching restaurants:", error);

        return res.status(500).json({
            success: false,
            message: "Internal Server Error."
        });
    }
};



export {
    createRestaurant,
    editRestaurant,
    deleteRestaurant,
    getRestaurant,
    getAllRestaurantByCity,
    
};