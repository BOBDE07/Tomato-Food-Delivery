import express from "express";
import { isAuth,  authorizeRoles } from "../middleware/auth.middleware.js";
import {
    placeOrder,
    getUserOrder,
    getUserOrderHistory,
    getOwnerOrder,
    getOwnerOrderHistory,
    getOrderById,
    updateOrderStatus,
    cancelOrder,
} from "../controllers/order.controller.js";

const orderRouter = express.Router();

// Runs on EVERY route below — both customers and owners must be logged in
orderRouter.use(isAuth);

// Customer routes
orderRouter.post("/", authorizeRoles("user"), placeOrder);
orderRouter.get("/my-orders", authorizeRoles("user"), getUserOrder);
orderRouter.get("/my-orders/history", authorizeRoles("user"), getUserOrderHistory);

// Restaurant owner routes
orderRouter.get("/owner-orders", authorizeRoles("owner"), getOwnerOrder);
orderRouter.get("/owner-orders/history", authorizeRoles("owner"), getOwnerOrderHistory);

// Parameterized routes (keep below static routes)
orderRouter.get("/:orderId", getOrderById);
orderRouter.patch( "/:orderId/restaurant/:restaurantId/status", authorizeRoles("owner"), updateOrderStatus );
orderRouter.patch( "/:orderId/restaurant/:restaurantId/cancel", authorizeRoles("user", "owner"), cancelOrder );

export default orderRouter;