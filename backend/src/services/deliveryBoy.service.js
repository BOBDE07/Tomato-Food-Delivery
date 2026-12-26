
import { DeliveryBoy } from "../models/deliveryBoy.model.js";

/**
 * Find verified and available delivery partners
 * within a specified radius.
 *
 * @param {Number} longitude
 * @param {Number} latitude
 * @param {Number} radiusInMeters
 */
export const getNearbyDeliveryBoys = async (
    longitude,
    latitude,
    radiusInMeters = 5000
) => {
    if (
        !Number.isFinite(longitude) ||
        !Number.isFinite(latitude) ||
        longitude < -180 ||
        longitude > 180 ||
        latitude < -90 ||
        latitude > 90 ||
        !Number.isFinite(radiusInMeters) ||
        radiusInMeters <= 0
    ) {
        throw new Error("Invalid location or search radius.");
    }

    const deliveryBoys = await DeliveryBoy.find({
        isVerified: true,
        availabilityStatus: "available",
        activeOrder: null,
        currentLocation: {
            $near: {
                $geometry: {
                    type: "Point",
                    coordinates: [longitude, latitude],
                },
                $maxDistance: radiusInMeters,
            },
        },
    })
        .select("user vehicleType currentLocation rating totalDeliveries")
        .populate("user", "fullName phone");

    return deliveryBoys;
};
