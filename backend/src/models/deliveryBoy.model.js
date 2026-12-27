
import mongoose from "mongoose";

// GeoJSON Point schema
// Location remains undefined until the first valid GPS update.
const geoPointSchema = new mongoose.Schema(
    {
        type: {
            type: String,
            enum: ["Point"],
            required: true,
            default: "Point",
        },
        coordinates: {
            type: [Number],
            required: true,
            validate: {
                validator: (coords) =>
                    Array.isArray(coords) &&
                    coords.length === 2 &&
                    coords.every(Number.isFinite) &&
                    coords[0] >= -180 &&
                    coords[0] <= 180 &&
                    coords[1] >= -90 &&
                    coords[1] <= 90,
                message:
                    "Coordinates must be [longitude, latitude] within valid bounds.",
            },
        },
    },
    { _id: false }
);

const deliveryBoySchema = new mongoose.Schema(
    {
        // Links delivery partner to the existing User account.
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            unique: true,
        },

        // Vehicle information
        vehicleType: {
            type: String,
            enum: ["bike", "scooter", "bicycle", "ev"],
            required: true,
            lowercase: true,
            trim: true,
        },

        vehicleNumber: {
            type: String,
            trim: true,
            uppercase: true,
            required: function () {
                return this.vehicleType !== "bicycle";
            },
        },

        licenseNumber: {
            type: String,
            trim: true,
            uppercase: true,
        },

        // Admin verification
        isVerified: {
            type: Boolean,
            default: false,
        },

        // Rider availability
        availabilityStatus: {
            type: String,
            enum: ["offline", "available", "busy"],
            default: "offline",
        },

        // Latest GPS location
        currentLocation: {
            type: geoPointSchema,
            default: undefined,
        },

        lastLocationUpdatedAt: {
            type: Date,
            default: null,
        },

        // Currently assigned parent Order.
        // Null means the rider has no active order.
        activeOrder: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Order",
            default: null,
        },

        // Delivery statistics
        totalDeliveries: {
            type: Number,
            default: 0,
            min: 0,
            validate: {
                validator: Number.isSafeInteger,
                message: "Total deliveries must be an integer.",
            },
        },

        // All monetary values are stored in paise.
        totalEarningsInPaise: {
            type: Number,
            default: 0,
            min: 0,
            validate: {
                validator: Number.isSafeInteger,
                message: "Total earnings must be a valid integer in paise.",
            },
        },

        // 0 means the rider has not received any ratings yet.
        rating: {
            type: Number,
            default: 0,
            min: 0,
            max: 5,
        },

        ratingCount: {
            type: Number,
            default: 0,
            min: 0,
            validate: {
                validator: Number.isSafeInteger,
                message: "Rating count must be an integer.",
            },
        },
    },
    { timestamps: true }
);

// Indexes

// Prevent duplicate vehicle registrations.
deliveryBoySchema.index(
    { vehicleNumber: 1 },
    {
        unique: true,
        partialFilterExpression: {
            vehicleNumber: { $type: "string" },
        },
    }
);

// Prevent duplicate driving license registrations.
deliveryBoySchema.index(
    { licenseNumber: 1 },
    {
        unique: true,
        partialFilterExpression: {
            licenseNumber: { $type: "string" },
        },
    }
);

// Geospatial queries for finding nearby riders.
deliveryBoySchema.index({ currentLocation: "2dsphere" });

// Dispatch queries for verified and available riders.
deliveryBoySchema.index({
    availabilityStatus: 1,
    isVerified: 1,
    activeOrder: 1,
    lastLocationUpdatedAt: 1,
});

export const DeliveryBoy = mongoose.model(
    "DeliveryBoy",
    deliveryBoySchema
);
