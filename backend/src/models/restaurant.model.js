import mongoose from "mongoose";

const restaurantSchema = new mongoose.Schema(
    {
        restaurantName: {
            type: String,
            required: true,
            trim: true,
        },
        owner: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true, // change to `unique: true` if 1 owner can only own 1 restaurant
        },
        restaurantImage: {
            type: String,
            required: true,
        },
        restaurantImagePublicId: {
            type: String,
        },
        state: {
            type: String,
            required: true,
            trim: true,
        },
        city: {
            type: String,
            required: true,
            trim: true,
            index: true,
        },
        address: {
            type: String,
            required: true,
            trim: true,
        },
        items: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: "FoodItem",
            },
        ],
        isOpen: {
            type: Boolean,
            default: true,
        },
    },
    { timestamps: true }
);

export const Restaurant = mongoose.model("Restaurant", restaurantSchema);