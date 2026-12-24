import express from "express";
import { isAuth,  authorizeRoles } from "../middleware/auth.middleware.js";
import {
    addItem,
    editFoodItem,
    deleteFoodItem,
} from "../controllers/items.controller.js";
import { upload } from "../middleware/multer.middleware.js";

const foodItemRouter = express.Router();

foodItemRouter.post(
    "/add-item",
    isAuth,
    authorizeRoles("owner"),
    upload.single("image"),
    addItem
);

foodItemRouter.patch(
    "/edit-item/:itemId",
    isAuth,
    authorizeRoles("owner"),
    upload.single("image"),
    editFoodItem
);

foodItemRouter.delete(
    "/delete-item/:itemId",
    isAuth,
    authorizeRoles("owner"),
    deleteFoodItem
);

export default foodItemRouter;