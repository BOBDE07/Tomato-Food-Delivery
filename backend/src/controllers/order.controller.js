import { overwriteMiddlewareResult } from "mongoose";
import { Order } from "../models/order.model.js";
import { Restaurant } from "../models/restaurant.model.js";

const placeOrder = async (req, res) => {
    try {
        const { cartItems, paymentMethods, deliveryAddress, totalAmount } = req.body

        if (!cartItems.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'cart is empty.'
            })
        }

        if (!deliveryAddress.text || !deliveryAddress.latitude || !deliveryAddress.longitude) {
            return res.status(400).json({
                success: false,
                message: 'Send complete Delivery address.'
            })
        }

        const groupItemByShop = {}

        cartItems.forEach(item => {
            const shopId = item.restaurant
            if (!groupItemByShop[shopId]) {
                groupItemByShop[shopId] = []
            }
            groupItemByShop[shopId].push(item)
        })

        const shopOrders = await Promise.all(Object.keys(groupItemByShop).map(async (shopId) => {
            const shop = await Restaurant.findById(shopId).populate("owner");

            if (!shop) {
                return res.status(400).json({
                    success: false,
                    message: 'Restaurant not found.'
                });
            }

            const items = groupItemByShop[shopId];
            const subTotal = items.reduce((sum, i) => sum + Number(i.price) * Number(i.quantity), 0);

            return {
                shop: shop._id,
                owner: shop.owner._id,
                subTotal,
                shopOrderItems: items.map((i) => ({
                    item: i.id,
                    price: i.price,
                    quantity: i.quantity,
                    name: i.name
                }))
            }
        }))

        const newOrder = await Order.create({
            user: req.userId,
            paymentMethod,
            deliveryAddress,
            restaurantOrder
        })

        await newOrder.populate("shopOrders.shopOrderItems.item","name image price")
        await newOrder.populate("shopOrders.shop","name")


        return res.status(201).json({
            success: true,
            message: "Order placed successfully.",
            newOrder
        })

    } catch (error) {
        console.log('Error while placing order: ', error);
        return res.status(500).json({
            success: false,
            message: message.error
        })

    }

}

const getUserOrder = async( req , res ) =>{
    try {
        const orders = await Order.find( { user : req.userId })
                        .sort({createdAt:-1} )
                        .populate("shopOrders.shop" , "name" )
                        .populate("shopOrders.owner", "name , mobileNumber, email")
                        .populate("shopOrders.shopOrderItems.item", "name , image, price")

        return res.status(200).json({
            success: true ,
            orders
        })
    } catch (error) {
        console.log('Error while getting order: ', error);
        return res.status(500).json({
            success: false  ,
            message: message.error
        })
    }
}

const getOwnerOrder = async ( req , res ) =>{
    try {
        const orders = await Order.find( { "restaurantOrder.owner" : req.userId })
                        .sort({createdAt:-1} )
                        .populate("shopOrders.shop" , "name" )
                        .populate("user")
                        .populate("shopOrders.shopOrderItems.item", "name , image, price")

    } catch (error) {
        
    }
}

const updateOrderStatus = async (req , res ) =>{
    try {
        const {orderId , restaurantId } = req.params ; 

        const { status } = req.body ; 

        const order = await Order.findById( {orderId } )

        const shopOrder = order.restaurantOrders.find(o => o.restaurant === restaurantId)
        if(!shopOrder) {
            return res.status(400).json({
                success: false , 
                message: 'Restaurant Order not found.'
            })
        } 

        shopOrder.status = status 
        await shopOrder.save() ;
        await shopOrder.populate("restaurantOrderItems.item", "name image price") ;

        return res.status(200).json({
            success: true , 
            message: "Restaurant order recieve or found.",
            shopOrder
        })

    } catch (error) {
        console.log('Order status error: ', error)
        return res.status(500).json({
            success: false , 
            message: `order status error: ${message.error}`,
            shopOrder
        })
    }
}


// order history for owner and user

export {
    placeOrder,
    getUserOrder,
    getOwnerOrder,
    updateOrderStatus
}

