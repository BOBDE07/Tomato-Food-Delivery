import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import DeliveryBoy from '../models/deliveryBoy.model.js';
import Order from '../models/order.model.js';

let io;

// In-memory map to throttle MongoDB writes: riderId -> lastWriteTimestamp
const lastDbWrite = new Map();
const DB_WRITE_INTERVAL_MS = 10_000; // Write to MongoDB at most once every 10s

export const initSocket = (httpServer) => {
    io = new Server(httpServer, {
        cors: {
            origin: process.env.CLIENT_URL || 'http://localhost:5173',
            credentials: true,
        },
    });

    // 1. Socket Authentication Middleware (mirrors isAuth)
    io.use((socket, next) => {
        try {
            const token =
                socket.handshake.auth?.token ||
                socket.handshake.headers?.authorization?.split(' ')[1];

            if (!token) {
                return next(new Error('Authentication error: Token missing'));
            }

            const decoded = jwt.verify(token, process.env.JWT_SECRET);
            socket.user = decoded; // { id / _id, role }
            next();
        } catch (err) {
            next(new Error('Authentication error: Invalid token'));
        }
    });

    // 2. Connection & Event Handlers
    io.on('connection', (socket) => {
        const userId = socket.user.id || socket.user._id;
        const userRole = socket.user.role;

        console.log(`Socket connected: ${socket.id} (${userRole}: ${userId})`);

        // Join a specific delivery tracking room
        socket.on('join_delivery_room', async ({ orderId, restaurantOrderId }) => {
            try {
                if (!orderId || !restaurantOrderId) {
                    return socket.emit('tracking_error', { message: 'orderId and restaurantOrderId are required' });
                }

                // Verify the order exists and user is allowed to watch it
                const order = await Order.findById(orderId).select('user restaurantOrders');
                if (!order) {
                    return socket.emit('tracking_error', { message: 'Order not found' });
                }

                const subOrder = order.restaurantOrders.id(restaurantOrderId);
                if (!subOrder) {
                    return socket.emit('tracking_error', { message: 'Restaurant order not found' });
                }

                const isCustomer = order.user.toString() === userId.toString();
                const isAssignedRider =
                    subOrder.deliveryPartner && subOrder.deliveryPartner.toString() === userId.toString();
                const isOwner = userRole === 'owner'; // tighten with restaurant ownership check if needed

                if (!isCustomer && !isAssignedRider && !isOwner) {
                    return socket.emit('tracking_error', { message: 'Not authorized to track this delivery' });
                }

                const room = `delivery:${restaurantOrderId}`;
                socket.join(room);
                socket.emit('joined_delivery_room', { room, restaurantOrderId });
            } catch (error) {
                socket.emit('tracking_error', { message: 'Failed to join tracking room' });
            }
        });

        // Rider pushes live GPS coordinates
        socket.on('rider_location_update', async ({ restaurantOrderId, longitude, latitude }) => {
            if (userRole !== 'deliveryBoy') {
                return socket.emit('tracking_error', { message: 'Only delivery riders can emit location' });
            }

            const lng = Number(longitude);
            const lat = Number(latitude);

            if (
                !restaurantOrderId ||
                Number.isNaN(lng) ||
                Number.isNaN(lat) ||
                lng < -180 || lng > 180 ||
                lat < -90 || lat > 90
            ) {
                return socket.emit('tracking_error', { message: 'Invalid coordinates or restaurantOrderId' });
            }

            const room = `delivery:${restaurantOrderId}`;

            // A. Broadcast immediately to everyone in the room (customer + owner)
            socket.to(room).emit('rider_location_changed', {
                restaurantOrderId,
                riderId: userId,
                location: { longitude: lng, latitude: lat },
                timestamp: Date.now(),
            });

            // B. Throttled DB write so geospatial queries stay fresh without overloading MongoDB
            const now = Date.now();
            const lastWrite = lastDbWrite.get(userId.toString()) || 0;

            if (now - lastWrite >= DB_WRITE_INTERVAL_MS) {
                lastDbWrite.set(userId.toString(), now);
                try {
                    await DeliveryBoy.findOneAndUpdate(
                        { user: userId },
                        {
                            $set: {
                                currentLocation: {
                                    type: 'Point',
                                    coordinates: [lng, lat], // GeoJSON [lng, lat]
                                },
                            },
                        }
                    );
                } catch (err) {
                    console.error('Failed to persist rider location:', err.message);
                }
            }
        });

        socket.on('leave_delivery_room', ({ restaurantOrderId }) => {
            if (restaurantOrderId) {
                socket.leave(`delivery:${restaurantOrderId}`);
            }
        });

        socket.on('disconnect', () => {
            console.log(`Socket disconnected: ${socket.id}`);
        });
    });

    return io;
};

export const getIO = () => {
    if (!io) {
        throw new Error('Socket.io not initialized. Call initSocket(httpServer) first.');
    }
    return io;
};