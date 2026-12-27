import "dotenv/config";
import redisConnection from "../config/redis.js";

const testRedis = async () => {
    try {
        await redisConnection.ping();
        console.log("Redis connection test successful!");
    } catch (error) {
        console.error("Redis test failed:", error);
        process.exitCode = 1;
    } finally {
        await redisConnection.quit();
    }
};

testRedis();