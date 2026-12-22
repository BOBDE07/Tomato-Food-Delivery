import mongoose from "mongoose";

const foodItemSchema = new mongoose.Schema(
    {
        foodName: {
            type: String,
            required: true,
            trim: true,
        },
        description: {
            type: String,
            trim: true,
            default: "",
        },
        foodImage: {
            type: String,
            required: true,
        },
        foodImagePublicId: {
            type: String,
        },
        restaurant: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Restaurant",
            required: true,
            index: true,
        },
        category: {
            type: String,
            enum: [
                "Pizza",
                "Burgers",
                "North Indian",
                "South Indian",
                "Sandwiches",
                "Chinese",
                "Fast Food",
                "Breads",
                "Main Course",
                "Starters",
            ],
            required: true,
        },
        foodPrice: {
            type: Number,
            min: 0,
            required: true,
        },
        foodType: {
            type: String,
            enum: ["Veg", "Non Veg"],
            required: true,
        },
        rating:{
            average: {
                type: Number , 
                default : 0 , 
            }, 
            count: {
                type: Number , 
                default: 0 ,
            }
        },
        isAvailable: {
            type: Boolean,
            default: true,
        },
    },
    { timestamps: true }
);

export const FoodItem = mongoose.model("FoodItem", foodItemSchema);