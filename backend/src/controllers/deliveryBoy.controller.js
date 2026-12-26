import mongoose from "mongoose";
import { User } from "../models/user.model.js";
import { DeliveryBoy } from "../models/deliveryBoy.model.js";

export const createDeliveryBoyProfile = async (req, res) => {
    try {
        // 1. Get authenticated user ID
        const userId = req.user?._id;
        if (!userId) {
            return res.status(401).json({
                success: false,
                message: "Unauthorized. Please login first.",
            });
        }

        if (!mongoose.isValidObjectId(userId)) {
            return res.status(401).json({
                success: false,
                message: "Invalid user authentication.",
            });
        }

        // 2. Find user in database
        const user = await User.findById(userId).select("role");
        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User not found.",
            });
        }

        // 3. Check user role
        if (user.role !== "deliveryBoy") {
            return res.status(403).json({
                success: false,
                message: "You are not authorized to create a delivery boy profile.",
            });
        }

        // 4. Check existing delivery boy profile
        const existingProfile = await DeliveryBoy.exists({
            user: userId,
        });

        if (existingProfile) {
            return res.status(409).json({
                success: false,
                message: "Delivery boy profile already exists.",
            });
        }

        // 5. Get vehicle information
        let { vehicleType, vehicleNumber, licenseNumber } = req.body;

        if (typeof vehicleType !== "string") {
            return res.status(400).json({
                success: false,
                message: "Vehicle type is required.",
            });
        }

        vehicleType = vehicleType.trim().toLowerCase();

        const allowedVehicles = [ "bike", "scooter", "bicycle", "ev" ];

        if (!allowedVehicles.includes(vehicleType)) {
            return res.status(400).json({
                success: false,
                message: "Invalid vehicle type.",
            });
        }

        // 6. Validate motor vehicle information
        if (vehicleType !== "bicycle") {
            if (
                typeof vehicleNumber !== "string" ||
                !vehicleNumber.trim()
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Vehicle number is required.",
                });
            }

            if (
                typeof licenseNumber !== "string" ||
                !licenseNumber.trim()
            ) {
                return res.status(400).json({
                    success: false,
                    message: "License number is required.",
                });
            }

            vehicleNumber = vehicleNumber.trim().toUpperCase();
            licenseNumber = licenseNumber.trim().toUpperCase();
        } else {
            // Bicycle does not require registration or driving licence.
            vehicleNumber = undefined;
            licenseNumber = undefined;
        }

        // 7. Create delivery boy profile
        const deliveryBoy = await DeliveryBoy.create({
            user: userId,
            vehicleType,
            vehicleNumber,
            licenseNumber,
            isVerified: false,
        });

        // 8. Return response
        return res.status(201).json({
            success: true,
            message: "Delivery boy profile created successfully.",
            deliveryBoy,
        });

    } catch (error) {
        console.error("Create Delivery Boy Error:", error);

        // Handle duplicate key errors
        if (error.code === 11000) {
            return res.status(409).json({
                success: false,
                message: "A delivery boy profile or vehicle/license number already exists.",
            });
        }

        // Handle Mongoose validation errors
        if (error.name === "ValidationError") {
            return res.status(400).json({
                success: false,
                message: error.message,
            });
        }

        return res.status(500).json({
            success: false,
            message: "Internal server error while creating delivery boy profile.",
        });
    }
};

export const getDeliveryBoyProfile = async (req, res) => {
    try {
        // 1. Get authenticated user ID
        const userId = req.user?._id;

        if (!userId) {
            return res.status(401).json({
                success: false,
                message: "Unauthorized. Please login first.",
            });
        }

        if (!mongoose.isValidObjectId(userId)) {
            return res.status(401).json({
                success: false,
                message: "Invalid user authentication.",
            });
        }

        // 2. Verify user exists and has deliveryBoy role
        const user = await User.findById(userId).select("role");

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User not found.",
            });
        }

        if (user.role !== "deliveryBoy") {
            return res.status(403).json({
                success: false,
                message: "You are not authorized to access this profile.",
            });
        }

        // 3. Find delivery boy profile
        const deliveryBoy = await DeliveryBoy.findOne({
            user: userId,
        }).populate("user", "fullName email phone");

        if (!deliveryBoy) {
            return res.status(404).json({
                success: false,
                message: "Delivery boy profile not found.",
            });
        }

        // 4. Return profile
        return res.status(200).json({
            success: true,
            message: "Delivery boy profile fetched successfully.",
            deliveryBoy,
        });

    } catch (error) {
        console.error("Get Delivery Boy Profile Error:", error);

        return res.status(500).json({
            success: false,
            message: "Internal server error while fetching delivery boy profile.",
        });
    }
};


export const updateDeliveryBoyProfile = async (req, res) => {
    try {
        // 1. Get authenticated user ID
        const userId = req.user?._id;

        if (!userId) {
            return res.status(401).json({
                success: false,
                message: "Unauthorized. Please login first.",
            });
        }

        if (!mongoose.isValidObjectId(userId)) {
            return res.status(401).json({
                success: false,
                message: "Invalid user authentication.",
            });
        }

        // 2. Find user
        const user = await User.findById(userId).select("role");

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User not found.",
            });
        }

        // 3. Check role
        if (user.role !== "deliveryBoy") {
            return res.status(403).json({
                success: false,
                message: "You are not authorized to update this profile.",
            });
        }

        // 4. Find existing delivery boy profile
        const existingProfile = await DeliveryBoy.findOne({
            user: userId,
        });

        if (!existingProfile) {
            return res.status(404).json({
                success: false,
                message: "Delivery boy profile not found.",
            });
        }

        // 5. Get update information
        const { vehicleType, vehicleNumber, licenseNumber } = req.body;

        if (
            !req.body ||
            Object.keys(req.body).length === 0
        ) {
            return res.status(400).json({
                success: false,
                message: "Please provide information to update.",
            });
        }

        // 6. Allow only permitted fields
        const allowedFields = [
            "vehicleType",
            "vehicleNumber",
            "licenseNumber",
        ];

        const invalidFields = Object.keys(req.body).filter(
            (field) => !allowedFields.includes(field)
        );

        if (invalidFields.length > 0) {
            return res.status(400).json({
                success: false,
                message: `You cannot update these fields: ${invalidFields.join(", ")}`,
            });
        }

        // 7. Prepare updated values
        const updatedVehicleType =
            vehicleType !== undefined
                ? vehicleType
                : existingProfile.vehicleType;

        if (
            typeof updatedVehicleType !== "string" ||
            !["bike", "scooter", "bicycle", "ev"].includes(
                updatedVehicleType.trim().toLowerCase()
            )
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid vehicle type.",
            });
        }

        const normalizedVehicleType = updatedVehicleType.trim().toLowerCase();

        const updateData = {
            vehicleType: normalizedVehicleType,
        };

        // 8. Validate motor vehicle information
        if (normalizedVehicleType !== "bicycle") {
            const updatedVehicleNumber =
                vehicleNumber !== undefined
                    ? vehicleNumber
                    : existingProfile.vehicleNumber;

            const updatedLicenseNumber =
                licenseNumber !== undefined
                    ? licenseNumber
                    : existingProfile.licenseNumber;

            if (
                typeof updatedVehicleNumber !== "string" ||
                !updatedVehicleNumber.trim()
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Vehicle number is required.",
                });
            }

            if (
                typeof updatedLicenseNumber !== "string" ||
                !updatedLicenseNumber.trim()
            ) {
                return res.status(400).json({
                    success: false,
                    message: "License number is required.",
                });
            }

            updateData.vehicleNumber = updatedVehicleNumber.trim().toUpperCase();

            updateData.licenseNumber = updatedLicenseNumber.trim().toUpperCase();

        } else {
            // Bicycle does not require registration or driving licence.
            updateData.vehicleNumber = undefined;
            updateData.licenseNumber = undefined;
        }

        // 9. Update profile
        const updatedProfile = await DeliveryBoy.findOneAndUpdate(
            { user: userId },
            {
                $set: updateData,
                $unset:
                    normalizedVehicleType === "bicycle"
                        ? {
                            vehicleNumber: 1,
                            licenseNumber: 1,
                        }
                        : {},
            },
            {
                new: true,
                runValidators: true,
            }
        );

        if (!updatedProfile) {
            return res.status(404).json({
                success: false,
                message: "Delivery boy profile not found.",
            });
        }

        // 10. Return response
        return res.status(200).json({
            success: true,
            message: "Delivery boy profile updated successfully.",
            deliveryBoy: updatedProfile,
        });

    } catch (error) {
        console.error("Update Delivery Boy Profile Error:", error);

        // Duplicate vehicle/license number
        if (error.code === 11000) {
            return res.status(409).json({
                success: false,
                message: "Vehicle number or license number already registered.",
            });
        }

        if (error.name === "ValidationError") {
            return res.status(400).json({
                success: false,
                message: error.message,
            });
        }

        return res.status(500).json({
            success: false,
            message: "Internal server error while updating delivery boy profile.",
        });
    }
};


export const updateAvailability = async (req, res) => {
    try {
        // 1. Get authenticated user ID
        const userId = req.user?._id;

        if (!userId) {
            return res.status(401).json({
                success: false,
                message: "Unauthorized user."
            });
        }

        // 2. Find delivery boy profile
        const deliveryBoy = await DeliveryBoy.findOne({ user: userId });

        if (!deliveryBoy) {
            return res.status(404).json({
                success: false,
                message: "Delivery boy not found in database."
            });
        }

        // 3. Check verification status
        if (!deliveryBoy.isVerified) {
            return res.status(403).json({
                success: false,
                message: "Your delivery boy profile is not verified."
            });
        }

        // 4. Validate requested availability status
        const { availabilityStatus } = req.body;

        if (!["available", "offline"].includes(availabilityStatus)) {
            return res.status(400).json({
                success: false,
                message: "Invalid availability status. Choose available or offline."
            });
        }

        // 5. Prevent status changes when an order is active
        if (deliveryBoy.activeOrder) {
            return res.status(409).json({
                success: false,
                message: "You cannot change availability while an order is active."
            });
        }

        // 6. Check location before going online
        if (availabilityStatus === "available") {
            if (
                !deliveryBoy.currentLocation ||
                !deliveryBoy.lastLocationUpdatedAt
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Please update your location before going online."
                });
            }

            const locationAge =
                Date.now() - new Date(deliveryBoy.lastLocationUpdatedAt).getTime();

            // Location must be updated within the last 60 seconds
            if (
                !Number.isFinite(locationAge) ||
                locationAge < 0 ||
                locationAge > 60 * 1000
            ) {
                return res.status(409).json({
                    success: false,
                    message: "Your location is outdated. Please update your location."
                });
            }
        }

        // 7. Update availability
        const updatedDeliveryBoy = await DeliveryBoy.findByIdAndUpdate(
            deliveryBoy._id,
            {
                $set: { availabilityStatus }
            },
            {
                new: true,
                runValidators: true
            }
        );

        return res.status(200).json({
            success: true,
            message: `You are now ${availabilityStatus}.`,
            deliveryBoy: updatedDeliveryBoy
        });

    } catch (error) {
        console.error("Update availability error:", error);

        return res.status(500).json({
            success: false,
            message: "Internal server error."
        });
    }
};


export const updateLocation = async (req, res) => {
    try {
        // 1. Get authenticated user ID
        const userId = req.user?._id;

        if (!userId) {
            return res.status(401).json({
                success: false,
                message: "Unauthorized user."
            });
        }

        // 2. Find delivery boy
        const deliveryBoy = await DeliveryBoy.findOne({ user: userId });

        if (!deliveryBoy) {
            return res.status(404).json({
                success: false,
                message: "Delivery boy not found in database."
            });
        }

        // 3. Check verification
        if (!deliveryBoy.isVerified) {
            return res.status(403).json({
                success: false,
                message: "Delivery boy is not verified."
            });
        }

        // 4. Get coordinates from request body
        const { longitude, latitude } = req.body;

        // 5. Validate coordinates
        if (
            typeof latitude !== "number" ||
            typeof longitude !== "number" ||
            !Number.isFinite(latitude) ||
            !Number.isFinite(longitude) ||
            latitude < -90 ||
            latitude > 90 ||
            longitude < -180 ||
            longitude > 180
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid latitude or longitude."
            });
        }

        // 6. Update location in MongoDB
        const updatedDeliveryBoy = await DeliveryBoy.findOneAndUpdate(
            { user: userId },
            {
                $set: {
                    currentLocation: {
                        type: "Point",
                        coordinates: [longitude, latitude]
                    },
                    lastLocationUpdatedAt: new Date()
                }
            },
            {
                new: true,
                runValidators: true
            }
        ).select("currentLocation lastLocationUpdatedAt availabilityStatus");

        // 7. Return success response
        return res.status(200).json({
            success: true,
            message: "Delivery boy location updated successfully.",
            deliveryBoy: updatedDeliveryBoy
        });

    } catch (error) {
        console.error("Update location error:", error);

        return res.status(500).json({
            success: false,
            message: "Internal server error."
        });
    }
};

export const getDeliveryBoyOrders = async (req, res) => {
    try {
        // 1. Get authenticated user ID
        const userId = req.user?._id;

        if (!userId) {
            return res.status(401).json({
                success: false,
                message: "Unauthorized user."
            });
        }

        // 2. Find delivery boy profile
        const deliveryBoy = await DeliveryBoy.findOne({ user: userId });

        if (!deliveryBoy) {
            return res.status(404).json({
                success: false,
                message: "Delivery boy not found in database."
            });
        }

        // 3. Get pagination and filter parameters
        const {
            page = 1,
            limit = 10,
            status,
            startDate,
            endDate
        } = req.query;

        const pageNumber = Number(page);
        const limitNumber = Number(limit);

        // 4. Validate pagination
        if (
            !Number.isInteger(pageNumber) ||
            !Number.isInteger(limitNumber) ||
            pageNumber < 1 ||
            limitNumber < 1 ||
            limitNumber > 50
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid pagination parameters."
            });
        }

        // 5. Build order query
        const filter = {
            deliveryBoy: deliveryBoy._id
        };

        if (status) {
            if (typeof status !== "string" || !status.trim()) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid order status."
                });
            }

            filter.status = status.trim();
        }

        // 6. Apply date filters
        if (startDate || endDate) {
            const dateFilter = {};

            if (startDate) {
                const start = new Date(startDate);

                if (Number.isNaN(start.getTime())) {
                    return res.status(400).json({
                        success: false,
                        message: "Invalid start date."
                    });
                }

                dateFilter.$gte = start;
            }

            if (endDate) {
                const end = new Date(endDate);

                if (Number.isNaN(end.getTime())) {
                    return res.status(400).json({
                        success: false,
                        message: "Invalid end date."
                    });
                }

                dateFilter.$lte = end;
            }

            if (
                dateFilter.$gte &&
                dateFilter.$lte &&
                dateFilter.$gte > dateFilter.$lte
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Start date cannot be after end date."
                });
            }

            filter.createdAt = dateFilter;
        }

        // 7. Calculate pagination
        const skip = (pageNumber - 1) * limitNumber;

        // 8. Fetch orders and total count
        const [orders, totalOrders] = await Promise.all([
            Order.find(filter)
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limitNumber),

            Order.countDocuments(filter)
        ]);

        // 9. Return response
        return res.status(200).json({
            success: true,
            message: "Delivery boy orders fetched successfully.",
            orders,
            pagination: {
                currentPage: pageNumber,
                totalPages: Math.ceil(totalOrders / limitNumber),
                totalOrders,
                limit: limitNumber,
                hasNextPage: pageNumber * limitNumber < totalOrders,
                hasPreviousPage: pageNumber > 1
            }
        });

    } catch (error) {
        console.error("Get delivery boy orders error:", error);

        return res.status(500).json({
            success: false,
            message: "Internal server error."
        });
    }
};



