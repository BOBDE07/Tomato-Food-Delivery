import "dotenv/config";

import connectDB from "./src/config/db.js";
import { dispatchWorker } from "./src/workers/dispatch.worker.js";

const startWorker = async () => {
    try {
        await connectDB();

        console.log("Dispatch worker process started.");

        const shutdown = async () => {
            console.log("Closing dispatch worker...");
            await dispatchWorker.close();
            process.exit(0);
        };

        process.on("SIGINT", shutdown);
        process.on("SIGTERM", shutdown);

    } catch (error) {
        console.error("Worker startup failed:", error);
        process.exit(1);
    }
};

startWorker();