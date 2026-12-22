import mongoose from 'mongoose' ; 

const restaurantOrderItemSchema = new mongoose.Schema({
    item: {
        type: mongoose.Schema.Types.ObjectId,
        ref:"FoodItem",
        required: true 
    } , 
    name: String ,
    price:Number , 
    qauntity: Number 
} , { timestamps: true})

const restaurantOrderShema = new mongoose.Schema({ 
    restaurant : {
        type: mongoose.Schema.Types.ObjectId , 
        ref:"Restaurant" 
    }, 
    owner: {
        type: mongoose.Schema.Types.ObjectId , 
        ref:"User" 
    }, 
    subTotal: Number, 
    restaurantOrderItem: [restaurantOrderItemSchema]

} ,{ timestamps: true })

const orderSchema = new mongoose.Schema({
    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref:"User",
        required: true  
    },
    paymentMethod:{
        type:String , 
        enum: ['Cash on Delivery(COD)' , 'Online'] ,
        required: true ,
    }, 
    deliveryAddress: {
        text: String,
        latitude: Number , 
        longitude: NUmber 
    },
    totalAmount: {
        type: Number ,
        default: 0 ,
    },
    restaurantOrder:[restaurantOrderShema]
} , { timestamps: true }) ; 

export const Order = mongoose.model('Order' , orderSchema)
