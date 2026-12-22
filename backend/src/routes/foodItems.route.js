import express from 'express' ; 
import isAuth from '../middleware/auth.middleware.js';
import { addItem, editFoodItem } from '../controllers/items.controller.js';
import { upload } from '../middleware/multer.middleware.js';

const foodItemRouter = express.Router() ; 

foodItemRouter.post('/add-item' , isAuth , upload.single('image') , addItem)
foodItemRouter.post('/edit-item/:itemId' , isAuth , upload.single('image') , editFoodItem)



export default foodItemRouter

