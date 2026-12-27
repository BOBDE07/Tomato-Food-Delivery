
import "dotenv/config";
import { io } from "socket.io-client";

const TOKEN = process.env.TEST_CUSTOMER_TOKEN;
const ORDER_ID = process.env.TEST_ORDER_ID;

if (!TOKEN || !ORDER_ID) {
    throw new Error("TEST_CUSTOMER_TOKEN or TEST_ORDER_ID missing in .env");
}

const socket = io("http://localhost:4000", {
    auth: { token: TOKEN },
    transports: ["polling", "websocket"],
    reconnection: false,
    timeout: 10000,
});

socket.on("connect", () => {
    console.log("Connected:", socket.id);

    socket.emit("order:join", { orderId: ORDER_ID }, (response) => {
        console.log("Join response:", response);
    });
});

socket.on("rider:location:update", (data) => {
    console.log("LIVE RIDER LOCATION:", data);
});

socket.on("connect_error", (error) => {
    console.error("Connection error:", error.message);
});
