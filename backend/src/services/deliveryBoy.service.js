import { DeliveryBoy } from '../models/deliveryBoy.model.js';

export const findNearbyDeliveryBoys = async (
    restaurantCoordinates, // [longitude, latitude]
    maxDistanceInMeters = 5000
) => {
    // Ignore riders whose GPS hasn't updated in the last 10 minutes (stale/dead app)
    const staleCutoff = new Date(Date.now() - 10 * 60 * 1000);

    return DeliveryBoy.find({
        availabilityStatus: 'available',
        activeOrder: null,
        // isVerified: true, // uncomment once you add admin verification
        lastLocationUpdatedAt: { $gte: staleCutoff },
        currentLocation: {
            $near: {
                $geometry: {
                    type: 'Point',
                    coordinates: restaurantCoordinates,
                },
                $maxDistance: maxDistanceInMeters,
            },
        },
    })
        .select('_id user currentLocation rating')
        .limit(10) // cap broadcast so you don't spam 200 riders in dense areas
        .lean();
};