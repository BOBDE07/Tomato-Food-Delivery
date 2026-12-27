import { Queue } from "bullmq";
import redisConnection from "../config/redis.js";

export const DISPATCH_QUEUE_NAME = "order-dispatch";

export const dispatchQueue = new Queue(DISPATCH_QUEUE_NAME, {
    connection: redisConnection,

    defaultJobOptions: {
        attempts: 5,

        backoff: {
            type: "exponential",
            delay: 1000,
        },

        removeOnComplete: {
            count: 1000,
        },

        removeOnFail: {
            count: 5000,
        },
    },
});

export const enqueueDispatchJob = async (orderId) => {
    if (!orderId) {
        throw new Error("Order ID is required for dispatch.");
    }

    const job = await dispatchQueue.add(
        "dispatch-order",
        {
            orderId: orderId.toString(),
        },
        {
            jobId: `dispatch-${orderId}`,
        }
    );

    console.log(`Dispatch job queued: ${job.id}`);

    return job;
};