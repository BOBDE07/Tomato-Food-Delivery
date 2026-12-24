import crypto from 'crypto';
import { DeliveryBoy } from '../models/deliveryBoy.model.js';
import { Order } from "../models/order.model.js"
import { getIO } from '../socket/index.js';

const DEFAULT_DELIVERY_FEE = 40;

const ALLOWED_VEHICLE_TYPES = ['bike', 'scooter', 'bicycle', 'ev'];

// Helper you can reuse in both toggleAvailability and updateLocation
const parseCoordinates = (longitude, latitude) => {
    if (longitude === undefined || latitude === undefined) {
        return { error: 'longitude and latitude are required.' };
    }

    const lng = Number(longitude);
    const lat = Number(latitude);

    if (!Number.isFinite(lng) || !Number.isFinite(lat)) {
        return { error: 'longitude and latitude must be valid numbers.' };
    }

    if (lng < -180 || lng > 180 || lat < -90 || lat > 90) {
        return { error: 'longitude must be between -180 and 180, and latitude between -90 and 90.' };
    }

    return { lng, lat };
};

// Each target status maps to the ONLY valid status it can transition from
const REQUIRED_PREVIOUS_STATUS = {
    reached_restaurant: 'assigned',
    picked_up: 'reached_restaurant',
    on_the_way: 'picked_up',
    reached_customer: 'on_the_way',
};

const NEXT_EXPECTED_STATUS = {
    assigned: 'reached_restaurant',
    reached_restaurant: 'picked_up',
    picked_up: 'on_the_way',
    on_the_way: 'reached_customer',
    reached_customer: 'delivered (use /active-order/complete with OTP)',
};

const STATUS_MESSAGES = {
    reached_restaurant: 'Delivery boy has reached the restaurant.',
    picked_up: 'Order has been picked up from the restaurant.',
    on_the_way: 'Delivery boy is on the way to the customer.',
    reached_customer: 'Delivery boy has reached the customer location. Ready for OTP verification.',
};

const ALLOWED_HISTORY_STATUSES = ['delivered', 'cancelled'];

// Reuse your shared parsePagination helper if you already moved it to a utils file
const parsePagination = (query) => {
    const page = Math.max(1, parseInt(query?.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(query?.limit, 10) || 10));
    return { page, limit, skip: (page - 1) * limit };
};

const verifyHashedOtp = (plainOtp, storedHash) => {
    if (!plainOtp || !storedHash) return false;

    const incomingHash = crypto
        .createHash('sha256')
        .update(String(plainOtp))
        .digest('hex');

    const incomingBuf = Buffer.from(incomingHash, 'utf8');
    const storedBuf = Buffer.from(String(storedHash), 'utf8');

    // Prevents RangeError from timingSafeEqual if DB hash has unexpected length
    if (incomingBuf.length !== storedBuf.length) return false;

    return crypto.timingSafeEqual(incomingBuf, storedBuf);
};

const registerDeliveryBoy = async (req, res) => {
    try {
        // Adjust to req.userId if your isAuth middleware attaches req.userId instead of req.user
        const userId = req.user?._id;
        if (!userId) {
            return res.status(401).json({
                success: false,
                message: 'Unauthorized. Please log in first.',
            });
        }

        const vehicleType = req.body.vehicleType?.trim().toLowerCase();
        const vehicleNumber = req.body.vehicleNumber?.trim().toUpperCase();
        const licenseNumber = req.body.licenseNumber?.trim().toUpperCase();

        if (!vehicleType || !ALLOWED_VEHICLE_TYPES.includes(vehicleType)) {
            return res.status(400).json({
                success: false,
                message: `Valid vehicleType is required (${ALLOWED_VEHICLE_TYPES.join(', ')}).`,
            });
        }

        // Motorized vehicles require vehicleNumber and licenseNumber; bicycles do not
        if (vehicleType !== 'bicycle' && (!vehicleNumber || !licenseNumber)) {
            return res.status(400).json({
                success: false,
                message: 'vehicleNumber and licenseNumber are required for non-bicycle vehicles.',
            });
        }

        // 1. Check if this user already has a DeliveryBoy profile
        const existingProfile = await DeliveryBoy.findOne({ user: userId });
        if (existingProfile) {
            return res.status(409).json({
                success: false,
                message: 'Delivery boy profile already exists for this user.',
            });
        }

        // 2. If a licenseNumber was provided, ensure no other rider already registered it
        if (licenseNumber) {
            const duplicateLicense = await DeliveryBoy.findOne({ licenseNumber });
            if (duplicateLicense) {
                return res.status(409).json({
                    success: false,
                    message: 'This license number is already registered.',
                });
            }
        }

        const deliveryBoy = await DeliveryBoy.create({
            user: userId,
            vehicleType,
            ...(vehicleNumber && { vehicleNumber }),
            ...(licenseNumber && { licenseNumber }),
        });

        return res.status(201).json({
            success: true,
            message: 'Delivery boy registered successfully.',
            data: deliveryBoy,
        });
    } catch (error) {
        console.error('Error in registerDeliveryBoy:', error);

        if (error.code === 11000) {
            return res.status(409).json({
                success: false,
                message: 'Delivery boy profile already exists.',
            });
        }

        if (error.name === 'ValidationError') {
            return res.status(400).json({
                success: false,
                message: error.message,
            });
        }

        return res.status(500).json({
            success: false,
            message: 'Internal server error while registering delivery boy.',
        });
    }
};

const getDeliveryBoyProfile = async (req, res) => {
    try {
        const userId = req.user?._id;
        if (!userId) {
            return res.status(401).json({
                success: false,
                message: 'Unauthorized. Please log in first.',
            });
        }

        // Query by the User reference, NOT DeliveryBoy._id
        // Adjust the populated field names to match your user.model.js (e.g., fullName, mobile)
        const deliveryBoy = await DeliveryBoy.findOne({ user: userId })
            .populate('user', 'fullName email mobile role')
            .lean();

        if (!deliveryBoy) {
            return res.status(404).json({
                success: false,
                message: 'Delivery boy profile not found. Please register first.',
            });
        }

        return res.status(200).json({
            success: true,
            message: 'Delivery boy profile fetched successfully.',
            data: deliveryBoy,
        });
    } catch (error) {
        console.error('Error in getDeliveryBoyProfile:', error);
        return res.status(500).json({
            success: false,
            message: 'Internal server error while fetching delivery boy profile.',
        });
    }
};

const toggleAvailability = async (req, res) => {
    try {
        const userId = req.user?._id;
        if (!userId) {
            return res.status(401).json({
                success: false,
                message: 'Unauthorized. Please log in first.',
            });
        }

        const deliveryBoy = await DeliveryBoy.findOne({ user: userId });
        if (!deliveryBoy) {
            return res.status(404).json({
                success: false,
                message: 'Delivery boy profile not found. Please register first.',
            });
        }

        // Never allow going offline mid-delivery
        if (deliveryBoy.availabilityStatus === 'busy' || deliveryBoy.activeOrder) {
            return res.status(409).json({
                success: false,
                message: 'Cannot change availability while an active delivery is in progress.',
            });
        }

        // If currently available -> switch to offline (no coordinates needed)
        if (deliveryBoy.availabilityStatus === 'available') {
            deliveryBoy.availabilityStatus = 'offline';
            await deliveryBoy.save();

            return res.status(200).json({
                success: true,
                message: 'You are now offline.',
                data: deliveryBoy,
            });
        }

        // If currently offline -> require fresh GPS coordinates to go available
        const { longitude, latitude } = req.body || {};
        const parsed = parseCoordinates(longitude, latitude);

        if (parsed.error) {
            return res.status(400).json({
                success: false,
                message: `Valid GPS coordinates required to go online: ${parsed.error}`,
            });
        }

        deliveryBoy.availabilityStatus = 'available';
        deliveryBoy.currentLocation = {
            type: 'Point',
            coordinates: [parsed.lng, parsed.lat], // [longitude, latitude]
        };
        deliveryBoy.lastLocationUpdatedAt = new Date();

        await deliveryBoy.save();

        return res.status(200).json({
            success: true,
            message: 'You are now available for deliveries.',
            data: deliveryBoy,
        });
    } catch (error) {
        console.error('Error in toggleAvailability:', error);
        return res.status(500).json({
            success: false,
            message: 'Internal server error while toggling availability.',
        });
    }
}

const updateLocation = async (req, res) => {
    try {
        const userId = req.user?._id;
        if (!userId) {
            return res.status(401).json({
                success: false,
                message: 'Unauthorized. Please log in first.',
            });
        }

        const { longitude, latitude } = req.body || {};
        const parsed = parseCoordinates(longitude, latitude);

        if (parsed.error) {
            return res.status(400).json({
                success: false,
                message: parsed.error,
            });
        }

        const now = new Date();

        // Single atomic update for the happy path (rider is available or busy)
        const updatedRider = await DeliveryBoy.findOneAndUpdate(
            {
                user: userId,
                availabilityStatus: { $in: ['available', 'busy'] },
            },
            {
                $set: {
                    currentLocation: {
                        type: 'Point',
                        coordinates: [parsed.lng, parsed.lat], // [longitude, latitude]
                    },
                    lastLocationUpdatedAt: now,
                },
            },
            {
                new: true,
                runValidators: true,
                select: 'availabilityStatus currentLocation lastLocationUpdatedAt activeOrder',
            }
        ).lean();

        // If nothing updated, distinguish between "not registered" and "currently offline"
        if (!updatedRider) {
            const profileExists = await DeliveryBoy.exists({ user: userId });

            if (!profileExists) {
                return res.status(404).json({
                    success: false,
                    message: 'Delivery boy profile not found. Please register first.',
                });
            }

            return res.status(400).json({
                success: false,
                message: 'You are currently offline. Go available before updating your location.',
            });
        }

        // Hook for later: when Socket.io is added, emit live coordinates to the customer's room
        // if (updatedRider.activeOrder) {
        //   io.to(`order:${updatedRider.activeOrder}`).emit('rider:location', {
        //     coordinates: updatedRider.currentLocation.coordinates,
        //     updatedAt: updatedRider.lastLocationUpdatedAt,
        //   });
        // }

        return res.status(200).json({
            success: true,
            message: 'Location updated successfully.',
            data: {
                currentLocation: updatedRider.currentLocation,
                lastLocationUpdatedAt: updatedRider.lastLocationUpdatedAt,
            },
        });
    } catch (error) {
        console.error('Error in updateLocation:', error);
        return res.status(500).json({
            success: false,
            message: 'Internal server error while updating location.',
        });
    }
};

const acceptDeliveryOrder = async (req, res) => {
    let lockedRiderId = null;
    let orderClaimed = false;

    try {
        const userId = req.user?._id;
        if (!userId) {
            return res.status(401).json({
                success: false,
                message: 'Unauthorized. Please log in first.',
            });
        }

        const { orderId, restaurantOrderId } = req.params;
        if (
            !mongoose.Types.ObjectId.isValid(orderId) ||
            !mongoose.Types.ObjectId.isValid(restaurantOrderId)
        ) {
            return res.status(400).json({
                success: false,
                message: 'Invalid orderId or restaurantOrderId.',
            });
        }

        // STEP 1: Atomically lock the rider (prevents one rider from accepting 2 orders at once)
        const rider = await DeliveryBoy.findOneAndUpdate(
            {
                user: userId,
                availabilityStatus: 'available',
                activeOrder: null,
            },
            {
                $set: {
                    availabilityStatus: 'busy',
                    activeOrder: orderId,
                    activeRestaurantOrderId: restaurantOrderId,
                },
            },
            { new: true }
        );

        if (!rider) {
            const existingProfile = await DeliveryBoy.findOne({ user: userId })
                .select('availabilityStatus activeOrder')
                .lean();

            if (!existingProfile) {
                return res.status(404).json({
                    success: false,
                    message: 'Delivery boy profile not found. Please register first.',
                });
            }

            return res.status(409).json({
                success: false,
                message:
                    existingProfile.availabilityStatus === 'offline'
                        ? 'You are offline. Go available before accepting an order.'
                        : 'You already have an active delivery in progress.',
            });
        }

        lockedRiderId = rider._id;

        // STEP 2: Atomically claim the restaurant sub-order ONLY if no rider has claimed it yet
        const updatedOrder = await Order.findOneAndUpdate(
            {
                _id: orderId,
                restaurantOrders: {
                    $elemMatch: {
                        _id: restaurantOrderId,
                        deliveryPartner: null,
                        status: { $in: ['preparing', 'ready'] },
                    },
                },
            },
            {
                $set: {
                    'restaurantOrders.$.deliveryPartner': rider._id,
                    'restaurantOrders.$.status': 'assigned',
                },
                $push: {
                    'restaurantOrders.$.statusHistory': {
                        status: 'assigned',
                        updatedAt: new Date(),
                    },
                },
            },
            { new: true }
        )
            .populate('restaurantOrders.restaurant', 'restaurantName address location')
            .populate('user', 'fullName mobile');

        // STEP 3: If claim failed (another rider beat them to it), release the rider lock
        if (!updatedOrder) {
            await DeliveryBoy.findByIdAndUpdate(lockedRiderId, {
                $set: {
                    availabilityStatus: 'available',
                    activeOrder: null,
                    activeRestaurantOrderId: null,
                },
            });
            lockedRiderId = null;

            return res.status(409).json({
                success: false,
                message: 'Order was already accepted by another rider or is not ready for pickup.',
            });
        }

        orderClaimed = true;

        const claimedSubOrder = updatedOrder.restaurantOrders.id(restaurantOrderId);

        // STEP 4: Emit real-time Socket.io events (wrapped so socket errors never fail the HTTP response)
        try {
            const io = getIO();
            const offerRoom = `offer:${restaurantOrderId}`;

            // 1. Notify customer + restaurant in the delivery tracking room
            io.to(`delivery:${restaurantOrderId}`).emit('rider_assigned', {
                orderId: updatedOrder._id,
                restaurantOrderId,
                status: 'assigned',
                rider: {
                    id: rider._id,
                    userId,
                    vehicleType: rider.vehicleType,
                    vehicleNumber: rider.vehicleNumber,
                    currentLocation: rider.currentLocation,
                },
                assignedAt: new Date(),
            });

            // 2. Dismiss the offer popup for all other nearby riders and clean up the offer room
            io.to(offerRoom).emit('order_offer_closed', {
                orderId: updatedOrder._id,
                restaurantOrderId,
                reason: 'assigned',
            });
            io.in(offerRoom).socketsLeave(offerRoom);
        } catch (socketError) {
            console.error('Socket emit failed in acceptDeliveryOrder:', socketError.message);
        }

        return res.status(200).json({
            success: true,
            message: 'Order accepted successfully.',
            data: {
                orderId: updatedOrder._id,
                restaurantOrder: claimedSubOrder,
                customer: updatedOrder.user,
                deliveryAddress: updatedOrder.deliveryAddress,
            },
        });
    } catch (error) {
        // Safety net: if an unexpected crash happened after locking the rider, free them
        if (lockedRiderId && !orderClaimed) {
            await DeliveryBoy.findByIdAndUpdate(lockedRiderId, {
                $set: {
                    availabilityStatus: 'available',
                    activeOrder: null,
                    activeRestaurantOrderId: null,
                },
            }).catch((rollbackErr) => console.error('Rider rollback failed:', rollbackErr));
        }

        console.error('Error in acceptDeliveryOrder:', error);
        return res.status(500).json({
            success: false,
            message: 'Internal server error while accepting delivery order.',
        });
    }
};

const getActiveDelivery = async (req, res) => {
    try {
        const userId = req.user?._id;
        if (!userId) {
            return res.status(401).json({
                success: false,
                message: 'Unauthorized. Please log in first.',
            });
        }

        // 1. Fetch the logged-in rider's active assignment pointers
        const deliveryBoy = await DeliveryBoy.findOne({ user: userId })
            .select('_id availabilityStatus activeOrder activeRestaurantOrderId currentLocation')
            .lean();

        if (!deliveryBoy) {
            return res.status(404).json({
                success: false,
                message: 'Delivery boy profile not found. Please register first.',
            });
        }

        // 2. If the rider is currently free or offline, return a clean empty state
        if (!deliveryBoy.activeOrder || !deliveryBoy.activeRestaurantOrderId) {
            return res.status(200).json({
                success: true,
                message: 'No active delivery at the moment.',
                data: null,
            });
        }

        // 3. Fetch the order with whitelisted customer, restaurant, and item fields
        const order = await Order.findById(deliveryBoy.activeOrder)
            .select('user deliveryAddress paymentMethod paymentStatus restaurantOrders createdAt')
            .populate('user', 'fullName mobile')
            .populate('restaurantOrders.restaurant', 'restaurantName restaurantImage address location')
            .populate('restaurantOrders.items.foodItem', 'foodName foodImage foodPrice')
            .lean();

        if (!order) {
            return res.status(404).json({
                success: false,
                message: 'Active order record not found.',
            });
        }

        // 4. Extract ONLY the restaurant sub-order assigned to this rider
        const activeSubOrder = order.restaurantOrders.find(
            (subOrder) =>
                subOrder._id.toString() === deliveryBoy.activeRestaurantOrderId.toString()
        );

        if (
            !activeSubOrder ||
            activeSubOrder.deliveryPartner?.toString() !== deliveryBoy._id.toString()
        ) {
            return res.status(404).json({
                success: false,
                message: 'Assigned restaurant order not found for this rider.',
            });
        }

        // Never expose OTP fields to the delivery boy
        const { deliveryOtp, deliveryOtpHash, deliveryOtpExpiresAt, ...safeSubOrder } =
            activeSubOrder;

        return res.status(200).json({
            success: true,
            message: 'Active delivery fetched successfully.',
            data: {
                orderId: order._id,
                restaurantOrderId: safeSubOrder._id,
                status: safeSubOrder.status,
                statusHistory: safeSubOrder.statusHistory,
                paymentMethod: order.paymentMethod,
                paymentStatus: order.paymentStatus,
                subtotal: safeSubOrder.subtotal,
                items: safeSubOrder.items,
                pickup: safeSubOrder.restaurant, // restaurantName, address, location [lng, lat]
                dropoff: {
                    customer: order.user, // fullName, mobile
                    address: order.deliveryAddress, // address text + GeoJSON coordinates [lng, lat]
                },
                riderLocation: deliveryBoy.currentLocation,
                createdAt: order.createdAt,
            },
        });
    } catch (error) {
        console.error('Error in getActiveDelivery:', error);
        return res.status(500).json({
            success: false,
            message: 'Internal server error while fetching active delivery.',
        });
    }
};

const updateDeliveryStatus = async (req, res) => {
    try {
        const userId = req.user?._id;
        if (!userId) {
            return res.status(401).json({
                success: false,
                message: 'Unauthorized. Please log in first.',
            });
        }

        const rawStatus = req.body?.status;
        const nextStatus = typeof rawStatus === 'string' ? rawStatus.trim().toLowerCase() : '';

        if (!nextStatus) {
            return res.status(400).json({
                success: false,
                message: 'Next delivery status is required.',
            });
        }

        // Hard block: never allow skipping OTP verification
        if (nextStatus === 'delivered') {
            return res.status(400).json({
                success: false,
                message: 'Cannot mark order delivered here. Use the complete delivery endpoint with customer OTP.',
            });
        }

        const requiredCurrentStatus = REQUIRED_PREVIOUS_STATUS[nextStatus];
        if (!requiredCurrentStatus) {
            return res.status(400).json({
                success: false,
                message: `Invalid status. Allowed values: ${Object.keys(REQUIRED_PREVIOUS_STATUS).join(', ')}.`,
            });
        }

        // 1. Fetch logged-in rider's active assignment pointers
        const deliveryBoy = await DeliveryBoy.findOne({ user: userId })
            .select('_id activeOrder activeRestaurantOrderId')
            .lean();

        if (!deliveryBoy) {
            return res.status(404).json({
                success: false,
                message: 'Delivery boy profile not found. Please register first.',
            });
        }

        if (!deliveryBoy.activeOrder || !deliveryBoy.activeRestaurantOrderId) {
            return res.status(400).json({
                success: false,
                message: 'You do not have any active delivery to update.',
            });
        }

        // 2. Atomically advance status ONLY if current status matches requiredCurrentStatus
        const now = new Date();
        const updatedOrder = await Order.findOneAndUpdate(
            {
                _id: deliveryBoy.activeOrder,
                restaurantOrders: {
                    $elemMatch: {
                        _id: deliveryBoy.activeRestaurantOrderId,
                        deliveryPartner: deliveryBoy._id,
                        status: requiredCurrentStatus,
                    },
                },
            },
            {
                $set: {
                    'restaurantOrders.$.status': nextStatus,
                },
                $push: {
                    'restaurantOrders.$.statusHistory': {
                        status: nextStatus,
                        updatedAt: now,
                    },
                },
            },
            { new: true, runValidators: true }
        );

        // 3. If atomic update didn't match, inspect why and return a precise error
        if (!updatedOrder) {
            const order = await Order.findById(deliveryBoy.activeOrder)
                .select('restaurantOrders')
                .lean();

            const subOrder = order?.restaurantOrders?.find(
                (item) => item._id.toString() === deliveryBoy.activeRestaurantOrderId.toString()
            );

            if (!subOrder || subOrder.deliveryPartner?.toString() !== deliveryBoy._id.toString()) {
                return res.status(404).json({
                    success: false,
                    message: 'Active restaurant order not found for this rider.',
                });
            }

            return res.status(409).json({
                success: false,
                message: `Invalid transition from '${subOrder.status}' to '${nextStatus}'. Expected next status: '${NEXT_EXPECTED_STATUS[subOrder.status] || 'none'}'.`,
            });
        }

        const updatedSubOrder = updatedOrder.restaurantOrders.id(
            deliveryBoy.activeRestaurantOrderId
        );

        // 4. Emit real-time status update to the delivery tracking room
        try {
            const io = getIO();
            io.to(`delivery:${updatedSubOrder._id}`).emit('delivery_status_updated', {
                orderId: updatedOrder._id,
                restaurantOrderId: updatedSubOrder._id,
                status: updatedSubOrder.status,
                message: STATUS_MESSAGES[nextStatus],
                updatedAt: now,
            });
        } catch (socketError) {
            console.error('Socket emit failed in updateDeliveryStatus:', socketError.message);
        }

        return res.status(200).json({
            success: true,
            message: STATUS_MESSAGES[nextStatus],
            data: {
                orderId: updatedOrder._id,
                restaurantOrderId: updatedSubOrder._id,
                status: updatedSubOrder.status,
                statusHistory: updatedSubOrder.statusHistory,
            },
        });
    } catch (error) {
        console.error('Error in updateDeliveryStatus:', error);

        if (error.name === 'ValidationError') {
            return res.status(400).json({
                success: false,
                message: error.message,
            });
        }

        return res.status(500).json({
            success: false,
            message: 'Internal server error while updating delivery status.',
        });
    }
};

const completeDelivery = async (req, res) => {
    try {
        const userId = req.user?._id;
        if (!userId) {
            return res.status(401).json({
                success: false,
                message: 'Unauthorized. Please log in first.',
            });
        }

        const rawOtp = req.body?.otp;
        const otp =
            rawOtp !== undefined && rawOtp !== null ? String(rawOtp).trim() : '';

        if (!otp) {
            return res.status(400).json({
                success: false,
                message: 'Customer delivery OTP is required.',
            });
        }

        // 1. Fetch logged-in rider's active assignment pointers
        const deliveryBoy = await DeliveryBoy.findOne({ user: userId })
            .select('_id activeOrder activeRestaurantOrderId')
            .lean();

        if (!deliveryBoy) {
            return res.status(404).json({
                success: false,
                message: 'Delivery boy profile not found. Please register first.',
            });
        }

        if (!deliveryBoy.activeOrder || !deliveryBoy.activeRestaurantOrderId) {
            return res.status(400).json({
                success: false,
                message: 'You do not have an active delivery to complete.',
            });
        }

        // 2. Fetch order + explicitly select the OTP hash (in case select: false is set in order.model.js)
        const order = await Order.findById(deliveryBoy.activeOrder)
            .select('+restaurantOrders.deliveryOtpHash')
            .lean();

        if (!order) {
            return res.status(404).json({
                success: false,
                message: 'Active order not found.',
            });
        }

        const activeSubOrder = order.restaurantOrders.find(
            (item) =>
                item._id.toString() === deliveryBoy.activeRestaurantOrderId.toString()
        );

        if (
            !activeSubOrder ||
            activeSubOrder.deliveryPartner?.toString() !== deliveryBoy._id.toString()
        ) {
            return res.status(404).json({
                success: false,
                message: 'Assigned restaurant order not found for this rider.',
            });
        }

        // 3. Enforce state machine precondition
        if (activeSubOrder.status !== 'reached_customer') {
            return res.status(409).json({
                success: false,
                message: `Cannot complete delivery from '${activeSubOrder.status}'. Mark status as 'reached_customer' first.`,
            });
        }

        // 4. Verify OTP expiration (if set) and SHA-256 hash
        if (
            activeSubOrder.deliveryOtpExpiresAt &&
            new Date(activeSubOrder.deliveryOtpExpiresAt) < new Date()
        ) {
            return res.status(400).json({
                success: false,
                message: 'Delivery OTP has expired. Ask the customer to regenerate it.',
            });
        }

        const isOtpValid = verifyHashedOtp(otp, activeSubOrder.deliveryOtpHash);
        if (!isOtpValid) {
            return res.status(400).json({
                success: false,
                message: 'Invalid delivery OTP.',
            });
        }

        // 5. Atomically mark sub-order delivered (blocks double-tap double payout)
        const now = new Date();
        const updatedOrder = await Order.findOneAndUpdate(
            {
                _id: deliveryBoy.activeOrder,
                restaurantOrders: {
                    $elemMatch: {
                        _id: deliveryBoy.activeRestaurantOrderId,
                        deliveryPartner: deliveryBoy._id,
                        status: 'reached_customer',
                    },
                },
            },
            {
                $set: {
                    'restaurantOrders.$.status': 'delivered',
                    'restaurantOrders.$.deliveredAt': now,
                    'restaurantOrders.$.deliveryOtpHash': null,
                    'restaurantOrders.$.deliveryOtpExpiresAt': null,
                },
                $push: {
                    'restaurantOrders.$.statusHistory': {
                        status: 'delivered',
                        updatedAt: now,
                    },
                },
            },
            { new: true, runValidators: true }
        );

        if (!updatedOrder) {
            return res.status(409).json({
                success: false,
                message: 'This delivery was already completed or modified.',
            });
        }

        // 6. If every sub-order in this Order is now delivered/cancelled, update parent order status
        const allSubOrdersFinished = updatedOrder.restaurantOrders.every((sub) =>
            ['delivered', 'cancelled'].includes(sub.status)
        );
        const anyDelivered = updatedOrder.restaurantOrders.some(
            (sub) => sub.status === 'delivered'
        );
        const orderCompleted = allSubOrdersFinished && anyDelivered;

        if (orderCompleted) {
            const parentUpdates = { status: 'delivered' };
            if (
                updatedOrder.paymentMethod === 'cod' &&
                updatedOrder.paymentStatus !== 'paid'
            ) {
                parentUpdates.paymentStatus = 'paid';
            }

            await Order.findByIdAndUpdate(updatedOrder._id, { $set: parentUpdates });
        }

        // 7. Free the rider and credit delivery earnings
        const payout =
            typeof activeSubOrder.deliveryFee === 'number'
                ? activeSubOrder.deliveryFee
                : DEFAULT_DELIVERY_FEE;

        const updatedRider = await DeliveryBoy.findByIdAndUpdate(
            deliveryBoy._id,
            {
                $set: {
                    availabilityStatus: 'available',
                    activeOrder: null,
                    activeRestaurantOrderId: null,
                },
                $inc: {
                    totalDeliveries: 1,
                    totalEarnings: payout,
                },
            },
            {
                new: true,
                select: 'availabilityStatus totalDeliveries totalEarnings',
            }
        ).lean();

        // 8. Emit real-time completion event and close out the tracking room
        try {
            const io = getIO();
            const room = `delivery:${deliveryBoy.activeRestaurantOrderId}`;

            io.to(room).emit('delivery_completed', {
                orderId: updatedOrder._id,
                restaurantOrderId: deliveryBoy.activeRestaurantOrderId,
                status: 'delivered',
                deliveredAt: now,
                orderCompleted,
            });

            // Disconnect all sockets from this delivery room after notifying them
            io.in(room).socketsLeave(room);
        } catch (socketError) {
            console.error('Socket emit failed in completeDelivery:', socketError.message);
        }

        return res.status(200).json({
            success: true,
            message: 'Order delivered successfully.',
            data: {
                orderId: updatedOrder._id,
                restaurantOrderId: deliveryBoy.activeRestaurantOrderId,
                deliveredAt: now,
                earningsAdded: payout,
                rider: updatedRider,
            },
        });
    } catch (error) {
        console.error('Error in completeDelivery:', error);
        return res.status(500).json({
            success: false,
            message: 'Internal server error while completing delivery.',
        });
    }
};

const getDeliveryHistory = async (req, res) => {
    try {
        const userId = req.user?._id;
        if (!userId) {
            return res.status(401).json({
                success: false,
                message: 'Unauthorized. Please log in first.',
            });
        }

        const deliveryBoy = await DeliveryBoy.findOne({ user: userId })
            .select('_id totalDeliveries totalEarnings')
            .lean();

        if (!deliveryBoy) {
            return res.status(404).json({
                success: false,
                message: 'Delivery boy profile not found. Please register first.',
            });
        }

        const { page, limit, skip } = parsePagination(req.query);

        // Optional filter: ?status=delivered or ?status=cancelled
        let statusFilter = ALLOWED_HISTORY_STATUSES;
        if (req.query?.status) {
            const requestedStatus = String(req.query.status).trim().toLowerCase();
            if (!ALLOWED_HISTORY_STATUSES.includes(requestedStatus)) {
                return res.status(400).json({
                    success: false,
                    message: `Invalid status filter. Allowed values: ${ALLOWED_HISTORY_STATUSES.join(', ')}.`,
                });
            }
            statusFilter = [requestedStatus];
        }

        const [result] = await Order.aggregate([
            // 1. Pre-filter parent Orders before unwinding (lets MongoDB use an index)
            {
                $match: {
                    restaurantOrders: {
                        $elemMatch: {
                            deliveryPartner: deliveryBoy._id,
                            status: { $in: statusFilter },
                        },
                    },
                },
            },
            // 2. Flatten restaurantOrders so each delivery becomes one paginated row
            { $unwind: '$restaurantOrders' },
            // 3. Drop sub-orders inside the same Order that belonged to other riders
            {
                $match: {
                    'restaurantOrders.deliveryPartner': deliveryBoy._id,
                    'restaurantOrders.status': { $in: statusFilter },
                },
            },
            // 4. Sort newest completed deliveries first
            {
                $sort: {
                    'restaurantOrders.deliveredAt': -1,
                    createdAt: -1,
                },
            },
            // 5. Return total count + paginated page in one DB round trip
            {
                $facet: {
                    metadata: [{ $count: 'total' }],
                    deliveries: [
                        { $skip: skip },
                        { $limit: limit },
                        {
                            $lookup: {
                                from: 'restaurants', // Mongoose default collection name for 'Restaurant'
                                localField: 'restaurantOrders.restaurant',
                                foreignField: '_id',
                                as: 'restaurantDoc',
                                pipeline: [{ $project: { restaurantName: 1, address: 1 } }],
                            },
                        },
                        {
                            $project: {
                                _id: 0,
                                orderId: '$_id',
                                restaurantOrderId: '$restaurantOrders._id',
                                status: '$restaurantOrders.status',
                                subtotal: '$restaurantOrders.subtotal',
                                deliveryFee: {
                                    $ifNull: ['$restaurantOrders.deliveryFee', DEFAULT_DELIVERY_FEE],
                                },
                                itemCount: {
                                    $size: { $ifNull: ['$restaurantOrders.items', []] },
                                },
                                paymentMethod: 1,
                                paymentStatus: 1,
                                restaurant: { $arrayElemAt: ['$restaurantDoc', 0] },
                                deliveryAddress: 1,
                                deliveredAt: '$restaurantOrders.deliveredAt',
                                orderCreatedAt: '$createdAt',
                            },
                        },
                    ],
                },
            },
        ]);

        const totalItems = result?.metadata?.[0]?.total || 0;
        const deliveries = result?.deliveries || [];
        const totalPages = Math.ceil(totalItems / limit);

        return res.status(200).json({
            success: true,
            message: 'Delivery history fetched successfully.',
            data: {
                summary: {
                    totalDeliveries: deliveryBoy.totalDeliveries,
                    totalEarnings: deliveryBoy.totalEarnings,
                },
                pagination: {
                    page,
                    limit,
                    totalItems,
                    totalPages,
                    hasNextPage: page < totalPages,
                    hasPrevPage: page > 1,
                },
                deliveries,
            },
        });
    } catch (error) {
        console.error('Error in getDeliveryHistory:', error);
        return res.status(500).json({
            success: false,
            message: 'Internal server error while fetching delivery history.',
        });
    }
};

export {
    registerDeliveryBoy,
    getDeliveryBoyProfile,
    toggleAvailability,
    updateLocation,
    acceptDeliveryOrder,
    getActiveDelivery,
    updateDeliveryStatus,
    completeDelivery,
    getDeliveryHistory
}

