import { Order } from "../models/order.model.js";
import { dispatchQueue } from "../queues/dispatch.queue.js";

/**
 * Check whether an order is eligible for dispatch.
 *
 * COD:
 *   All restaurant suborders must be confirmed.
 *
 * ONLINE:
 *   All restaurant suborders must be confirmed
 *   and paymentStatus must be paid.
 */
export const isOrderEligibleForDispatch = (order) => {
    if (!order || order.orderStatus === "cancelled") {
        return false;
    }

    if (!Array.isArray(order.restaurantOrders) ||
        order.restaurantOrders.length === 0) {
        return false;
    }

    const allRestaurantsConfirmed = order.restaurantOrders.every(
        (restaurantOrder) => restaurantOrder.status === "confirmed"
    );

    if (!allRestaurantsConfirmed) {
        return false;
    }

    if (order.paymentMethod === "COD") {
        return true;
    }

    if (order.paymentMethod === "ONLINE") {
        return order.paymentStatus === "paid";
    }

    return false;
};


/**
 * Atomically claim an order for dispatch and enqueue its BullMQ job.
 *
 * Only one request can successfully change dispatchStatus
 * from not_started/failed to queued.
 */
export const queueOrderForDispatch = async (orderId) => {
    if (!orderId) {
        throw new Error("Order ID is required for dispatch.");
    }

    const order = await Order.findById(orderId);

    if (!order) {
        throw new Error("Order not found.");
    }

    if (!isOrderEligibleForDispatch(order)) {
        return {
            queued: false,
            reason: "Order is not eligible for dispatch yet.",
        };
    }

    // Claim dispatch in MongoDB before adding the BullMQ job.
    const claimedOrder = await Order.findOneAndUpdate(
        {
            _id: orderId,
            orderStatus: { $ne: "cancelled" },
            dispatchStatus: { $in: ["not_started", "failed"] },
            restaurantOrders: {
                $not: {
                    $elemMatch: {
                        status: { $ne: "confirmed" },
                    },
                },
            },
            $or: [
                { paymentMethod: "COD" },
                {
                    paymentMethod: "ONLINE",
                    paymentStatus: "paid",
                },
            ],
        },
        {
            $set: {
                dispatchStatus: "queued",
                dispatchQueuedAt: new Date(),
                dispatchError: null,
            },
        },
        { new: true }
    );

    // Another request may already have claimed this order.
    if (!claimedOrder) {
        return {
            queued: false,
            reason: "Dispatch was already claimed or the order is no longer eligible.",
        };
    }

    try {
        const job = await dispatchQueue.add(
            "dispatch-order",
            { orderId: claimedOrder._id.toString() },
            {
                jobId: `dispatch-${claimedOrder._id}`,
            }
        );

        return {
            queued: true,
            jobId: job.id,
        };
    } catch (error) {
        // Keep MongoDB state consistent if Redis/BullMQ enqueue fails.
        await Order.updateOne(
            {
                _id: claimedOrder._id,
                dispatchStatus: "queued",
            },
            {
                $set: {
                    dispatchStatus: "failed",
                    dispatchError: error.message,
                },
            }
        );

        throw error;
    }
};