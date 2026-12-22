import mongoose from 'mongoose' ; 

const restaurantSchema = new mongoose.Schema( {
    restaurantName: {
        type: String , 
        required: true , 
        trim: true ,
    } , 
    owner: {
        type: mongoose.Schema.Types.ObjectId, 
        ref: 'User',
        required: true ,
    }, 
    restaurantImage: {
        type: String, 
        required: true ,
        maxImages: 10 ,   
    }, 
    state: {
        type: String , 
        required: true ,
        trim: true ,
    }, 
    city: {
        type: String , 
        required: true ,
        trim: true ,
    },
    address: {
        type: String , 
        required: true , 
        unique: true , 
        trim: true ,
    }, 
    items: [{
        type: mongoose.Schema.Types.ObjectId , 
        ref: "FoodItem"
    }]


} , { timestamps : true }) ; 

export const Restaurant = mongoose.model('Restaurant', restaurantSchema) ; 

