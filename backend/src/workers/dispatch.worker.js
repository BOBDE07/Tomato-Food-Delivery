
import { Worker } from "bullmq";
import mongoose from "mongoose";

import redisConnection from "../config/redis.js";
import { dispatchQueue, DISPATCH_QUEUE_NAME } from "../queues/dispatch.queue.js";
import { Order } from "../models/order.model.js";
import { DeliveryBoy } from "../models/deliveryBoy.model.js";
import { DeliveryOffer } from "../models/deliveryOffer.model.js";
import { Restaurant } from "../models/restaurant.model.js";

const OFFER_EXPIRY_SECONDS = 30;
const SEARCH_RADIUS_METERS = 5000;

/**
 * Validate whether an order can still be dispatched.
 */
const isEligibleForDispatch = (order) => {
    if (!order || order.orderStatus === "cancelled") {
        return false;
    }

    if (order.deliveryPartner) {
        return false;
    }

    if (order.deliveryStatus !== "pending") {
        return false;
    }

    if (
        !Array.isArray(order.restaurantOrders) ||
        order.restaurantOrders.length === 0
    ) {
        return false;
    }

    const allConfirmed = order.restaurantOrders.every(
        (restaurantOrder) => restaurantOrder.status === "confirmed"
    );

    if (!allConfirmed) {
        return false;
    }

    if (
        order.paymentMethod === "ONLINE" &&
        order.paymentStatus !== "paid"
    ) {
        return false;
    }

    return order.paymentMethod === "COD" ||
        order.paymentMethod === "ONLINE";
};


/**
 * Get pickup coordinates.
 *
 * MVP assumption: use the first restaurant's location
 * as the starting point for finding the nearest rider.
 */
const getPickupCoordinates = async (order) => {
    const firstRestaurantOrder = order.restaurantOrders[0];

    const restaurant = await Restaurant.findById(restaurantId)
        .select("location");

    if (!restaurant?.location) {
        throw new Error("Restaurant pickup location is missing.");
    }

    const coordinates = restaurant.location.coordinates;

    if (
        restaurant.location.type !== "Point" ||
        !Array.isArray(coordinates) ||
        coordinates.length !== 2 ||
        !Number.isFinite(coordinates[0]) ||
        !Number.isFinite(coordinates[1])
    ) {
        throw new Error("Invalid restaurant pickup coordinates.");
    }

    return {
        longitude: coordinates[0],
        latitude: coordinates[1],
    };
};


/**
 * Find the nearest eligible rider who has not already
 * received an offer for this order.
 */
const findNextDeliveryBoy = async (
    orderId,
    longitude,
    latitude
) => {
    // Exclude every rider previously offered this order.
    const previousOffers = await DeliveryOffer.find({
        order: orderId,
    }).select("deliveryBoy");

    const excludedRiderIds = previousOffers.map(
        (offer) => offer.deliveryBoy
    );

    const now = new Date();
    const locationCutoff = new Date(
        now.getTime() - 60 * 1000
    );

    const deliveryBoy = await DeliveryBoy.findOne({
        isVerified: true,
        availabilityStatus: "available",
        activeOrder: null,

        ...(excludedRiderIds.length > 0 && {
            _id: { $nin: excludedRiderIds },
        }),

        lastLocationUpdatedAt: {
            $gte: locationCutoff,
            $lte: now,
        },

        currentLocation: {
            $near: {
                $geometry: {
                    type: "Point",
                    coordinates: [longitude, latitude],
                },
                $maxDistance: SEARCH_RADIUS_METERS,
            },
        },
    }).select("_id user currentLocation");

    return deliveryBoy;
};


/**
 * Process a new dispatch attempt.
 */
const processDispatch = async (orderId) => {
    console.log(`Starting dispatch for order: ${orderId}`);

    const existingOffer = await DeliveryOffer.findOne({
        order: orderId,
        status: "pending",
    });

    if (existingOffer) {
        console.log(`Order ${orderId} already has a pending offer.`);
        return;
    }

    const order = await Order.findById(orderId);

    if (!order) {
        console.log("Order not found. Skipping dispatch.");
        return;
    }

    if (!isEligibleForDispatch(order)) {
        console.log("Order is no longer eligible for dispatch.");
        return;
    }

    if (
        !["queued", "searching"].includes(order.dispatchStatus)
    ) {
        console.log(
            `Dispatch state is ${order.dispatchStatus}. Skipping.`
        );
        return;
    }

    // Mark dispatch as searching.
    if (order.dispatchStatus === "queued") {
        const startedOrder = await Order.findOneAndUpdate(
            {
                _id: orderId,
                dispatchStatus: "queued",
                deliveryPartner: null,
                deliveryStatus: "pending",
                orderStatus: { $ne: "cancelled" },
            },
            {
                $set: {
                    dispatchStatus: "searching",
                    dispatchStartedAt: new Date(),
                    dispatchError: null,
                },
            },
            { new: true }
        );

        if (!startedOrder) {
            console.log("Another process already changed dispatch state.");
            return;
        }
    }

    // Increment the dispatch attempt counter.
    const updatedOrder = await Order.findOneAndUpdate(
        {
            _id: orderId,
            dispatchStatus: "searching",
            deliveryPartner: null,
            deliveryStatus: "pending",
            orderStatus: { $ne: "cancelled" },
        },
        {
            $inc: { dispatchAttempts: 1 },
        },
        { new: true }
    );

    if (!updatedOrder) {
        console.log("Order is no longer searching.");
        return;
    }

    // Get pickup location.
    const { longitude, latitude } =
        await getPickupCoordinates(updatedOrder);

    // Find next eligible rider.
    const deliveryBoy = await findNextDeliveryBoy(
        orderId,
        longitude,
        latitude
    );

    if (!deliveryBoy) {
        await Order.updateOne(
            {
                _id: orderId,
                dispatchStatus: "searching",
                deliveryPartner: null,
            },
            {
                $set: {
                    dispatchStatus: "failed",
                    dispatchError: "No eligible delivery partner found.",
                },
            }
        );

        console.log("No eligible rider found.");
        return;
    }

    // Create rider offer.
    const expiresAt = new Date(
        Date.now() + OFFER_EXPIRY_SECONDS * 1000
    );

    const offer = await DeliveryOffer.create({
        order: orderId,
        deliveryBoy: deliveryBoy._id,
        status: "pending",
        expiresAt,
    });

    console.log(
        `Offer ${offer._id} created for rider ${deliveryBoy._id}`
    );

    // Schedule offer expiry check.
    await dispatchQueue.add(
        "check-offer-expiry",
        {
            orderId: orderId.toString(),
            offerId: offer._id.toString(),
        },
        {
            delay: OFFER_EXPIRY_SECONDS * 1000,
            jobId: `offer-expiry-${offer._id}`,
        }
    );

    console.log(
        `Offer expires at ${expiresAt.toISOString()}`
    );
};


/**
 * Check whether a rider offer expired.
 */
const processOfferExpiry = async (offerId, orderId) => {
    console.log(`Checking offer expiry: ${offerId}`);

    const offer = await DeliveryOffer.findById(offerId);

    if (!offer) {
        console.log("Offer not found.");
        return;
    }

    // Rider has already accepted or offer was otherwise handled.
    if (offer.status !== "pending") {
        console.log(`Offer status is ${offer.status}.`);
        return;
    }

    // Check actual expiry time.
    if (offer.expiresAt > new Date()) {
        console.log("Offer has not expired yet.");
        return;
    }

    // Atomically expire the pending offer.
    const expiredOffer = await DeliveryOffer.findOneAndUpdate(
        {
            _id: offerId,
            status: "pending",
            expiresAt: { $lte: new Date() },
        },
        {
            $set: {
                status: "expired",
            },
        },
        { new: true }
    );

    if (!expiredOffer) {
        console.log("Offer was already processed.");
        return;
    }

    console.log(`Offer ${offerId} expired.`);

    const order = await Order.findById(orderId);

    if (
        !order ||
        order.dispatchStatus !== "searching" ||
        order.deliveryPartner ||
        order.orderStatus === "cancelled"
    ) {
        console.log("Order no longer needs another rider.");
        return;
    }

    // Queue the next dispatch attempt with a unique job ID.
    await dispatchQueue.add(
        "dispatch-order",
        { orderId: orderId.toString() },
        {
            jobId: `dispatch-${orderId}-retry-${offerId}`,
        }
    );

    console.log("Next rider search queued.");
};


/**
 * BullMQ worker.
 *
 * Handles both dispatch and offer expiry jobs.
 */
export const dispatchWorker = new Worker(
    DISPATCH_QUEUE_NAME,
    async (job) => {
        switch (job.name) {
            case "dispatch-order":
                await processDispatch(job.data.orderId);
                break;

            case "check-offer-expiry":
                await processOfferExpiry(
                    job.data.offerId,
                    job.data.orderId
                );
                break;

            default:
                throw new Error(
                    `Unknown dispatch job: ${job.name}`
                );
        }
    },
    {
        connection: redisConnection,
        concurrency: 1,
    }
);


// Worker event listeners
dispatchWorker.on("ready", () => {
    console.log("Dispatch worker is ready.");
});

dispatchWorker.on("completed", (job) => {
    console.log(`Dispatch job completed: ${job.id}`);
});

dispatchWorker.on("failed", (job, error) => {
    console.error(
        `Dispatch job failed: ${job?.id}`,
        error.message
    );
});

dispatchWorker.on("error", (error) => {
    console.error("Dispatch worker error:", error);
});
