import mongoose from "mongoose";

export const ORDER_STATUSES = [
    "placed",
    "confirmed",
    "preparing",
    "ready",
    "out_for_delivery",
    "delivered",
    "cancelled",
];

export const RESTAURANT_ORDER_STATUSES = [
    "placed",
    "confirmed",
    "preparing",
    "ready",
    "cancelled",
];

export const DELIVERY_STATUSES = [
    "pending",
    "assigned",
    "reached_restaurant",
    "picked_up",
    "on_the_way",
    "reached_customer",
    "delivered",
    "cancelled",
];

export const PAYMENT_METHODS = ["COD", "ONLINE"];

export const PAYMENT_STATUSES = [
    "pending",
    "paid",
    "failed",
    "refunded",
];


const restaurantOrderItemSchema = new mongoose.Schema(
    {
        item: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "FoodItem",
            required: true,
        },
        name: {
            type: String,
            required: true,
            trim: true,
        },
        image: {
            type: String,
            default: "",
            trim: true,
        },
        priceInPaise: {
            type: Number,
            required: true,
            min: [0, "Item price cannot be negative"],
            validate: {
                validator: Number.isSafeInteger,
                message: "Price must be a safe integer in paise",
            },
        },
        quantity: {
            type: Number,
            required: true,
            min: [1, "Quantity must be at least 1"],
            validate: {
                validator: Number.isInteger,
                message: "Quantity must be a whole number",
            },
        },
    },
    { _id: false }
);


const statusHistorySchema = new mongoose.Schema(
    {
        status: {
            type: String,
            required: true,
        },
        updatedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
        updatedAt: {
            type: Date,
            default: Date.now,
        },
        note: {
            type: String,
            trim: true,
            default: "",
        },
    },
    { _id: false }
);


const restaurantOrderSchema = new mongoose.Schema(
    {
        restaurant: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Restaurant",
            required: true,
        },
        owner: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
        items: {
            type: [restaurantOrderItemSchema],
            required: true,
            validate: {
                validator: (items) =>
                    Array.isArray(items) && items.length > 0,
                message: "Restaurant order must contain at least one item",
            },
        },
        subTotalInPaise: {
            type: Number,
            required: true,
            min: [0, "Subtotal cannot be negative"],
            validate: Number.isSafeInteger,
        },
        status: {
            type: String,
            enum: RESTAURANT_ORDER_STATUSES,
            default: "placed",
        },
        statusHistory: {
            type: [statusHistorySchema],
            default: [{ status: "placed" }],
        },
    },
    { timestamps: true }
);


const deliveryAddressSchema = new mongoose.Schema(
    {
        text: {
            type: String,
            required: true,
            trim: true,
        },
        location: {
            type: {
                type: String,
                enum: ["Point"],
                default: "Point",
                required: true,
            },
            coordinates: {
                type: [Number],
                required: true,
                validate: {
                    validator: (coords) =>
                        Array.isArray(coords) &&
                        coords.length === 2 &&
                        Number.isFinite(coords[0]) &&
                        Number.isFinite(coords[1]) &&
                        coords[0] >= -180 &&
                        coords[0] <= 180 &&
                        coords[1] >= -90 &&
                        coords[1] <= 90,
                    message:
                        "Coordinates must be valid [longitude, latitude]",
                },
            },
        },
    },
    { _id: false }
);


const orderSchema = new mongoose.Schema(
    {
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },

        // Idempotency
        idempotencyKey: {
            type: String,
            required: true,
            trim: true,
        },
        requestHash: {
            type: String,
            required: true,
        },

        // Payment
        paymentMethod: {
            type: String,
            enum: PAYMENT_METHODS,
            required: true,
        },
        paymentStatus: {
            type: String,
            enum: PAYMENT_STATUSES,
            default: "pending",
        },
        paymentId: {
            type: String,
            default: null,
        },

        // Delivery address snapshot
        deliveryAddress: {
            type: deliveryAddressSchema,
            required: true,
        },

        // Monetary values in paise
        deliveryFeeInPaise: {
            type: Number,
            default: 0,
            min: [0, "Delivery fee cannot be negative"],
            validate: Number.isSafeInteger,
        },
        totalAmountInPaise: {
            type: Number,
            required: true,
            min: [0, "Total amount cannot be negative"],
            validate: Number.isSafeInteger,
        },

        // Restaurant orders
        restaurantOrders: {
            type: [restaurantOrderSchema],
            required: true,
            validate: {
                validator: (orders) =>
                    Array.isArray(orders) && orders.length > 0,
                message: "Order must contain at least one restaurant order",
            },
        },

        // Overall order lifecycle
        orderStatus: {
            type: String,
            enum: ORDER_STATUSES,
            default: "placed",
        },
        statusHistory: {
            type: [statusHistorySchema],
            default: [{ status: "placed" }],
        },

        // Single delivery partner for the complete order
        deliveryPartner: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "DeliveryBoy",
            default: null,
        },
        deliveryStatus: {
            type: String,
            enum: DELIVERY_STATUSES,
            default: "pending",
        },

        // Dispatch lifecycle
        dispatchStatus: {
            type: String,
            enum: [
                "not_started",
                "queued",
                "searching",
                "assigned",
                "failed",
                "cancelled",
            ],
            default: "not_started",
        },
        dispatchAttempts: {
            type: Number,
            default: 0,
            min: 0,
        },
        dispatchQueuedAt: {
            type: Date,
            default: null,
        },
        dispatchStartedAt: {
            type: Date,
            default: null,
        },
        dispatchError: {
            type: String,
            default: null,
            trim: true,
        },

        // Delivery OTP
        deliveryOtpHash: {
            type: String,
            select: false,
        },
        deliveryOtpExpiresAt: {
            type: Date,
            select: false,
        },

        // Delivery timing
        estimatedDeliveryTime: {
            type: Date,
            default: null,
        },
        deliveredAt: {
            type: Date,
            default: null,
        },

        // Cancellation
        cancelledAt: {
            type: Date,
            default: null,
        },
        cancellationReason: {
            type: String,
            trim: true,
            default: "",
        },
    },
    { timestamps: true }
);


// Customer order history
orderSchema.index({ user: 1, createdAt: -1 });

// Prevent duplicate order creation
orderSchema.index(
    { user: 1, idempotencyKey: 1 },
    { unique: true }
);

// Restaurant order lookup
orderSchema.index({
    "restaurantOrders.restaurant": 1,
    "restaurantOrders.status": 1,
    createdAt: -1,
});

// Restaurant owner lookup
orderSchema.index({
    "restaurantOrders.owner": 1,
    createdAt: -1,
});

// Delivery partner's active orders
orderSchema.index({
    deliveryPartner: 1,
    deliveryStatus: 1,
});

// Delivery destination geospatial index
orderSchema.index({
    "deliveryAddress.location": "2dsphere",
});

orderSchema.index({
    dispatchStatus: 1,
    createdAt: 1,
});

export const Order = mongoose.model("Order", orderSchema);
