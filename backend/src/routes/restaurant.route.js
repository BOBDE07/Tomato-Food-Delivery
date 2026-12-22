import express from 'express' ; 
import isAuth from '../middleware/auth.middleware';
import { createEditRestaurant } from '../controllers/restaurant.controller';
import { upload } from '../middleware/multer.middleware';


const restaurantRouter = express.Router() ; 

restaurantRouter.get("/create-edit" , isAuth, upload.single('image') , createEditRestaurant)

export default restaurantRouter ;