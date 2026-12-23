import { Router } from 'express';
import { isAuth, authorizeRoles } from '../middlewares/auth.middleware.js';
import {
  registerDeliveryBoy,
  getDeliveryBoyProfile,
  toggleAvailability,
  updateLocation,
  acceptDeliveryOrder,
  getActiveDelivery,
  updateDeliveryStatus,
  completeDelivery,
  getDeliveryHistory,
} from '../controllers/deliveryBoy.controller.js';

const deliveryBoyRouter = Router();

// Protect every route in this file: must be logged in AND have the delivery boy role
// Match the exact role string used in your user.model.js enum (e.g., 'deliveryBoy' vs 'delivery_boy')
deliveryBoyRouter.use(isAuth, authorizeRoles('deliveryBoy'));

// Rider onboarding & profile
deliveryBoyRouter.post('/register', registerDeliveryBoy);
deliveryBoyRouter.get('/profile', getDeliveryBoyProfile);

// Live status & GPS pings
deliveryBoyRouter.patch('/availability', toggleAvailability);
deliveryBoyRouter.patch('/location', updateLocation);

// Order acceptance & active delivery lifecycle
deliveryBoyRouter.post('/orders/:orderId/:restaurantOrderId/accept', acceptDeliveryOrder);
deliveryBoyRouter.get('/active-order', getActiveDelivery);
deliveryBoyRouter.patch('/active-order/status', updateDeliveryStatus);
deliveryBoyRouter.post('/active-order/complete', completeDelivery);

// Completed deliveries & earnings history
deliveryBoyRouter.get('/history', getDeliveryHistory);

export default deliveryBoyRouter;