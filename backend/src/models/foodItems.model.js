import mongoose from "mongoose";

const foodItemSchema = new mongoose.Schema({
    foodName: {
        type: String,
        required: true,
        trim: true,
        minlength: [2, "Food name must contain at least 2 characters."],
        maxlength: [100, "Food name cannot exceed 100 characters."],
    },
    description: {
        type: String,
        trim: true,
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
        min: [0, "Food price cannot be negative."],
        max: [1000000, "Food price exceeds the allowed limit."],
        required: true,
    },
    foodType: {
        type: String,
        enum: ["Veg", "Non Veg"],
        required: true,
    },
    rating: {
        average: {
            type: Number,
            default: 0,
            min: 0,
            max: 5,
        },
        count: {
            type: Number,
            default: 0,
            min: 0
        }
    },
    isAvailable: {
        type: Boolean,
        default: true,
    },
}, { timestamps: true });

foodItemSchema.index({ restaurant: 1, isAvailable: 1 });

foodItemSchema.index({ restaurant: 1, category: 1, isAvailable: 1 });

export const FoodItem = mongoose.model("FoodItem", foodItemSchema);