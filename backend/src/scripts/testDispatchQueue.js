import "dotenv/config";

import {
    enqueueDispatchJob,
    dispatchQueue,
} from "../queues/dispatch.queue.js";

import redisConnection from "../config/redis.js";

const testQueue = async () => {
    try {
        // Fake ID for testing only. Do not use a real order ID.
        const testOrderId = "695000000000000000000001";

        const job = await enqueueDispatchJob(testOrderId);

        console.log("Test job added successfully.");
        console.log("Job ID:", job.id);
        console.log("Job data:", job.data);

    } catch (error) {
        console.error("Queue test failed:", error);
        process.exitCode = 1;

    } finally {
        await dispatchQueue.close();
        await redisConnection.quit();
    }
};

testQueue();