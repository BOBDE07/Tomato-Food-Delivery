import mongoose from "mongoose";
import crypto from "crypto";

import { Order } from "../models/order.model.js";
import { FoodItem } from "../models/foodItems.model.js";
import { Restaurant } from "../models/restaurant.model.js";
import { queueOrderForDispatch } from "../services/dispatch.service.js";

const generateRequestHash = ({
    cartItems,
    paymentMethod,
    deliveryAddress,
}) => {
    const normalizedPayload = {
        cartItems: cartItems
            .map(({ foodItemId, quantity }) => ({
                foodItemId: foodItemId.toString(),
                quantity,
            }))
            .sort((a, b) =>
                a.foodItemId.localeCompare(b.foodItemId)
            ),

        paymentMethod,

        deliveryAddress: {
            text: deliveryAddress.text.trim(),
            location: {
                type: "Point",
                coordinates: deliveryAddress.location.coordinates,
            },
        },
    };

    return crypto
        .createHash("sha256")
        .update(JSON.stringify(normalizedPayload))
        .digest("hex");
};

const ALLOWED_TRANSITIONS = {
    placed: ["confirmed", "cancelled"],
    confirmed: ["preparing", "cancelled"],
    preparing: ["ready"],
    ready: [],
    cancelled: []
};

export const createOrder = async (req, res) => {
    let requestHash;
    let idempotencyKey;

    try {
        // 1. Extract request data
        const { cartItems, paymentMethod, deliveryAddress } = req.body;
        const userId = req.user._id;

        idempotencyKey = req.get("Idempotency-Key")?.trim();

        // 2. Validate cart
        if (!Array.isArray(cartItems) || cartItems.length === 0) {
            return res.status(400).json({
                success: false,
                message: "Cart is empty. Please add food items.",
            });
        }

        // 3. Validate payment method
        if (!["COD", "ONLINE"].includes(paymentMethod)) {
            return res.status(400).json({
                success: false,
                message: "Invalid payment method.",
            });
        }

        // 4. Validate delivery address
        if (
            !deliveryAddress ||
            typeof deliveryAddress.text !== "string" ||
            !deliveryAddress.text.trim()
        ) {
            return res.status(400).json({
                success: false,
                message: "Please add the delivery address.",
            });
        }

        const coordinates = deliveryAddress.location?.coordinates;

        if (
            deliveryAddress.location?.type !== "Point" ||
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
                message: "Please provide valid delivery coordinates.",
            });
        }

        // 5. Validate idempotency key
        if (!idempotencyKey || idempotencyKey.length > 128) {
            return res.status(400).json({
                success: false,
                message: "A valid Idempotency-Key header is required.",
            });
        }

        // 6. Validate cart items
        const seenItems = new Set();

        for (const cartItem of cartItems) {
            if (
                !cartItem ||
                !mongoose.isValidObjectId(cartItem.foodItemId) ||
                !Number.isSafeInteger(cartItem.quantity) ||
                cartItem.quantity < 1
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid food item ID or quantity.",
                });
            }

            const itemId = cartItem.foodItemId.toString();

            if (seenItems.has(itemId)) {
                return res.status(400).json({
                    success: false,
                    message: "Duplicate food items are not allowed.",
                });
            }

            seenItems.add(itemId);
        }

        // 7. Generate request hash
        requestHash = generateRequestHash({
            cartItems,
            paymentMethod,
            deliveryAddress,
        });

        // 8. Check existing order (idempotency)
        const existingOrder = await Order.findOne({
            user: userId,
            idempotencyKey,
        });

        if (existingOrder) {
            if (existingOrder.requestHash !== requestHash) {
                return res.status(409).json({
                    success: false,
                    message:
                        "Idempotency key already used with a different request.",
                });
            }

            return res.status(200).json({
                success: true,
                message: "Order already placed successfully.",
                order: existingOrder,
            });
        }

        // 9. Fetch all food items in one query
        const foodItemIds = cartItems.map(
            (item) => item.foodItemId
        );

        const foodItems = await FoodItem.find({
            _id: { $in: foodItemIds },
        }).lean();

        if (foodItems.length !== cartItems.length) {
            return res.status(404).json({
                success: false,
                message: "One or more food items were not found.",
            });
        }

        // 10. Fetch all restaurants in one query
        const restaurantIds = [
            ...new Set(
                foodItems.map((item) => item.restaurant.toString())
            ),
        ];

        const restaurants = await Restaurant.find({
            _id: { $in: restaurantIds },
        }).lean();

        if (restaurants.length !== restaurantIds.length) {
            return res.status(404).json({
                success: false,
                message: "One or more restaurants were not found.",
            });
        }

        const restaurantMap = new Map(
            restaurants.map((restaurant) => [
                restaurant._id.toString(),
                restaurant,
            ])
        );

        // 11. Create cart quantity map
        const cartMap = new Map(
            cartItems.map((item) => [
                item.foodItemId.toString(),
                item.quantity,
            ])
        );

        // 12. Group food items by restaurant
        const restaurantOrderMap = new Map();

        let foodSubtotalInPaise = 0;

        for (const foodItem of foodItems) {
            const restaurantId = foodItem.restaurant.toString();

            const restaurant = restaurantMap.get(restaurantId);

            if (!restaurant) {
                return res.status(404).json({
                    success: false,
                    message: "Restaurant not found.",
                });
            }

            // Check restaurant availability
            // Confirm isActive matches your Restaurant schema.
            if (restaurant.isActive === false) {
                return res.status(400).json({
                    success: false,
                    message: `${restaurant.name} is currently unavailable.`,
                });
            }

            // Check food item availability
            // Confirm isAvailable matches your FoodItem schema.
            if (foodItem.isAvailable === false) {
                return res.status(400).json({
                    success: false,
                    message: `${foodItem.foodName} is unavailable.`,
                });
            }

            const quantity = cartMap.get(
                foodItem._id.toString()
            );

            // Read actual price from MongoDB, never frontend.
            const priceInPaise = Math.round(
                Number(foodItem.foodPrice) * 100
            );

            if (
                !Number.isSafeInteger(priceInPaise) ||
                priceInPaise < 0
            ) {
                throw new Error(
                    `Invalid price for food item: ${foodItem._id}`
                );
            }

            const itemTotalInPaise = priceInPaise * quantity;

            if (!Number.isSafeInteger(itemTotalInPaise)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid order amount.",
                });
            }

            foodSubtotalInPaise += itemTotalInPaise;

            if (!Number.isSafeInteger(foodSubtotalInPaise)) {
                return res.status(400).json({
                    success: false,
                    message: "Order amount exceeds the allowed limit.",
                });
            }

            // Create restaurant group if it doesn't exist.
            if (!restaurantOrderMap.has(restaurantId)) {
                restaurantOrderMap.set(restaurantId, {
                    restaurant: restaurant._id,
                    owner: restaurant.owner,
                    items: [],
                    subTotalInPaise: 0,
                });
            }

            const restaurantOrder =
                restaurantOrderMap.get(restaurantId);

            restaurantOrder.items.push({
                item: foodItem._id,
                name: foodItem.foodName,
                image: foodItem.foodImage || "",
                priceInPaise,
                quantity,
            });

            restaurantOrder.subTotalInPaise += itemTotalInPaise;
        }

        // 13. Calculate delivery fee
        // Under ₹150 = ₹25 delivery fee.
        // ₹150 or above = free delivery.

        const deliveryFeeInPaise = foodSubtotalInPaise < 15000 ? 2500 : 0;

        const totalAmountInPaise = foodSubtotalInPaise + deliveryFeeInPaise;

        if (!Number.isSafeInteger(totalAmountInPaise)) {
            return res.status(400).json({
                success: false,
                message: "Invalid total order amount.",
            });
        }

        // 14. Convert restaurant map into array
        const restaurantOrders = Array.from(
            restaurantOrderMap.values()
        );

        // 15. Create order
        const [newOrder] = await Order.create([
            {
                user: userId,
                idempotencyKey,
                requestHash,
                paymentMethod,
                paymentStatus: "pending",
                deliveryAddress: {
                    text: deliveryAddress.text.trim(),
                    location: {
                        type: "Point",
                        coordinates,
                    },
                },
                deliveryFeeInPaise,
                totalAmountInPaise,

                restaurantOrders,

                orderStatus: "placed",
                deliveryStatus: "pending",
            },
        ]);

        // 16. Return success response
        return res.status(201).json({
            success: true,
            message: "Order placed successfully.",
            order: newOrder,
        });

    } catch (error) {
        console.error("Create Order Error:", error);

        // Handle concurrent duplicate requests.
        if (
            error.code === 11000 &&
            requestHash &&
            idempotencyKey
        ) {
            try {
                const existingOrder = await Order.findOne({
                    user: req.user._id,
                    idempotencyKey,
                });
                if (existingOrder) {
                    if (existingOrder.requestHash !== requestHash) {
                        return res.status(409).json({
                            success: false,
                            message:
                                "Idempotency key used with a different request.",
                        });
                    }
                    return res.status(200).json({
                        success: true,
                        message: "Order already placed successfully.",
                        order: existingOrder,
                    });
                }
            } catch (lookupError) {
                console.error(
                    "Idempotency lookup error:",
                    lookupError
                );
            }
        }
        return res.status(500).json({
            success: false,
            message: "Internal server error while placing order.",
        });
    }
};

export const getOrderById = async (req, res) => {
    try {
        // 1. Extract order ID from request parameters
        const { orderId } = req.params;

        // 2. Validate order ID
        if (!mongoose.isValidObjectId(orderId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid order ID.",
            });
        }

        // 3. Find order belonging to the logged-in user
        const order = await Order.findOne({
            _id: orderId,
            user: req.user._id,
        });

        // 4. Check whether order exists
        if (!order) {
            return res.status(404).json({
                success: false,
                message: "Order not found.",
            });
        }

        // 5. Return order
        return res.status(200).json({
            success: true,
            message: "Order found successfully.",
            orderId: order._id,
            order,
        });

    } catch (error) {
        console.error("Get Order By ID Error:", error);
        return res.status(500).json({
            success: false,
            message: "Internal server error while fetching order.",
        });
    }
};

export const getMyOrders = async (req, res) => {
    try {
        // 1. Get logged-in user ID
        const userId = req.user?._id;

        if (!userId) {
            return res.status(401).json({
                success: false,
                message: "Unauthorized. Please login first."
            });
        }

        // 2. Extract pagination values
        const page = Number(req.query.page) || 1;
        const limit = Number(req.query.limit) || 10;

        // 3. Validate pagination
        if (
            !Number.isInteger(page) ||
            !Number.isInteger(limit) ||
            page < 1 ||
            limit < 1 ||
            limit > 50
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid pagination parameters. Page must be positive and limit must be between 1 and 50."
            });
        }

        // 4. Calculate skip
        const skip = (page - 1) * limit;

        // 5. Fetch orders and total count
        const [orders, totalOrders] = await Promise.all([
            Order.find({ user: userId })
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit),

            Order.countDocuments({ user: userId })
        ]);

        // 6. Calculate pagination metadata
        const totalPages = Math.ceil(totalOrders / limit);

        return res.status(200).json({
            success: true,
            message: "Your orders fetched successfully.",
            orders,
            pagination: {
                currentPage: page,
                limit,
                totalOrders,
                totalPages,
                hasNextPage: page < totalPages,
                hasPreviousPage: page > 1
            }
        });

    } catch (error) {
        console.error("Get My Orders Error:", error);

        return res.status(500).json({
            success: false,
            message: "Internal server error while fetching your orders."
        });
    }
};

export const getRestaurantOrders = async (req, res) => {
    try {
        // 1. Get restaurant ID and authenticated owner ID
        const { restaurantId } = req.params;
        const ownerId = req.user?._id;

        // 2. Validate owner authentication
        if (!ownerId) {
            return res.status(401).json({
                success: false,
                message: "Unauthorized. Please login first."
            });
        }

        // 3. Validate restaurant ID
        if (!mongoose.isValidObjectId(restaurantId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid restaurant ID."
            });
        }

        // 4. Verify restaurant belongs to this owner
        const restaurant = await Restaurant.findOne({
            _id: restaurantId,
            owner: ownerId
        });

        if (!restaurant) {
            return res.status(404).json({
                success: false,
                message: "Restaurant not found."
            });
        }

        // 5. Pagination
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

        // 6. Fetch only this restaurant's suborders
        const result = await Order.aggregate([
            {
                $match: {
                    restaurantOrders: {
                        $elemMatch: {
                            restaurant: new mongoose.Types.ObjectId(restaurantId),
                            owner: new mongoose.Types.ObjectId(ownerId)
                        }
                    }
                }
            },
            {
                $sort: {
                    createdAt: -1
                }
            },
            {
                $project: {
                    user: 1,
                    paymentMethod: 1,
                    paymentStatus: 1,
                    deliveryAddress: 1,
                    createdAt: 1,
                    restaurantOrders: {
                        $filter: {
                            input: "$restaurantOrders",
                            as: "restaurantOrder",
                            cond: {
                                $and: [
                                    {
                                        $eq: [
                                            "$$restaurantOrder.restaurant",
                                            new mongoose.Types.ObjectId(restaurantId)
                                        ]
                                    },
                                    {
                                        $eq: [
                                            "$$restaurantOrder.owner",
                                            new mongoose.Types.ObjectId(ownerId)
                                        ]
                                    }
                                ]
                            }
                        }
                    }
                }
            },
            {
                $facet: {
                    orders: [
                        { $skip: skip },
                        { $limit: limit }
                    ],
                    totalCount: [
                        { $count: "total" }
                    ]
                }
            }
        ]);

        const orders = result[0]?.orders || [];
        const totalOrders = result[0]?.totalCount[0]?.total || 0;
        const totalPages = Math.ceil(totalOrders / limit);

        // 7. Response
        return res.status(200).json({
            success: true,
            message: "Restaurant orders fetched successfully.",
            orders,
            pagination: {
                currentPage: page,
                limit,
                totalOrders,
                totalPages,
                hasNextPage: page < totalPages,
                hasPreviousPage: page > 1
            }
        });

    } catch (error) {
        console.error("Get Restaurant Orders Error:", error);

        return res.status(500).json({
            success: false,
            message: "Internal server error while fetching restaurant orders."
        });
    }
};

export const getRestaurantOrderHistory = async (req, res) => {
    try {
        // 1. Extract request data
        const { restaurantId } = req.params;
        const ownerId = req.user?._id;

        // 2. Validate required fields
        if (!restaurantId) {
            return res.status(400).json({
                success: false,
                message: "Restaurant ID is required."
            });
        }

        if (!ownerId) {
            return res.status(401).json({
                success: false,
                message: "Unauthorized. Please login first."
            });
        }

        // 3. Validate MongoDB ID
        if (!mongoose.isValidObjectId(restaurantId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid restaurant ID."
            });
        }

        // 4. Find restaurant and its owner
        const restaurant = await Restaurant.findById(restaurantId)
            .populate("owner", "_id")
            .lean();

        if (!restaurant) {
            return res.status(404).json({
                success: false,
                message: "Restaurant not found."
            });
        }

        if (!restaurant.owner) {
            return res.status(404).json({
                success: false,
                message: "Restaurant owner not found."
            });
        }

        // 5. Verify ownership
        if (restaurant.owner._id.toString() !== ownerId.toString()) {
            return res.status(403).json({
                success: false,
                message: "You are not authorized to view this restaurant's order history."
            });
        }

        // 6. Extract and validate pagination
        const page = Number(req.query.page) || 1;
        const limit = Number(req.query.limit) || 10;

        if (
            !Number.isSafeInteger(page) ||
            !Number.isSafeInteger(limit) ||
            page < 1 ||
            limit < 1 ||
            limit > 50
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid pagination. Page must be positive and limit must be between 1 and 50."
            });
        }

        const skip = (page - 1) * limit;

        if (!Number.isSafeInteger(skip)) {
            return res.status(400).json({
                success: false,
                message: "Requested page is too large."
            });
        }

        // 7. Build aggregation pipeline
        const restaurantObjectId = new mongoose.Types.ObjectId(
            restaurantId
        );

        const historyPipeline = [
            // Find parent orders containing this restaurant
            {
                $match: {
                    "restaurantOrders.restaurant": restaurantObjectId
                }
            },

            // Convert restaurantOrders array into individual documents
            {
                $unwind: "$restaurantOrders"
            },

            // Keep only this restaurant's completed or cancelled orders
            {
                $match: {
                    "restaurantOrders.restaurant": restaurantObjectId,
                    $or: [
                        { "restaurantOrders.status": "cancelled" },
                        { deliveryStatus: "delivered" },
                        { deliveryStatus: "cancelled" }
                    ]
                }
            },

            // Sort newest orders first
            {
                $sort: {
                    createdAt: -1,
                    _id: -1
                }
            },

            // Get paginated data and total count together
            {
                $facet: {
                    orders: [
                        { $skip: skip },
                        { $limit: limit },
                        {
                            $project: {
                                _id: 0,
                                orderId: "$_id",
                                customerId: "$user",
                                paymentMethod: 1,
                                paymentStatus: 1,
                                totalAmountInPaise: 1,
                                deliveryStatus: 1,
                                createdAt: 1,
                                restaurantOrder: "$restaurantOrders"
                            }
                        }
                    ],
                    totalCount: [
                        { $count: "totalOrders" }
                    ]
                }
            }
        ];

        // 8. Execute aggregation
        const [result] = await Order.aggregate(historyPipeline);

        const orders = result?.orders || [];
        const totalOrders = result?.totalCount?.[0]?.totalOrders || 0;
        const totalPages = Math.ceil(totalOrders / limit);

        // 9. Return response
        return res.status(200).json({
            success: true,
            message: "Restaurant order history fetched successfully.",
            orders,
            pagination: {
                currentPage: page,
                limit,
                totalOrders,
                totalPages,
                hasNextPage: page < totalPages,
                hasPreviousPage: page > 1
            }
        });

    } catch (error) {
        console.error("Get Restaurant Order History Error:", error);

        return res.status(500).json({
            success: false,
            message: "Internal server error while fetching restaurant order history."
        });
    }
};

export const updateRestaurantOrderStatus = async (req, res) => {
    try {
        // 1. Extract request data
        const { orderId, restaurantOrderId } = req.params;
        const { status } = req.body;
        const ownerId = req.user?._id;

        // 2. Validate required fields
        if (!orderId || !restaurantOrderId) {
            return res.status(400).json({
                success: false,
                message: "Order ID and restaurant order ID are required.",
            });
        }

        if (!ownerId) {
            return res.status(401).json({
                success: false,
                message: "Unauthorized. Please login first.",
            });
        }

        if (typeof status !== "string" || !status.trim()) {
            return res.status(400).json({
                success: false,
                message: "A valid order status is required.",
            });
        }

        const newStatus = status.trim();

        // 3. Validate MongoDB IDs
        if (
            !mongoose.isValidObjectId(orderId) ||
            !mongoose.isValidObjectId(restaurantOrderId)
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid order ID or restaurant order ID.",
            });
        }

        // 4. Find parent order
        const order = await Order.findById(orderId);

        if (!order) {
            return res.status(404).json({
                success: false,
                message: "Order not found.",
            });
        }

        if (order.orderStatus === "cancelled") {
            return res.status(400).json({
                success: false,
                message: "Cannot update a cancelled order.",
            });
        }

        // 5. Find restaurant suborder
        const restaurantOrder = order.restaurantOrders.id(
            restaurantOrderId
        );

        if (!restaurantOrder) {
            return res.status(404).json({
                success: false,
                message: "Restaurant order not found.",
            });
        }

        // 6. Verify restaurant ownership
        const restaurant = await mongoose
            .model("Restaurant")
            .findById(restaurantOrder.restaurant)
            .select("owner");

        if (!restaurant) {
            return res.status(404).json({
                success: false,
                message: "Restaurant not found.",
            });
        }

        if (!restaurant.owner) {
            return res.status(404).json({
                success: false,
                message: "Restaurant owner not found.",
            });
        }

        if (restaurant.owner.toString() !== ownerId.toString()) {
            return res.status(403).json({
                success: false,
                message: "You are not authorized to update this restaurant order.",
            });
        }

        // 7. Validate status transition
        if (
            !Object.prototype.hasOwnProperty.call(
                ALLOWED_TRANSITIONS,
                newStatus
            )
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid order status.",
            });
        }

        const currentStatus = restaurantOrder.status;
        const allowedNextStatuses =
            ALLOWED_TRANSITIONS[currentStatus] || [];

        if (!allowedNextStatuses.includes(newStatus)) {
            return res.status(400).json({
                success: false,
                message: `Cannot change order status from ${currentStatus} to ${newStatus}.`,
            });
        }

        // 8. Atomically update the restaurant suborder.
        // The current status in the filter prevents concurrent
        // requests from applying the same transition twice.
        const updateResult = await Order.updateOne(
            {
                _id: orderId,
                orderStatus: { $ne: "cancelled" },
                restaurantOrders: {
                    $elemMatch: {
                        _id: restaurantOrderId,
                        owner: ownerId,
                        status: currentStatus,
                    },
                },
            },
            {
                $set: {
                    "restaurantOrders.$[restaurantOrder].status": newStatus,
                },
                $push: {
                    "restaurantOrders.$[restaurantOrder].statusHistory": {
                        status: newStatus,
                        updatedBy: ownerId,
                        updatedAt: new Date(),
                    },
                },
            },
            {
                arrayFilters: [
                    {
                        "restaurantOrder._id": restaurantOrderId,
                        "restaurantOrder.status": currentStatus,
                    },
                ],
                runValidators: true,
            }
        );

        if (updateResult.modifiedCount !== 1) {
            return res.status(409).json({
                success: false,
                message: "The restaurant order was updated by another request. Please refresh and try again.",
            });
        }

        // 9. Reload parent order after the atomic update
        const updatedOrder = await Order.findById(orderId);

        if (!updatedOrder) {
            return res.status(404).json({
                success: false,
                message: "Order not found after update.",
            });
        }

        const allRestaurantsConfirmed =
            updatedOrder.restaurantOrders.length > 0 &&
            updatedOrder.restaurantOrders.every(
                (restaurantOrder) =>
                    restaurantOrder.status === "confirmed"
            );

        // 10. Update parent order status when all restaurants confirm
        if (
            allRestaurantsConfirmed &&
            updatedOrder.orderStatus === "placed"
        ) {
            await Order.updateOne(
                {
                    _id: orderId,
                    orderStatus: "placed",
                    restaurantOrders: {
                        $not: {
                            $elemMatch: {
                                status: { $ne: "confirmed" },
                            },
                        },
                    },
                },
                {
                    $set: {
                        orderStatus: "confirmed",
                    },
                    $push: {
                        statusHistory: {
                            status: "confirmed",
                            updatedBy: null,
                            updatedAt: new Date(),
                            note: "All restaurant suborders confirmed.",
                        },
                    },
                }
            );
        }

        // 11. Queue dispatch when all restaurants confirm
        let dispatchResult = {
            queued: false,
            reason: "Waiting for all restaurant suborders to be confirmed.",
        };

        if (allRestaurantsConfirmed) {
            try {
                dispatchResult = await queueOrderForDispatch(orderId);
            } catch (dispatchError) {
                // The restaurant status update has already succeeded.
                // Do not tell the client the entire update failed.
                console.error(
                    "Dispatch queue error:",
                    dispatchError.message
                );

                dispatchResult = {
                    queued: false,
                    reason: "Restaurant order was updated, but dispatch could not be queued.",
                };
            }
        }

        // 12. Get latest order state for response
        const finalOrder = await Order.findById(orderId);

        const finalRestaurantOrder = finalOrder.restaurantOrders.id(
            restaurantOrderId
        );

        return res.status(200).json({
            success: true,
            message: `Restaurant order ${newStatus} successfully.`,
            restaurantOrder: finalRestaurantOrder,
            allRestaurantsConfirmed,
            orderStatus: finalOrder.orderStatus,
            dispatch: dispatchResult,
        });

    } catch (error) {
        console.error(
            "Update Restaurant Order Status Error:",
            error
        );

        return res.status(500).json({
            success: false,
            message: "Internal server error while updating restaurant order status.",
        });
    }
};


export const cancelOrder = async (req, res) => {
    try {
        // 1. Extract data
        const { orderId } = req.params;
        const userId = req.user?._id;
        const { cancellationReason } = req.body;

        // 2. Validate required fields
        if (!orderId) {
            return res.status(400).json({
                success: false,
                message: "Order ID is required."
            });
        }

        if (!userId) {
            return res.status(401).json({
                success: false,
                message: "Unauthorized. Please login first."
            });
        }

        // 3. Validate MongoDB ID
        if (!mongoose.isValidObjectId(orderId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid order ID."
            });
        }

        // 4. Find order belonging to logged-in user
        const order = await Order.findOne({
            _id: orderId,
            user: userId
        });

        if (!order) {
            return res.status(404).json({
                success: false,
                message: "Order not found."
            });
        }

        // 5. Check whether order can be cancelled
        if (
            order.orderStatus === "cancelled" ||
            order.deliveryStatus === "cancelled"
        ) {
            return res.status(400).json({
                success: false,
                message: "Order is already cancelled."
            });
        }

        if (
            order.deliveryStatus === "picked_up" ||
            order.deliveryStatus === "on_the_way" ||
            order.deliveryStatus === "reached_customer" ||
            order.deliveryStatus === "delivered"
        ) {
            return res.status(400).json({
                success: false,
                message: "Order cannot be cancelled at this stage."
            });
        }

        // 6. Update parent order status
        order.orderStatus = "cancelled";
        order.deliveryStatus = "cancelled";
        order.cancelledAt = new Date();
        order.cancellationReason =
            cancellationReason || "Cancelled by customer";

        // 7. Update restaurant suborders
        for (const restaurantOrder of order.restaurantOrders) {
            if (restaurantOrder.status !== "cancelled") {
                restaurantOrder.status = "cancelled";

                restaurantOrder.statusHistory.push({
                    status: "cancelled",
                    updatedBy: userId,
                    updatedAt: new Date()
                });
            }
        }

        // 8. Save changes
        await order.save();

        // 9. Return response
        return res.status(200).json({
            success: true,
            message: "Order cancelled successfully.",
            order
        });

    } catch (error) {
        console.error("Cancel Order Error:", error);

        return res.status(500).json({
            success: false,
            message: "Internal server error while cancelling order."
        });
    }
};

export const getOrderStatus = async (req, res) => {
    try {
        // 1. Extract IDs
        const { orderId } = req.params;
        const userId = req.user?._id;

        // 2. Validate required fields
        if (!orderId) {
            return res.status(400).json({
                success: false,
                message: "Order ID is required."
            });
        }

        if (!userId) {
            return res.status(401).json({
                success: false,
                message: "Unauthorized. Please login first."
            });
        }

        // 3. Validate MongoDB ID
        if (!mongoose.isValidObjectId(orderId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid order ID."
            });
        }

        // 4. Find order belonging to the logged-in user
        const order = await Order.findOne({
            _id: orderId,
            user: userId
        })
        .select(
            "orderStatus deliveryStatus restaurantOrders deliveryPartner estimatedDeliveryTime createdAt deliveredAt cancelledAt"
        );

        // 5. Check order existence
        if (!order) {
            return res.status(404).json({
                success: false,
                message: "Order not found."
            });
        }

        // 6. Return order tracking information
        return res.status(200).json({
            success: true,
            message: "Order status fetched successfully.",
            tracking: order
        });

    } catch (error) {
        console.error("Get Order Status Error:", error);

        return res.status(500).json({
            success: false,
            message: "Internal server error while fetching order status."
        });
    }
};

/* 
updateRestaurantOrderStatus
cancelOrder
getOrderStatus
*/

