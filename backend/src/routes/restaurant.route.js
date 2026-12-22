import express from 'express' ; 
import isAuth from '../middleware/auth.middleware.js';
import { createEditRestaurant } from '../controllers/restaurant.controller.js';
import { upload } from '../middleware/multer.middleware.js';


const restaurantRouter = express.Router() ; 

restaurantRouter.get("/create-edit" , isAuth, upload.single('image') , createEditRestaurant)

export default restaurantRouter ;