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

export const PAYMENT_METHODS = ["COD", "ONLINE"];

export const PAYMENT_STATUSES = ["pending", "paid", "failed", "refunded"];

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
            trim: true,
        },
        price: {
            type: Number,
            required: true,
            min: [0, "Item price cannot be negative"],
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
            enum: ORDER_STATUSES,
            required: true,
        },
        updatedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
        },
        updatedAt: {
            type: Date,
            default: Date.now,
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
                validator: (items) => Array.isArray(items) && items.length > 0,
                message: "A restaurant order must contain at least one item",
            },
        },
        subTotal: {
            type: Number,
            required: true,
            min: [0, "Subtotal cannot be negative"],
        },
        status: {
            type: String,
            enum: ORDER_STATUSES,
            default: "placed",
        },
        deliveryPartner: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
        deliveryOtpHash: {
            type: String,
            select: false,
        },
        deliveryOtpExpiresAt: {
            type: Date,
            select: false,
        },
        deliveredAt: {
            type: Date,
            default: null,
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
                type: [Number], // [longitude, latitude]
                required: true,
                validate: {
                    validator: (coords) =>
                        Array.isArray(coords) &&
                        coords.length === 2 &&
                        coords[0] >= -180 &&
                        coords[0] <= 180 &&
                        coords[1] >= -90 &&
                        coords[1] <= 90,
                    message:
                        "Coordinates must be [longitude, latitude] within valid ranges",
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
        deliveryAddress: {
            type: deliveryAddressSchema,
            required: true,
        },
        deliveryFee: {
            type: Number,
            default: 0,
            min: [0, "Delivery fee cannot be negative"],
        },
        totalAmount: {
            type: Number,
            required: true,
            min: [0, "Total amount cannot be negative"],
        },
        restaurantOrders: {
            type: [restaurantOrderSchema],
            required: true,
            validate: {
                validator: (orders) =>
                    Array.isArray(orders) && orders.length > 0,
                message: "Order must include at least one restaurant order",
            },
            enum: ['placed', 'preparing', 'ready', 'assigned', 'reached_restaurant', 'picked_up', 'on_the_way', 'reached_customer', 'delivered', 'cancelled']
        },
    },
    { timestamps: true }
);

orderSchema.index({ user: 1, createdAt: -1 });

orderSchema.index({
    "restaurantOrders.restaurant": 1,
    "restaurantOrders.status": 1,
    createdAt: -1,
});

orderSchema.index({ "restaurantOrders.owner": 1, createdAt: -1 });

orderSchema.index({
    "restaurantOrders.deliveryPartner": 1,
    "restaurantOrders.status": 1,
});

orderSchema.index({ "deliveryAddress.location": "2dsphere" });

export const Order = mongoose.model("Order", orderSchema);