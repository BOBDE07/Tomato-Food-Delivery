import { Router } from "express";

import {
    addFoodItem,
    updateFoodItem,
    deleteFoodItem,
    getFoodItems,
} from "../controllers/foodItems.controller.js";

import { isAuth, authorizeRoles } from "../middleware/auth.middleware.js";
import { upload } from "../middleware/multer.middleware.js";

const foodItemRouter = Router();

// Add food item
foodItemRouter.post(
    "/:restaurantId/food-items",
    isAuth,
    authorizeRoles("owner"),
    upload.single("foodImage"),
    addFoodItem
);

// Get food items
foodItemRouter.get(
    "/:restaurantId/food-items",
    getFoodItems
);

// Update food item
foodItemRouter.patch(
    "/:restaurantId/food-items/:foodItemId",
    isAuth,
    authorizeRoles("owner"),
    upload.single("foodImage"),
    updateFoodItem
);

// Delete food item
foodItemRouter.delete(
    "/:restaurantId/food-items/:foodItemId",
    isAuth,
    authorizeRoles("owner"),
    deleteFoodItem
);

export default foodItemRouter ;