import mongoose from "mongoose";
import { User } from "../models/user.model.js";
import { DeliveryBoy } from "../models/deliveryBoy.model.js";
import { Order , DELIVERY_STATUSES } from "../models/order.model.js";
import { DeliveryOffer } from "../models/deliveryOffer.model.js";
import { getIO } from "../config/socket.js";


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

        const allowedVehicles = ["bike", "scooter", "bicycle", "ev"];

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
        const userId = req.user?._id;

        if (!userId) {
            return res.status(401).json({
                success: false,
                message: "Unauthorized user."
            });
        }

        const { availabilityStatus } = req.body;

        if (!["available", "offline"].includes(availabilityStatus)) {
            return res.status(400).json({
                success: false,
                message: "Invalid availability status. Choose available or offline."
            });
        }

        const deliveryBoy = await DeliveryBoy.findOne({ user: userId });

        if (!deliveryBoy) {
            return res.status(404).json({
                success: false,
                message: "Delivery boy not found in database."
            });
        }

        if (!deliveryBoy.isVerified) {
            return res.status(403).json({
                success: false,
                message: "Your delivery boy profile is not verified."
            });
        }

        const now = new Date();
        const locationCutoff = new Date(now.getTime() - 60 * 1000);

        // Going online requires a recent location.
        if (availabilityStatus === "available") {
            const locationTime = deliveryBoy.lastLocationUpdatedAt
                ? new Date(deliveryBoy.lastLocationUpdatedAt)
                : null;

            if (
                !deliveryBoy.currentLocation ||
                !locationTime ||
                locationTime < locationCutoff ||
                locationTime > now
            ) {
                return res.status(409).json({
                    success: false,
                    message: "Please update your location before going online."
                });
            }
        }

        // Atomic update: dispatch cannot reserve this rider at the same time.
        const filter = {
            _id: deliveryBoy._id,
            isVerified: true,
            activeOrder: null
        };

        if (availabilityStatus === "available") {
            filter.currentLocation = { $ne: null };
            filter.lastLocationUpdatedAt = {
                $gte: locationCutoff,
                $lte: now
            };
        }

        const updatedDeliveryBoy = await DeliveryBoy.findOneAndUpdate(
            filter,
            {
                $set: { availabilityStatus }
            },
            {
                new: true,
                runValidators: true
            }
        ).select("-__v");

        if (!updatedDeliveryBoy) {
            return res.status(409).json({
                success: false,
                message: "Your availability could not be updated. You may have an active order or your location may be outdated."
            });
        }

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
        const userId = req.user?._id;

        if (!userId) {
            return res.status(401).json({
                success: false,
                message: "Unauthorized user."
            });
        }

        // Find authenticated delivery partner
        const deliveryBoy = await DeliveryBoy.findOne({
            user: userId
        });

        if (!deliveryBoy) {
            return res.status(404).json({
                success: false,
                message: "Delivery boy not found."
            });
        }

        if (!deliveryBoy.isVerified) {
            return res.status(403).json({
                success: false,
                message: "Delivery boy is not verified."
            });
        }

        // Validate GPS coordinates
        const { longitude, latitude } = req.body;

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

        // Update location in MongoDB
        const updatedDeliveryBoy = await DeliveryBoy.findByIdAndUpdate(
            deliveryBoy._id,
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
        ).select(
            "currentLocation lastLocationUpdatedAt availabilityStatus activeOrder"
        );

        // Broadcast location only for the currently assigned order
        if (updatedDeliveryBoy.activeOrder) {
            const order = await Order.findOne({
                _id: updatedDeliveryBoy.activeOrder,
                deliveryPartner: updatedDeliveryBoy._id,
                orderStatus: { $ne: "cancelled" }
            }).select("_id deliveryStatus");

            if (order) {
                const io = getIO();

                io.to(`order:${order._id}`).emit(
                    "rider:location:update",
                    {
                        orderId: order._id.toString(),
                        deliveryBoyId: updatedDeliveryBoy._id.toString(),
                        location: {
                            latitude,
                            longitude
                        },
                        timestamp: updatedDeliveryBoy.lastLocationUpdatedAt
                    }
                );
            }
        }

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
        const userId = req.user?._id;

        if (!userId) {
            return res.status(401).json({
                success: false,
                message: "Unauthorized user."
            });
        }

        const deliveryBoy = await DeliveryBoy.findOne({ user: userId });

        if (!deliveryBoy) {
            return res.status(404).json({
                success: false,
                message: "Delivery boy not found in database."
            });
        }

        const {
            page = 1,
            limit = 10,
            status,
            startDate,
            endDate
        } = req.query;

        const pageNumber = Number(page);
        const limitNumber = Number(limit);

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

        // Use the actual fields from the Order model.
        const filter = {
            deliveryPartner: deliveryBoy._id
        };

        if (status !== undefined) {
            if (
                typeof status !== "string" ||
                !DELIVERY_STATUSES.includes(status.trim())
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid delivery status."
                });
            }

            filter.deliveryStatus = status.trim();
        }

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

        const skip = (pageNumber - 1) * limitNumber;

        const [orders, totalOrders] = await Promise.all([
            Order.find(filter)
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limitNumber),

            Order.countDocuments(filter)
        ]);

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

export const acceptDeliveryOffer = async (req, res) => {
    let reservedDeliveryBoy = false;
    let assignedOrder = false;

    let deliveryBoyId;
    let orderId;
    let offerId;

    try {
        const userId = req.user?.id || req.user?._id;
        offerId = req.params.offerId;

        if (!userId) {
            return res.status(401).json({
                success: false,
                message: "Unauthorized user."
            });
        }

        if (!mongoose.isValidObjectId(offerId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid offer ID."
            });
        }

        const deliveryBoy = await DeliveryBoy.findOne({
            user: userId
        });

        if (!deliveryBoy) {
            return res.status(404).json({
                success: false,
                message: "Delivery boy profile not found."
            });
        }

        deliveryBoyId = deliveryBoy._id;

        if (!deliveryBoy.isVerified) {
            return res.status(403).json({
                success: false,
                message: "Your delivery partner account is not verified."
            });
        }

        const offer = await DeliveryOffer.findById(offerId);

        if (!offer) {
            return res.status(404).json({
                success: false,
                message: "Delivery offer not found."
            });
        }

        if (offer.deliveryBoy.toString() !== deliveryBoyId.toString()) {
            return res.status(403).json({
                success: false,
                message: "This offer does not belong to you."
            });
        }

        orderId = offer.order;

        // Idempotent retry: the first request may have succeeded
        // even if the client did not receive its response.
        if (offer.status === "accepted") {
            const alreadyAssignedOrder = await Order.findOne({
                _id: orderId,
                deliveryPartner: deliveryBoyId,
                // deliveryStatus: "assigned"
            });

            if (alreadyAssignedOrder) {
                return res.status(200).json({
                    success: true,
                    message: "This offer has already been accepted by you.",
                    data: {
                        order: alreadyAssignedOrder,
                        offer
                    }
                });
            }

            return res.status(409).json({
                success: false,
                message: "This offer is no longer available."
            });
        }

        if (offer.status !== "pending") {
            return res.status(409).json({
                success: false,
                message: "This offer is no longer available."
            });
        }

        const now = new Date();

        if (!offer.expiresAt || new Date(offer.expiresAt) <= now) {
            await DeliveryOffer.updateOne(
                {
                    _id: offerId,
                    status: "pending"
                },
                {
                    $set: { status: "expired" }
                }
            );

            return res.status(410).json({
                success: false,
                message: "This offer has expired."
            });
        }

        // Rider must be available and have a recent GPS location.
        const locationCutoff = new Date(now.getTime() - 60 * 1000);

        if (
            deliveryBoy.availabilityStatus !== "available" ||
            deliveryBoy.activeOrder ||
            !deliveryBoy.currentLocation ||
            !deliveryBoy.lastLocationUpdatedAt ||
            new Date(deliveryBoy.lastLocationUpdatedAt) < locationCutoff ||
            new Date(deliveryBoy.lastLocationUpdatedAt) > now
        ) {
            return res.status(409).json({
                success: false,
                message: "You must be available and have a recent location to accept this offer."
            });
        }

        // Validate the parent order.
        const order = await Order.findById(orderId);

        if (!order) {
            return res.status(404).json({
                success: false,
                message: "Order not found."
            });
        }

        if (order.orderStatus === "cancelled") {
            return res.status(409).json({
                success: false,
                message: "This order has been cancelled."
            });
        }

        if (order.deliveryPartner || order.deliveryStatus !== "pending") {
            return res.status(409).json({
                success: false,
                message: "This order has already been assigned."
            });
        }

        if (
            !order.restaurantOrders?.length ||
            !order.restaurantOrders.every(
                restaurantOrder => restaurantOrder.status === "confirmed"
            )
        ) {
            return res.status(409).json({
                success: false,
                message: "All restaurants must confirm the order before delivery assignment."
            });
        }

        // Online orders must be paid before dispatch.
        if (
            order.paymentMethod === "ONLINE" &&
            order.paymentStatus !== "paid"
        ) {
            return res.status(409).json({
                success: false,
                message: "Payment has not been completed."
            });
        }

        // 1. Atomically reserve the rider.
        const reservedBoy = await DeliveryBoy.findOneAndUpdate(
            {
                _id: deliveryBoyId,
                isVerified: true,
                availabilityStatus: "available",
                activeOrder: null,
                currentLocation: { $ne: null },
                lastLocationUpdatedAt: {
                    $gte: locationCutoff,
                    $lte: now
                }
            },
            {
                $set: {
                    availabilityStatus: "busy",
                    activeOrder: orderId
                }
            },
            {
                new: true
            }
        );

        if (!reservedBoy) {
            return res.status(409).json({
                success: false,
                message: "You are no longer available to accept this offer."
            });
        }

        reservedDeliveryBoy = true;

        // 2. Atomically assign the parent order.
        const updatedOrder = await Order.findOneAndUpdate(
            {
                _id: orderId,
                deliveryPartner: null,
                deliveryStatus: "pending",
                orderStatus: { $ne: "cancelled" },
                "restaurantOrders.0": { $exists: true },
                restaurantOrders: {
                    $not: {
                        $elemMatch: {
                            status: { $ne: "confirmed" }
                        }
                    }
                }
            },
            {
                $set: {
                    deliveryPartner: deliveryBoyId,
                    deliveryStatus: "assigned",
                    dispatchStatus: "assigned"
                }
            },
            {
                new: true
            }
        );

        if (!updatedOrder) {
            const error = new Error("Order assignment conflict.");
            error.code = "ASSIGNMENT_CONFLICT";
            throw error;
        }

        assignedOrder = true;

        // 3. Accept this offer only if it is still pending and unexpired.
        const acceptedOffer = await DeliveryOffer.findOneAndUpdate(
            {
                _id: offerId,
                order: orderId,
                deliveryBoy: deliveryBoyId,
                status: "pending",
                expiresAt: { $gt: new Date() }
            },
            {
                $set: {
                    status: "accepted",
                    acceptedAt: new Date()
                }
            },
            {
                new: true
            }
        );

        if (!acceptedOffer) {
            const error = new Error("Offer acceptance conflict.");
            error.code = "ASSIGNMENT_CONFLICT";
            throw error;
        }

        // 4. Invalidate competing offers.
        try {
            await DeliveryOffer.updateMany(
                {
                    order: orderId,
                    _id: { $ne: offerId },
                    status: "pending"
                },
                {
                    $set: {
                        status: "expired"
                    }
                }
            );
        } catch (error) {
            // Assignment succeeded. Log this for later reconciliation.
            console.error(
                "Could not invalidate competing offers:",
                error.message
            );
        }

        return res.status(200).json({
            success: true,
            message: "Delivery offer accepted successfully.",
            data: {
                order: updatedOrder,
                offer: acceptedOffer
            }
        });

    } catch (error) {
        console.error("Accept delivery offer error:", error);

        // Compensating rollback if the rider was reserved but
        // the complete assignment flow did not finish.
        if (assignedOrder) {
            await Order.updateOne(
                {
                    _id: orderId,
                    deliveryPartner: deliveryBoyId
                },
                {
                    $set: {
                        deliveryPartner: null,
                        deliveryStatus: "pending",
                        dispatchStatus: "searching"
                    }
                }
            ).catch(rollbackError => {
                console.error("Order rollback failed:", rollbackError);
            });
        }

        if (reservedDeliveryBoy) {
            await DeliveryBoy.updateOne(
                {
                    _id: deliveryBoyId,
                    activeOrder: orderId
                },
                {
                    $set: {
                        activeOrder: null,
                        availabilityStatus: "available"
                    }
                }
            ).catch(rollbackError => {
                console.error("Delivery boy rollback failed:", rollbackError);
            });
        }

        if (error.code === "ASSIGNMENT_CONFLICT") {
            return res.status(409).json({
                success: false,
                message: "This offer or order was accepted by another request. Please refresh your offers."
            });
        }

        return res.status(500).json({
            success: false,
            message: "Unable to accept delivery offer. Please try again."
        });
    }
};



