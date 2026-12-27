import { Server } from "socket.io";
import jwt from "jsonwebtoken";
// import cookie from "cookie";
import * as cookie from "cookie";
import { User } from "../models/user.model.js";
import { Order } from "../models/order.model.js";
import { DeliveryBoy } from "../models/deliveryBoy.model.js";

let io;

export const initSocket = (httpServer) => {
    io = new Server(httpServer, {
        cors: {
            origin: process.env.CORS_ORIGIN?.split(",") || [
                "http://localhost:5173",
            ],
            credentials: true,
        },
        transports: ["polling", "websocket"],
    });

    // Socket authentication middleware
    io.use(async (socket, next) => {
        try {
            const secret = process.env.JWT_SECRET_KEY;

            if (!secret) {
                return next(
                    new Error("Authentication configuration error")
                );
            }

            let token = socket.handshake.auth?.token;

            // Fallback: read HTTP-only cookie
            if (!token) {
                const cookies = cookie.parse(
                    socket.handshake.headers.cookie || ""
                );

                token = cookies.token;
            }

            if (!token) {
                return next(new Error("Authentication required"));
            }

            const decoded = jwt.verify(token, secret);

            if (!decoded?.userId) {
                return next(new Error("Invalid token payload"));
            }

            const user = await User.findById(decoded.userId)
                .select("_id role email");

            if (!user) {
                return next(new Error("User not found"));
            }

            socket.user = {
                id: user._id.toString(),
                role: user.role,
                email: user.email,
            };

            next();
        } catch (error) {
            next(new Error("Invalid or expired token"));
        }
    });


    io.on("connection", (socket) => {
        console.log(`Socket connected: ${socket.user.id}`);

        // Customer or assigned rider joins an order tracking room
        socket.on("order:join", async (data, callback) => {
            try {
                const { orderId } = data || {};

                if (!mongoose.isValidObjectId(orderId)) {
                    return callback?.({
                        success: false,
                        message: "Invalid order ID."
                    });
                }

                const accessConditions = [
                    { user: socket.user.id }
                ];

                // DeliveryBoy._id is different from User._id
                if (socket.user.role === "deliveryBoy") {
                    const deliveryBoy = await DeliveryBoy.findOne({
                        user: socket.user.id
                    }).select("_id");

                    if (deliveryBoy) {
                        accessConditions.push({
                            deliveryPartner: deliveryBoy._id
                        });
                    }
                }

                const order = await Order.findOne({
                    _id: orderId,
                    $or: accessConditions
                }).select("_id");

                if (!order) {
                    return callback?.({
                        success: false,
                        message: "You are not authorized to track this order."
                    });
                }

                const room = `order:${order._id}`;

                await socket.join(room);

                console.log(
                    `Socket ${socket.user.id} joined room ${room}`
                );

                return callback?.({
                    success: true,
                    message: "Joined order tracking room.",
                    orderId: order._id.toString()
                });

            } catch (error) {
                console.error("Order room join error:", error);

                return callback?.({
                    success: false,
                    message: "Unable to join tracking room."
                });
            }
        });

        // Leave an order tracking room
        socket.on("order:leave", async (data, callback) => {
            const { orderId } = data || {};

            if (!mongoose.isValidObjectId(orderId)) {
                return callback?.({
                    success: false,
                    message: "Invalid order ID."
                });
            }

            const room = `order:${orderId}`;

            await socket.leave(room);

            return callback?.({
                success: true,
                message: "Left order tracking room."
            });
        });

        socket.on("disconnect", () => {
            console.log(`Socket disconnected: ${socket.user.id}`);
        });
    });


    console.log("Socket.IO initialized successfully.");

    return io;
};

export const getIO = () => {
    if (!io) {
        throw new Error("Socket.IO has not been initialized.");
    }

    return io;
};
