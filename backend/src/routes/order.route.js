import express from 'express' ;
import isAuth from '../middleware/auth.middleware.js'
import { getOwnerOrder, getUserOrder, placeOrder } from '../controllers/order.controller.js';

const orderRouter = express.Router() ; 
orderRouter.post('/place-order',isAuth , placeOrder)
orderRouter.get('/user-order',isAuth , getUserOrder)
orderRouter.get('/owner-order',isAuth , getOwnerOrder)
orderRouter.post('/update-status/:orderId/:restaurantId')

export default orderRouter