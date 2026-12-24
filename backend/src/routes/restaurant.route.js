import express from "express";
import { isAuth,  authorizeRoles } from "../middleware/auth.middleware.js";
import {
    createEditRestaurant,
    deleteRestaurant,
    getRestaurantByCity,
} from "../controllers/restaurant.controller.js";
import { upload } from "../middleware/multer.middleware.js";

const restaurantRouter = express.Router();

restaurantRouter.post(
    "/create-edit",
    isAuth,
    authorizeRoles("owner"),
    upload.single("restaurantImage"),
    createEditRestaurant
);

restaurantRouter.delete(
    "/delete",
    isAuth,
    authorizeRoles("owner"),
    deleteRestaurant
);

restaurantRouter.get('/get-by-city/:city', isAuth , getRestaurantByCity)



export default restaurantRouter;