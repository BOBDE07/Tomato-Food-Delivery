import mongoose from 'mongoose';

// Separate GeoJSON schema so currentLocation stays undefined until the rider
// sends their first real GPS ping (avoids MongoDB 2dsphere errors on empty coords)
const geoPointSchema = new mongoose.Schema(
    {
        type: {
            type: String,
            enum: ['Point'],
            required: true,
            default: 'Point',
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
                message: 'Coordinates must be [longitude, latitude] within valid bounds',
            },
        },
    },
    { _id: false }
);

const deliveryBoySchema = new mongoose.Schema(
    {
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true,
            unique: true,
        },
        vehicleType: {
            type: String,
            enum: ['bike', 'scooter', 'bicycle', 'ev'],
            required: true,
        },
        vehicleNumber: {
            type: String,
            trim: true,
            uppercase: true,
            required: function () {
                return this.vehicleType !== 'bicycle';
            },
        },
        licenseNumber: {
            type: String,
            trim: true,
            uppercase: true,
        },
        isVerified: {
            type: Boolean,
            default: false, // flip to true via admin or default true while testing locally
        },
        availabilityStatus: {
            type: String,
            enum: ['offline', 'available', 'busy'],
            default: 'offline',
        },
        currentLocation: {
            type: geoPointSchema,
            default: undefined,
        },
        lastLocationUpdatedAt: {
            type: Date,
            default: null,
        },
        // Tracks the order currently assigned to this rider (null when free)
        activeOrder: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Order',
            default: null,
        },
        // Points to the specific restaurantOrders subdocument inside activeOrder
        activeRestaurantOrderId: {
            type: mongoose.Schema.Types.ObjectId,
            default: null,
        },
        totalDeliveries: {
            type: Number,
            default: 0,
            min: 0,
        },
        totalEarnings: {
            type: Number,
            default: 0,
            min: 0,
        },
        rating: {
            type: Number,
            default: 5,
            min: 1,
            max: 5,
        },
        ratingCount: {
            type: Number,
            default: 0,
            min: 0,
        },
    },
    { timestamps: true }
);

deliveryBoySchema.index({ licenseNumber: 1 }, { unique: true, sparse: true });

// Enables $near / $geoNear queries to find riders within X km of a restaurant
deliveryBoySchema.index({ currentLocation: '2dsphere' });

// Speeds up dispatch queries: "find verified, available riders"
deliveryBoySchema.index({ availabilityStatus: 1, isVerified: 1 });

export const DeliveryBoy = mongoose.model('DeliveryBoy', deliveryBoySchema);