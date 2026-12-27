import mongoose from "mongoose";

const restaurantSchema = new mongoose.Schema(
    {
        restaurantName: {
            type: String,
            required: true,
            trim: true,
            minlength: 3,
            maxlength: 100,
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
            maxlength: 300,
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
        isDeleted: {
            type: Boolean,
            default: false,
        },
        location: {
            type: {
                type: String,
                enum: ["Point"],
                default: "Point"
            },
            coordinates: {
                type: [Number],
                validate: {
                    validator: function (coordinates) {
                        if (!coordinates) return true;

                        return (
                            coordinates.length === 2 &&
                            coordinates[0] >= -180 &&
                            coordinates[0] <= 180 &&
                            coordinates[1] >= -90 &&
                            coordinates[1] <= 90
                        );
                    },
                    message: "Invalid restaurant coordinates."
                }
            }
        }
    },
    { timestamps: true }
);

restaurantSchema.index({ location: "2dsphere" });

export const Restaurant = mongoose.model("Restaurant", restaurantSchema);