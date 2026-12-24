import mongoose from 'mongoose';
import {Order} from '../models/order.model.js';
import {DeliveryBoy} from '../models/deliveryBoy.model.js';

export const verifyOrderParticipant = async ({userId, userRole, orderId, restaurantOrderId }) => {
    if (!userId || !mongoose.Types.ObjectId.isValid(restaurantOrderId)) {
        return { allowed: false, status: 400, reason: 'Invalid restaurantOrderId' };
    }

    if (orderId && !mongoose.Types.ObjectId.isValid(orderId)) {
        return { allowed: false, status: 400, reason: 'Invalid orderId' };
    }

    const order = orderId
        ? await Order.findById(orderId).select('user restaurantOrders')
        : await Order.findOne({ 'restaurantOrders._id': restaurantOrderId }).select(
            'user restaurantOrders'
        );

    if (!order) {
        return { allowed: false, status: 404, reason: 'Order not found' };
    }

    const subOrder = order.restaurantOrders.id(restaurantOrderId);
    if (!subOrder) {
        return { allowed: false, status: 404, reason: 'Restaurant order not found' };
    }

    const uid = userId.toString();

    const isCustomer = order.user?.toString() === uid;

    const isOwner =
        userRole === 'owner' &&
        Boolean(subOrder.owner && subOrder.owner.toString() === uid);

    // deliveryPartner stores the DeliveryBoy document _id, not the User _id
    let isAssignedRider = false;
    if (userRole === 'deliveryBoy' && subOrder.deliveryPartner) {
        const riderProfile = await DeliveryBoy.findOne({ user: userId })
            .select('_id')
            .lean();
        isAssignedRider = Boolean(
            riderProfile &&
            subOrder.deliveryPartner.toString() === riderProfile._id.toString()
        );
    }

    if (!isCustomer && !isOwner && !isAssignedRider) {
        return {
            allowed: false,
            status: 403,
            reason: 'Not authorized for this order',
        };
    }

    return { allowed: true, order, subOrder };
};