
import express from "express";

import {
    createOrder,
    getOrderById,
    getMyOrders,
    getRestaurantOrders,
    getRestaurantOrderHistory,
    updateRestaurantOrderStatus,
    cancelOrder,
    getOrderStatus
} from "../controllers/order.controller.js";

import {
    isAuth,
    authorizeRoles
} from "../middleware/auth.middleware.js";

const orderRouter = express.Router();


// Create a new order
orderRouter.post("/", isAuth, createOrder);

// Get all orders of logged-in customer
orderRouter.get("/my-orders", isAuth, getMyOrders);

// Get restaurant order history
orderRouter.get(
    "/restaurant/:restaurantId/history",
    isAuth,
    authorizeRoles("owner"),
    getRestaurantOrderHistory
);

// Get all active orders for a restaurant
orderRouter.get(
    "/restaurant/:restaurantId",
    isAuth,
    authorizeRoles("owner"),
    getRestaurantOrders
);

// Update restaurant order status
orderRouter.patch(
    "/:orderId/restaurant-orders/:restaurantOrderId/status",
    isAuth,
    authorizeRoles("owner"),
    updateRestaurantOrderStatus
);

// Cancel an order
orderRouter.patch(
    "/:orderId/cancel",
    isAuth,
    cancelOrder
);

// Get order tracking status
orderRouter.get(
    "/:orderId/track",
    isAuth,
    getOrderStatus
);

// Get a particular order by ID
orderRouter.get("/:orderId", isAuth, getOrderById);

export default orderRouter;
