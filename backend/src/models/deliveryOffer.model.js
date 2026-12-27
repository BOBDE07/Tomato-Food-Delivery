
import mongoose from "mongoose";

const deliveryOfferSchema = new mongoose.Schema(
    {
        // Parent order for which this offer was created
        order: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Order",
            required: true,
            index: true,
        },

        // Delivery partner receiving this offer
        deliveryBoy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "DeliveryBoy",
            required: true,
            index: true,
        },

        // Offer lifecycle
        status: {
            type: String,
            enum: ["pending", "accepted", "rejected", "expired", "cancelled"],
            default: "pending",
            required: true,
        },

        // When the rider must accept this offer
        expiresAt: {
            type: Date,
            required: true,
        },

        // When the rider accepted or rejected it
        acceptedAt: {
            type: Date,
            default: null,
        },

        rejectedAt: {
            type: Date,
            default: null,
        },
    },
    {
        timestamps: true,
    }
);

// A rider should not receive duplicate offers for the same order.
deliveryOfferSchema.index(
    { order: 1, deliveryBoy: 1 },
    { unique: true }
);

// Useful for finding pending offers belonging to a rider.
deliveryOfferSchema.index({
    deliveryBoy: 1,
    status: 1,
    expiresAt: 1,
});

// Useful for finding active offers for an order.
deliveryOfferSchema.index({
    order: 1,
    status: 1,
});

export const DeliveryOffer = mongoose.model(
    "DeliveryOffer",
    deliveryOfferSchema
);
