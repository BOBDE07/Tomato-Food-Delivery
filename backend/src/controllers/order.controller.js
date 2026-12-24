import mongoose from "mongoose";
import {
    Order,
    ORDER_STATUSES,
    PAYMENT_METHODS,
} from "../models/order.model.js";
import { Restaurant } from "../models/restaurant.model.js";
import { FoodItem } from "../models/foodItems.model.js";
import { getIO } from '../socket/index.js' ;

const ACTIVE_STATUSES = [
    "placed",
    "confirmed",
    "preparing",
    "ready",
    "out_for_delivery",
];

const HISTORY_STATUSES = ["delivered", "cancelled"];

const ALLOWED_STATUS_TRANSITIONS = {
    placed: ["confirmed", "cancelled"],
    confirmed: ["preparing", "cancelled"],
    preparing: ["ready"],
    ready: ["out_for_delivery"],
    out_for_delivery: ["delivered"],
    delivered: [],
    cancelled: [],
};

const RIDER_ONLY_STATUSES = [
    "assigned",
    "picked_up",
    "out_for_delivery",
    "reached_customer",
    "delivered",
];
const NEARBY_RIDER_RADIUS_METERS = 5000; // 5 km

const parsePagination = (query) => {
    const page = Math.max(1, parseInt(query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(query.limit, 10) || 10));
    return { page, limit, skip: (page - 1) * limit };
};

const filterOrdersForOwner = (orders, ownerId, allowedStatuses = null) => {
    return orders
        .map((order) => {
            const obj = order.toObject();
            obj.restaurantOrders = obj.restaurantOrders.filter((ro) => {
                const ownerMatch = ro.owner.toString() === ownerId.toString();
                const statusMatch = allowedStatuses
                    ? allowedStatuses.includes(ro.status)
                    : true;
                return ownerMatch && statusMatch;
            });
            return obj;
        })
        .filter((order) => order.restaurantOrders.length > 0);
};

// POST /api/order/place-order
const placeOrder = async (req, res) => {
    try {
        const { cartItems, paymentMethod, deliveryAddress } = req.body;

        if (!Array.isArray(cartItems) || cartItems.length === 0) {
            return res.status(400).json({
                success: false,
                message: "Cart is empty.",
            });
        }

        if (!PAYMENT_METHODS.includes(paymentMethod)) {
            return res.status(400).json({
                success: false,
                message: `Invalid payment method. Allowed: ${PAYMENT_METHODS.join(", ")}`,
            });
        }

        const addressText = deliveryAddress?.text?.trim();
        const latitude = Number(deliveryAddress?.latitude);
        const longitude = Number(deliveryAddress?.longitude);

        const hasValidCoords =
            Number.isFinite(latitude) &&
            Number.isFinite(longitude) &&
            latitude >= -90 &&
            latitude <= 90 &&
            longitude >= -180 &&
            longitude <= 180;

        if (!addressText || !hasValidCoords) {
            return res.status(400).json({
                success: false,
                message:
                    "Provide a valid delivery address text, latitude (-90 to 90), and longitude (-180 to 180).",
            });
        }

        // Validate cart entries and merge duplicate item IDs
        const itemQuantityMap = new Map();
        for (const entry of cartItems) {
            const rawItemId = entry?.itemId || entry?.item || entry?.id;
            const quantity = Number(entry?.quantity);

            if (!mongoose.isValidObjectId(rawItemId)) {
                return res.status(400).json({
                    success: false,
                    message: `Invalid food item ID: ${rawItemId}`,
                });
            }

            if (!Number.isInteger(quantity) || quantity < 1) {
                return res.status(400).json({
                    success: false,
                    message: "Each item must have a whole-number quantity of at least 1.",
                });
            }

            const key = rawItemId.toString();
            itemQuantityMap.set(key, (itemQuantityMap.get(key) || 0) + quantity);
        }

        const uniqueItemIds = [...itemQuantityMap.keys()];

        // Fetch all FoodItems in a single query — never trust client prices or restaurant IDs
        const foodItems = await FoodItem.find({ _id: { $in: uniqueItemIds } });
        if (foodItems.length !== uniqueItemIds.length) {
            const foundSet = new Set(foodItems.map((f) => f._id.toString()));
            const missingIds = uniqueItemIds.filter((id) => !foundSet.has(id));
            return res.status(404).json({
                success: false,
                message: `Some food items were not found: ${missingIds.join(", ")}`,
            });
        }

        // Group verified DB items by their authoritative restaurant reference
        const itemsByRestaurant = new Map();
        for (const food of foodItems) {
            const restId = food.restaurant?.toString();
            if (!restId) {
                return res.status(400).json({
                    success: false,
                    message: `Food item "${food.foodName}" is not linked to a valid restaurant.`,
                });
            }
            if (!itemsByRestaurant.has(restId)) {
                itemsByRestaurant.set(restId, []);
            }
            itemsByRestaurant.get(restId).push(food);
        }

        // Fetch all involved restaurants in a single query
        const restaurantIds = [...itemsByRestaurant.keys()];
        const restaurants = await Restaurant.find({ _id: { $in: restaurantIds } });
        if (restaurants.length !== restaurantIds.length) {
            return res.status(404).json({
                success: false,
                message: "One or more restaurants for these items no longer exist.",
            });
        }

        const restaurantMap = new Map(
            restaurants.map((r) => [r._id.toString(), r])
        );

        let itemsGrandTotal = 0;
        const restaurantOrders = [];

        for (const [restId, foods] of itemsByRestaurant.entries()) {
            const restaurant = restaurantMap.get(restId);
            if (!restaurant.owner) {
                return res.status(400).json({
                    success: false,
                    message: `Restaurant "${restaurant.restaurantName}" has no assigned owner.`,
                });
            }

            let subTotal = 0;
            const snapshotItems = foods.map((food) => {
                const quantity = itemQuantityMap.get(food._id.toString());
                const unitPrice = food.foodPrice;
                subTotal += unitPrice * quantity;

                return {
                    item: food._id,
                    name: food.foodName,
                    image: food.foodImage || "",
                    price: unitPrice,
                    quantity,
                };
            });

            itemsGrandTotal += subTotal;

            restaurantOrders.push({
                restaurant: restaurant._id,
                owner: restaurant.owner,
                items: snapshotItems,
                subTotal,
                status: "placed",
                statusHistory: [{ status: "placed", updatedBy: req.userId }],
            });
        }

        const deliveryFee = 0;
        const totalAmount = itemsGrandTotal + deliveryFee;

        const newOrder = await Order.create({
            user: req.userId,
            paymentMethod,
            paymentStatus: "pending",
            deliveryAddress: {
                text: addressText,
                location: {
                    type: "Point",
                    coordinates: [longitude, latitude],
                },
            },
            deliveryFee,
            totalAmount,
            restaurantOrders,
        });

        await newOrder.populate([
            {
                path: "restaurantOrders.restaurant",
                select: "restaurantName restaurantImage address",
            },
            {
                path: "restaurantOrders.items.item",
                select: "foodName foodImage foodPrice",
            },
        ]);

        return res.status(201).json({
            success: true,
            message: "Order placed successfully.",
            order: newOrder,
        });
    } catch (error) {
        console.error("Error while placing order:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to place order.",
        });
    }
};

// GET /api/order/my-orders (Active orders for customer)
const getUserOrder = async (req, res) => {
    try {
        const { page, limit, skip } = parsePagination(req.query);
        const filter = {
            user: req.userId,
            "restaurantOrders.status": { $in: ACTIVE_STATUSES },
        };

        const [orders, total] = await Promise.all([
            Order.find(filter)
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .populate(
                    "restaurantOrders.restaurant",
                    "restaurantName restaurantImage address"
                )
                .populate("restaurantOrders.owner", "fullName mobileNumber email")
                .populate(
                    "restaurantOrders.items.item",
                    "foodName foodImage foodPrice"
                ),
            Order.countDocuments(filter),
        ]);

        return res.status(200).json({
            success: true,
            pagination: {
                page,
                limit,
                total,
                totalPages: Math.ceil(total / limit),
            },
            orders,
        });
    } catch (error) {
        console.error("Error while getting user orders:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to fetch user orders.",
        });
    }
};

// GET /api/order/my-orders/history (Completed & cancelled orders for customer)
const getUserOrderHistory = async (req, res) => {
    try {
        const { page, limit, skip } = parsePagination(req.query);
        const filter = {
            user: req.userId,
            "restaurantOrders.status": { $in: HISTORY_STATUSES },
        };

        const [orders, total] = await Promise.all([
            Order.find(filter)
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .populate(
                    "restaurantOrders.restaurant",
                    "restaurantName restaurantImage address"
                )
                .populate(
                    "restaurantOrders.items.item",
                    "foodName foodImage foodPrice"
                ),
            Order.countDocuments(filter),
        ]);

        return res.status(200).json({
            success: true,
            pagination: {
                page,
                limit,
                total,
                totalPages: Math.ceil(total / limit),
            },
            orders,
        });
    } catch (error) {
        console.error("Error while getting user order history:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to fetch user order history.",
        });
    }
};

// GET /api/order/owner-orders (Active sub-orders belonging strictly to this owner)
const getOwnerOrder = async (req, res) => {
    try {
        const { page, limit, skip } = parsePagination(req.query);
        const filter = {
            restaurantOrders: {
                $elemMatch: {
                    owner: req.userId,
                    status: { $in: ACTIVE_STATUSES },
                },
            },
        };

        const [orders, total] = await Promise.all([
            Order.find(filter)
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .populate("user", "fullName mobileNumber email")
                .populate(
                    "restaurantOrders.restaurant",
                    "restaurantName restaurantImage address"
                )
                .populate(
                    "restaurantOrders.items.item",
                    "foodName foodImage foodPrice"
                ),
            Order.countDocuments(filter),
        ]);

        const scopedOrders = filterOrdersForOwner(
            orders,
            req.userId,
            ACTIVE_STATUSES
        );

        return res.status(200).json({
            success: true,
            pagination: {
                page,
                limit,
                total,
                totalPages: Math.ceil(total / limit),
            },
            orders: scopedOrders,
        });
    } catch (error) {
        console.error("Error while getting owner orders:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to fetch restaurant orders.",
        });
    }
};

// GET /api/order/owner-orders/history (Past sub-orders belonging strictly to this owner)
const getOwnerOrderHistory = async (req, res) => {
    try {
        const { page, limit, skip } = parsePagination(req.query);
        const filter = {
            restaurantOrders: {
                $elemMatch: {
                    owner: req.userId,
                    status: { $in: HISTORY_STATUSES },
                },
            },
        };

        const [orders, total] = await Promise.all([
            Order.find(filter)
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .populate("user", "fullName mobileNumber email")
                .populate(
                    "restaurantOrders.restaurant",
                    "restaurantName restaurantImage address"
                )
                .populate(
                    "restaurantOrders.items.item",
                    "foodName foodImage foodPrice"
                ),
            Order.countDocuments(filter),
        ]);

        const scopedOrders = filterOrdersForOwner(
            orders,
            req.userId,
            HISTORY_STATUSES
        );

        return res.status(200).json({
            success: true,
            pagination: {
                page,
                limit,
                total,
                totalPages: Math.ceil(total / limit),
            },
            orders: scopedOrders,
        });
    } catch (error) {
        console.error("Error while getting owner order history:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to fetch restaurant order history.",
        });
    }
};

// PATCH /api/order/:orderId/restaurant/:restaurantId/status
const updateOrderStatus = async (req, res) => {
    try {
        const { orderId, restaurantId } = req.params;
        const { status } = req.body;

        if (
            !mongoose.isValidObjectId(orderId) ||
            !mongoose.isValidObjectId(restaurantId)
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid orderId or restaurantId.",
            });
        }

        if (!ORDER_STATUSES.includes(status)) {
            return res.status(400).json({
                success: false,
                message: `Invalid status. Allowed: ${ORDER_STATUSES.join(", ")}`,
            });
        }

        const order = await Order.findById(orderId);
        if (!order) {
            return res.status(404).json({
                success: false,
                message: "Order not found.",
            });
        }

        const restaurantOrder = order.restaurantOrders.find((ro) =>
            ro.restaurant.equals(restaurantId)
        );
        if (!restaurantOrder) {
            return res.status(404).json({
                success: false,
                message: "Restaurant sub-order not found.",
            });
        }

        if (!restaurantOrder.owner.equals(req.userId)) {
            return res.status(403).json({
                success: false,
                message: "Forbidden: you do not own this restaurant order.",
            });
        }

        const allowedNext = ALLOWED_STATUS_TRANSITIONS[restaurantOrder.status] || [];
        if (!allowedNext.includes(status)) {
            return res.status(409).json({
                success: false,
                message: `Cannot transition order from "${restaurantOrder.status}" to "${status}". Allowed next: ${allowedNext.join(", ") || "none"}.`,
            });
        }

        restaurantOrder.status = status;
        restaurantOrder.statusHistory.push({
            status,
            updatedBy: req.userId,
        });

        if (status === "delivered") {
            restaurantOrder.deliveredAt = new Date();

            const allNonCancelledDelivered = order.restaurantOrders.every(
                (ro) => ro.status === "delivered" || ro.status === "cancelled"
            );
            if (order.paymentMethod === "COD" && allNonCancelledDelivered) {
                order.paymentStatus = "paid";
            }
        }

        await order.save();

        await order.populate([
            {
                path: "restaurantOrders.restaurant",
                select: "restaurantName restaurantImage",
            },
            {
                path: "restaurantOrders.items.item",
                select: "foodName foodImage foodPrice",
            },
        ]);

        const updatedSubOrder = order.restaurantOrders.find((ro) =>
            ro.restaurant.equals(restaurantId)
        );

        return res.status(200).json({
            success: true,
            message: `Order status updated to "${status}".`,
            restaurantOrder: updatedSubOrder,
        });
    } catch (error) {
        console.error("Order status update error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to update order status.",
        });
    }
};

// PATCH /api/order/:orderId/restaurant/:restaurantId/cancel
const cancelOrder = async (req, res) => {
    try {
        const { orderId, restaurantId } = req.params;

        if (
            !mongoose.isValidObjectId(orderId) ||
            !mongoose.isValidObjectId(restaurantId)
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid orderId or restaurantId.",
            });
        }

        const order = await Order.findById(orderId);
        if (!order) {
            return res.status(404).json({
                success: false,
                message: "Order not found.",
            });
        }

        const restaurantOrder = order.restaurantOrders.find((ro) =>
            ro.restaurant.equals(restaurantId)
        );
        if (!restaurantOrder) {
            return res.status(404).json({
                success: false,
                message: "Restaurant sub-order not found.",
            });
        }

        const isCustomer = order.user.equals(req.userId);
        const isOwner = restaurantOrder.owner.equals(req.userId);

        if (!isCustomer && !isOwner) {
            return res.status(403).json({
                success: false,
                message: "Forbidden: you cannot cancel this order.",
            });
        }

        if (restaurantOrder.status === "cancelled") {
            return res.status(409).json({
                success: false,
                message: "Order is already cancelled.",
            });
        }

        if (restaurantOrder.status === "delivered") {
            return res.status(409).json({
                success: false,
                message: "Delivered orders cannot be cancelled.",
            });
        }

        // Customers can cancel before cooking starts; owners can cancel before dispatch
        const cancellableByCustomer = ["placed", "confirmed"];
        const cancellableByOwner = ["placed", "confirmed", "preparing", "ready"];

        const canCancel = isOwner
            ? cancellableByOwner.includes(restaurantOrder.status)
            : cancellableByCustomer.includes(restaurantOrder.status);

        if (!canCancel) {
            return res.status(409).json({
                success: false,
                message: `Order cannot be cancelled once it is "${restaurantOrder.status}".`,
            });
        }

        restaurantOrder.status = "cancelled";
        restaurantOrder.statusHistory.push({
            status: "cancelled",
            updatedBy: req.userId,
        });

        const allCancelled = order.restaurantOrders.every(
            (ro) => ro.status === "cancelled"
        );
        if (allCancelled && order.paymentStatus === "paid") {
            order.paymentStatus = "refunded";
        }

        await order.save();

        return res.status(200).json({
            success: true,
            message: "Order cancelled successfully.",
            restaurantOrder,
        });
    } catch (error) {
        console.error("Cancel order error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to cancel order.",
        });
    }
};

// GET /api/order/:orderId
const getOrderById = async (req, res) => {
    try {
        const { orderId } = req.params;

        if (!mongoose.isValidObjectId(orderId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid orderId.",
            });
        }

        const order = await Order.findById(orderId)
            .populate("user", "fullName mobileNumber email")
            .populate(
                "restaurantOrders.restaurant",
                "restaurantName restaurantImage address"
            )
            .populate("restaurantOrders.owner", "fullName mobileNumber email")
            .populate(
                "restaurantOrders.items.item",
                "foodName foodImage foodPrice"
            );

        if (!order) {
            return res.status(404).json({
                success: false,
                message: "Order not found.",
            });
        }

        const isCustomer = order.user?._id?.equals(req.userId);
        const isOwner = order.restaurantOrders.some((ro) =>
            ro.owner?._id?.equals(req.userId)
        );
        const isDeliveryPartner = order.restaurantOrders.some((ro) =>
            ro.deliveryPartner?.equals(req.userId)
        );

        if (!isCustomer && !isOwner && !isDeliveryPartner) {
            return res.status(403).json({
                success: false,
                message: "Forbidden: you do not have access to this order.",
            });
        }

        const orderObj = order.toObject();

        // Scope multi-restaurant orders so owners/riders only see their own sub-orders
        if (!isCustomer) {
            orderObj.restaurantOrders = orderObj.restaurantOrders.filter(
                (ro) =>
                    ro.owner?._id?.toString() === req.userId.toString() ||
                    ro.deliveryPartner?.toString() === req.userId.toString()
            );
        }

        return res.status(200).json({
            success: true,
            order: orderObj,
        });
    } catch (error) {
        console.error("Error while getting order by ID:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to fetch order details.",
        });
    }
};

export {
    placeOrder,
    getUserOrder,
    getUserOrderHistory,
    getOwnerOrder,
    getOwnerOrderHistory,
    updateOrderStatus,
    cancelOrder,
    getOrderById
};