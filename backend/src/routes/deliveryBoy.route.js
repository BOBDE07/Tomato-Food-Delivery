
import express from "express";

import {
    createDeliveryBoyProfile,
    getDeliveryBoyProfile,
    updateDeliveryBoyProfile,
    updateAvailability,
    updateLocation,
    getDeliveryBoyOrders,
    acceptDeliveryOffer
} from "../controllers/deliveryBoy.controller.js";

import {
    isAuth,
    authorizeRoles,
} from "../middleware/auth.middleware.js";

const deliveryBoyRouter = express.Router();

// All routes require authentication and delivery boy role
deliveryBoyRouter.use(isAuth, authorizeRoles("deliveryBoy"));

// Delivery boy profile
deliveryBoyRouter.post("/profile", createDeliveryBoyProfile);
deliveryBoyRouter.get("/profile", getDeliveryBoyProfile);
deliveryBoyRouter.patch("/profile", updateDeliveryBoyProfile);

// Availability and location
deliveryBoyRouter.patch("/availability", updateAvailability);
deliveryBoyRouter.patch("/location", updateLocation);

// Delivery boy orders
deliveryBoyRouter.get("/orders", getDeliveryBoyOrders);

deliveryBoyRouter.post(
    "/offers/:offerId/accept",
    acceptDeliveryOffer
);

export default deliveryBoyRouter;
