# Tomato Live — Food Delivery & Dispatch Backend

A backend system for a multi-restaurant food delivery platform, featuring asynchronous delivery partner assignment, real-time order tracking, and location updates.

Built with Node.js, Express, MongoDB, Redis, BullMQ and Socket.IO.

## Key Features

- **Authentication & Authorization:** JWT-based authentication and role-based access for customers, restaurant owners and delivery partners.
- **Restaurant Management:** Create, update, delete and retrieve restaurants.
- **Food Management:** Add, update, delete and retrieve restaurant food items.
- **Multi-Restaurant Orders:** Support orders containing items from multiple restaurants.
- **Asynchronous Dispatch:** BullMQ-based background processing for delivery partner assignment.
- **Nearest Rider Assignment:** Find eligible delivery partners based on location and availability.
- **Offer-Based Assignment:** Delivery partners can accept delivery offers.
- **Real-Time Tracking:** Socket.IO-powered rider location updates.
- **Redis Integration:** Queue processing and background job coordination.
- **Dockerized Deployment:** Separate API, worker and Redis containers.

## Tech Stack

| Technology | Purpose |
|---|---|
| Node.js | Backend runtime |
| Express.js | REST API |
| MongoDB | Database |
| Mongoose | ODM |
| Redis | Queue infrastructure |
| BullMQ | Background job processing |
| Socket.IO | Real-time communication |
| JWT | Authentication |
| Cloudinary | Image storage |
| Docker | Containerization |

## Architecture

```mermaid
flowchart TD
    Client[Customer / Restaurant / Rider]
    API[Express API + Socket.IO]
    DB[(MongoDB)]
    Redis[(Redis)]
    Queue[BullMQ Dispatch Queue]
    Worker[Dispatch Worker]
    Offers[Delivery Offers]
    Rider[Available Delivery Partner]

    Client --> API
    API --> DB
    API --> Redis
    API --> Queue
    Queue --> Redis
    Redis --> Worker
    Worker --> DB
    Worker --> Offers
    Offers --> Rider
    Rider --> API
    API --> Client
```

### Order Dispatch Flow

1. Customer creates an order.
2. The order is stored in MongoDB.
3. Dispatch is queued asynchronously after all restaurant suborders are confirmed.
4. For online payments, dispatch waits until payment is marked as paid.
5. The BullMQ worker processes the dispatch job.
6. The system searches for an eligible nearby delivery partner.
7. A delivery offer is created.
8. The delivery partner accepts the offer.
9. The rider is assigned to the order.
10. Socket.IO provides live tracking updates.

## Project Structure

```text
backend/
│
├── src/
│   ├── config/
│   │   ├── db.js
│   │   ├── redis.js
│   │   └── socket.js
│   │
│   ├── controllers/
│   ├── middleware/
│   ├── models/
│   ├── queues/
│   │   └── dispatch.queue.js
│   ├── routes/
│   ├── scripts/
│   ├── services/
│   ├── socket/
│   ├── utils/
│   └── workers/
│       └── dispatch.worker.js
│
├── public/
├── Dockerfile
├── docker-compose.yml
├── .dockerignore
├── index.js
├── worker.js
├── package.json
└── README.md
```

## Local Installation

### Prerequisites

- Node.js
- MongoDB
- Redis
- npm

### 1. Clone the repository

```bash
git clone https://github.com/BOBDE07/Tomato-Food-Delivery.git
cd Tomato-Food-Delivery/backend
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables

Create a `.env` file in the backend directory.

Add the environment variables required by your application:

```env
PORT=4000

# MongoDB connection string
# Use the exact variable name expected by src/config/db.js
YOUR_MONGODB_ENV_KEY=your_mongodb_connection_string

# Redis
REDIS_URL=redis://127.0.0.1:6379

# JWT
JWT_SECRET_KEY=your_jwt_secret

# Add your Cloudinary and email configuration
# using the variable names expected by your source code.
```

Never commit your actual `.env` file.

### 4. Start the API

```bash
npm run dev
```

### 5. Start the dispatch worker

Open another terminal:

```bash
npm run worker
```

## 🐳 Docker Setup

Docker Compose runs the API, background worker and Redis independently.

### Build and start containers

```bash
docker compose up --build -d
```

### Check container status

```bash
docker compose ps
```

### View API logs

```bash
docker compose logs -f api
```

### View worker logs

```bash
docker compose logs -f worker
```

### Stop containers

```bash
docker compose down
```

Redis data is persisted through a Docker volume.

**Services:**

| Service | Description | Port |
|---|---|---|
| API | Express + Socket.IO | 4000 |
| Worker | BullMQ dispatch processor | Internal |
| Redis | Queue infrastructure | Internal |

MongoDB must be accessible to both containers through the configured connection string.

## API Documentation

Base URL:

```text
http://localhost:4000
```

### Authentication — `/api/auth`

| Method | Endpoint | Description |
|---|---|---|
| POST | `/register` | Register a user |
| POST | `/login` | Login |
| POST | `/logout` | Logout |
| POST | `/send-otp` | Send OTP |
| POST | `/verify-otp` | Verify OTP |
| POST | `/reset-password` | Reset password |

### User — `/api/user`

| Method | Endpoint | Description |
|---|---|---|
| GET | `/current-user` | Get logged-in user |

### Restaurant — `/api/restaurant`

| Method | Endpoint | Description |
|---|---|---|
| POST | `/create` | Create restaurant |
| PUT | `/edit/:_id` | Update restaurant |
| GET | `/:_id` | Get restaurant |
| GET | `/city/:city` | Get restaurants by city |
| DELETE | `/delete/:_id` | Delete restaurant |

### Food Items — `/api/foodItem`

| Method | Endpoint | Description |
|---|---|---|
| POST | `/:restaurantId/food-items` | Add food item |
| GET | `/:restaurantId/food-items` | Get food items |
| PATCH | `/:restaurantId/food-items/:foodItemId` | Update food item |
| DELETE | `/:restaurantId/food-items/:foodItemId` | Delete food item |

### Orders — `/api/order`

| Method | Endpoint | Description |
|---|---|---|
| POST | `/` | Create order |
| GET | `/my-orders` | Get customer orders |
| GET | `/:orderId` | Get order by ID |
| GET | `/:orderId/track` | Get order tracking status |
| PATCH | `/:orderId/cancel` | Cancel order |
| GET | `/restaurant/:restaurantId` | Get restaurant active orders |
| GET | `/restaurant/:restaurantId/history` | Get restaurant order history |
| PATCH | `/:orderId/restaurant-orders/:restaurantOrderId/status` | Update restaurant order status |

### Delivery Partner — `/api/deliveryBoy`

| Method | Endpoint | Description |
|---|---|---|
| POST | `/profile` | Create delivery partner profile |
| GET | `/profile` | Get profile |
| PATCH | `/profile` | Update profile |
| PATCH | `/availability` | Update availability |
| PATCH | `/location` | Update location |
| GET | `/orders` | Get assigned orders |
| POST | `/offers/:offerId/accept` | Accept delivery offer |

Most customer, restaurant-owner and delivery-partner routes require authentication and role authorization.

## Real-Time Tracking

Socket.IO provides real-time communication between the backend and connected clients.

The tracking flow:

1. Client establishes a Socket.IO connection using its JWT.
2. Authorized customer or delivery partner joins the relevant order tracking room.
3. Rider location updates are broadcast to that room.
4. Customers receive location updates without repeatedly polling the API.

Example location event:

```json
{
  "orderId": "ORDER_ID",
  "deliveryBoyId": "DELIVERY_BOY_ID",
  "location": {
    "latitude": 21.1702,
    "longitude": 72.8777
  }
}
```

Event name:

```text
rider:location:update
```

## Testing

The project includes scripts for testing Redis, dispatch queues and Socket.IO.

```bash
node src/scripts/testRedis.js
node src/scripts/testDispatchQueue.js
node src/scripts/testSocket.js
```

API endpoints can also be tested using Postman with the appropriate authentication tokens and request bodies.

## Security

- JWT authentication
- Role-based access control
- Password hashing
- OTP-based password reset
- Protected restaurant-owner operations
- Delivery partner verification
- Atomic assignment operations to prevent duplicate rider assignment
- Environment-based secret configuration

## Author

**Nikhil Bobde**

GitHub: [BOBDE07](https://github.com/BOBDE07)

---

*Tomato Live — Building reliable, asynchronous food delivery infrastructure.*