import express from "express";
import {
    createRestaurant,
    editRestaurant,
    deleteRestaurant,
    getRestaurant,
    getAllRestaurantByCity
} from "../controllers/restaurant.controller.js";

import { isAuth, authorizeRoles } from "../middleware/auth.middleware.js";
import { upload } from "../middleware/multer.middleware.js";

const restaurantRouter = express.Router();

restaurantRouter.post(
    "/create",
    isAuth,
    authorizeRoles("owner"),
    upload.single("restaurantImage"),
    createRestaurant
);

restaurantRouter.put(
    "/edit/:_id",
    isAuth,
    authorizeRoles("owner"),
    upload.single("restaurantImage"),
    editRestaurant
);


// Get restaurant by ID (Public)
restaurantRouter.get(
    "/:_id",
    getRestaurant
);

// Get all restaurants by city (Public)
restaurantRouter.get(
    "/city/:city",
    getAllRestaurantByCity
);

// Delete restaurant
restaurantRouter.delete(
    "/delete/:_id",
    isAuth,
    authorizeRoles("owner"),
    deleteRestaurant
);


export default restaurantRouter;