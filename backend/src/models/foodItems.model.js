import mongoose from 'mongoose' ; 

const foodItemSchema = new mongoose.Schema({
    foodName :{
        type: String, 
        required: true ,
    }, 
    foodImage: {
        type: String , 
        required: true ,
    }, 
    restaurant: {
        type: mongoose.Schema.Types.ObjectId , 
        ref: "Restaurant"
    }, 
    category: {
        type: String, 
        enum : [ "Pizza" , "Burgers" , "North Indian", "South Indian", "Sandwiches" , "Chinese", "Fast Food", "Breads" , "Main course" , "Starters"] ,
        required: true , 
    },
    foodPrice: {
        type: Number , 
        min: 35 , 
        required: true ,
    },
    foodType: {
        type: String , 
        enum : ['Non Veg' , 'Veg' ] ,
        required: true
    }
} , { timestamps : true }) ; 

export const FoodItem = mongoose.model('FoodItem' , foodItemSchema) ;
