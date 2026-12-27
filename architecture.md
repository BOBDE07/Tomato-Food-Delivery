# Tomato Food Delivery — Backend Architecture

> **Source of Truth Notice:** This document reflects the actual implementation currently present under `backend/` in this repository. Features that are incomplete or absent are explicitly marked as **Partial** or **Not Implemented**. No existing source files were modified while producing this documentation.

---

## 1. Project Overview

**Tomato Food Delivery** (`Tomato Live`) is a multi-restaurant food delivery backend built with Node.js (ES Modules), Express.js 5, MongoDB (Mongoose), Redis, BullMQ, and Socket.IO.

### Main Backend Responsibilities
- **Identity & Access Management:** User registration, login (by email or mobile number), logout, JWT issuance (HTTP-only cookie + Bearer token support), role-based authorization (`user`, `owner`, `deliveryBoy`), and email OTP-based password reset.
- **Restaurant & Menu Management:** CRUD operations (with soft deletion for restaurants) and image uploads backed by Multer and Cloudinary. Public discovery endpoints support city-based pagination and menu filtering/sorting.
- **Multi-Restaurant Order Management:** Customers place orders containing items from one or more restaurants. Orders enforce `Idempotency-Key` deduplication with request hashing, compute prices server-side in integer paise, split items into embedded `restaurantOrders` subdocuments, and coordinate owner status transitions.
- **Asynchronous Delivery Dispatch:** Once all restaurant suborders are `confirmed` (and `paymentStatus === "paid"` for `ONLINE` orders), an order is atomically claimed in MongoDB and enqueued into a BullMQ queue (`order-dispatch`) backed by Redis. A separate worker process searches for nearby verified riders, creates timed `DeliveryOffer` records, and schedules offer-expiry checks.
- **Delivery Partner Operations:** Vehicle profile management, availability toggles (`available` / `offline` gated by verification and GPS freshness), GPS location updates, assigned order history, and atomic offer acceptance with duplicate-assignment prevention.
- **Real-Time Order Tracking:** Socket.IO authenticates clients via JWT, manages per-order tracking rooms (`order:<orderId>`), and pushes live `rider:location:update` events whenever an assigned rider calls `PATCH /api/deliveryBoy/location`.
- **Containerized Multi-Process Runtime:** Docker Compose runs the REST API/Socket.IO server (`api`), BullMQ background processor (`worker`), and Redis (`redis`) as separate containers.

---

## 2. Technology Stack

Based on [package.json](file:///c:/Users/bobde/Desktop/tomato%20food%20delivery/backend/package.json) and repository config files:

| Technology | Version | Role in Backend | Actual Usage Status |
|---|---|---|---|
| **Node.js** | `22-alpine` (Docker) | JavaScript runtime (`"type": "module"`) | Active |
| **Express.js** | `^5.3.0` | REST API routing, JSON/cookie middleware, HTTP server | Active |
| **MongoDB / Mongoose** | `^9.13.6` | Primary database, schemas, validation, `2dsphere` geo indexes, transactions | Active (external via `MONGODB_URI`) |
| **Redis / ioredis** | `^6.2.0` (`redis:7-alpine` in Docker) | Backing store for BullMQ dispatch queues and job scheduling | Active |
| **BullMQ** | `^6.9.0` | Async job queue (`order-dispatch`) and delayed offer-expiry worker | Active |
| **Socket.IO** | `^4.8.4` | Real-time tracking rooms and rider location push broadcasts | Active (`src/config/socket.js`) |
| **JWT (`jsonwebtoken`)** | `^9.0.3` | Stateless HS256 auth tokens (default `30d` expiry) | Active |
| **bcryptjs** | `^3.0.3` | Password hashing (cost factor `12`) via Mongoose pre-save hook | Active |
| **Cloudinary** | `^2.12.0` | Cloud storage for restaurant and food item images | Active |
| **Multer** | `^2.5.0` | Multipart file upload handling to `./public/temp` | Active |
| **Nodemailer** | `^10.6.9` | SMTP email delivery for 6-digit password reset OTPs | Active |
| **cookie / cookie-parser** | `^2.0.2` / `^1.4.7` | Parsing HTTP-only JWT cookies for Express and Socket.IO | Active |
| **dotenv** | `^18.0.10` | Loading `.env` configuration (`import "dotenv/config"`) | Active |
| **Docker / Compose** | — | Multi-container orchestration (`api`, `worker`, `redis`) | Active |
| **helmet** | `^9.0.0` | HTTP security headers | **Installed, Not Used** |
| **zod** | `^4.6.7` | Schema-based request validation | **Installed, Not Used** |
| **redis** (node-redis) | `^6.4.0` | Alternative Redis client (`ioredis` is used instead) | **Installed, Not Used** |
| **socket.io-client** | `^4.8.4` | Manual testing client (`src/scripts/testSocket.js`) | Dev/Script Only |
| **jest / supertest / nodemon** | `^30.5.2` / `^7.3.2` / `^3.1.14` | Test & dev dependencies (`nodemon` used in `npm run dev`; no test suite or `test` script exists) | Partial (`nodemon` only) |

---

## 3. High-Level System Architecture

```mermaid
flowchart TD
    subgraph Clients["Client Actors"]
        Customer["Customer (role: user)"]
        Owner["Restaurant Owner (role: owner)"]
        Rider["Delivery Boy (role: deliveryBoy)"]
    end

    subgraph APIContainer["API Container (backend/index.js)"]
        Express["Express.js REST API (port 4000)"]
        AuthMW["Auth Middleware (isAuth / authorizeRoles)"]
        Multer["Multer Disk Storage (./public/temp)"]
        SocketIO["Socket.IO Server (src/config/socket.js)"]
        DispatchSvc["Dispatch Service (queueOrderForDispatch)"]
    end

    subgraph DataLayer["Data & Messaging Infrastructure"]
        MongoDB[("MongoDB (External via MONGODB_URI)")]
        Redis[("Redis 7 (AOF Enabled)")]
        Queue["BullMQ Queue (order-dispatch)"]
    end

    subgraph WorkerContainer["Worker Container (backend/worker.js)"]
        Worker["Dispatch Worker (src/workers/dispatch.worker.js)"]
    end

    subgraph External["External Services"]
        Cloudinary["Cloudinary (Image Hosting)"]
        SMTP["SMTP Server / Nodemailer (OTP Email)"]
    end

    Customer -->|"HTTP / REST + JWT"| Express
    Owner -->|"HTTP / REST + JWT"| Express
    Rider -->|"HTTP / REST + JWT"| Express

    Customer <-->|"WebSocket / Polling (JWT)"| SocketIO
    Rider <-->|"WebSocket / Polling (JWT)"| SocketIO

    Express --> AuthMW
    AuthMW --> MongoDB
    Express --> Multer
    Multer --> Cloudinary
    Express --> SMTP
    Express --> MongoDB
    Express -->|"Emit rider:location:update"| SocketIO
    Express --> DispatchSvc
    DispatchSvc -->|"Atomic claim"| MongoDB
    DispatchSvc -->|"Enqueue dispatch-order"| Queue
    Queue <--> Redis
    Redis <--> Worker
    Worker -->|"Find riders / Manage offers"| MongoDB
    Worker -->|"Schedule check-offer-expiry & retries"| Queue
```

**Architectural notes grounded in code:**
- `api` and `worker` are **separate OS processes/containers**. The worker does not hold a reference to `io` (`Socket.IO`) and there is no Redis adapter or internal webhook bridging worker events (such as new `DeliveryOffer` creation) to connected delivery partners.
- MongoDB is **not** provisioned in `docker-compose.yml`; both `api` and `worker` connect externally via `MONGODB_URI`.
- `src/socket/index.js` exists in the repository as an unused/legacy Socket.IO implementation (see [Section 8](#8-real-time-order-tracking)).

---

## 4. Backend Folder Structure

```text
tomato food delivery/
├── README.md                              # Project overview & quickstart
└── backend/
    ├── .dockerignore                      # Excludes node_modules, .env, .git, public/temp
    ├── .env                               # Local environment variables (gitignored)
    ├── .gitignore                         # Ignores node_modules, .env, dist, build, coverage
    ├── Dockerfile                         # node:22-alpine production image for API & worker
    ├── docker-compose.yml                 # Orchestrates api, worker, and redis containers
    ├── index.js                           # API & Socket.IO server entry point
    ├── worker.js                          # Standalone BullMQ worker entry point
    ├── package.json                       # ESM project metadata, scripts, dependencies
    ├── public/
    │   └── temp/.gitkeep                  # Temporary upload directory used by Multer
    └── src/
        ├── config/
        │   ├── db.js                      # Mongoose connection helper (MONGODB_URI)
        │   ├── redis.js                   # Shared IORedis connection (maxRetriesPerRequest: null)
        │   └── socket.js                  # ACTIVE Socket.IO server, JWT auth, order rooms
        ├── controllers/
        │   ├── auth.controller.js         # Register, login, logout, OTP send/verify, reset password
        │   ├── user.controller.js         # Fetch authenticated user profile
        │   ├── restaurant.controller.js   # Restaurant CRUD, soft delete, city lookup
        │   ├── foodItems.controller.js    # Food item CRUD, filtering, sorting, pagination
        │   ├── order.controller.js        # Multi-restaurant order creation, tracking, cancel, status
        │   └── deliveryBoy.controller.js  # Profile, availability, GPS location, orders, accept offer
        ├── middleware/
        │   ├── auth.middleware.js         # isAuth (cookie/Bearer JWT) & authorizeRoles RBAC
        │   └── multer.middleware.js       # Disk storage config saving uploads to ./public/temp
        ├── models/
        │   ├── user.model.js              # User accounts, password hashing, SHA-256 OTP methods
        │   ├── restaurant.model.js        # Restaurant profile, owner ref, GeoJSON location
        │   ├── foodItems.model.js         # Menu items, category/type enums, ratings placeholder
        │   ├── order.model.js             # Parent order + embedded restaurantOrders + dispatch state
        │   ├── deliveryBoy.model.js       # Rider profile, verification, availability, GeoJSON GPS
        │   └── deliveryOffer.model.js     # Timed rider dispatch offers with unique compound index
        ├── queues/
        │   └── dispatch.queue.js          # BullMQ Queue ("order-dispatch") + enqueueDispatchJob helper
        ├── routes/
        │   ├── auth.route.js              # /api/auth routes
        │   ├── user.route.js              # /api/user routes
        │   ├── restaurant.route.js        # /api/restaurant routes
        │   ├── foodItems.route.js         # /api/foodItem routes
        │   ├── order.route.js             # /api/order routes
        │   └── deliveryBoy.route.js       # /api/deliveryBoy routes
        ├── scripts/
        │   ├── testRedis.js               # Standalone Redis ping check
        │   ├── testDispatchQueue.js       # Enqueues a synthetic dispatch job to order-dispatch
        │   └── testSocket.js              # Socket.IO client listener for rider:location:update
        ├── services/
        │   ├── dispatch.service.js        # Eligibility check & atomic MongoDB claim before enqueue
        │   └── deliveryBoy.service.js     # UNUSED getNearbyDeliveryBoys geospatial helper
        ├── socket/
        │   └── index.js                   # UNUSED/LEGACY Socket.IO server implementation
        ├── utils/
        │   ├── cloudinary.util.js         # uploadOnCloudinary & deleteFromCloudinary wrappers
        │   ├── orderAccess.util.js        # UNUSED participant guard (imported only by legacy socket)
        │   ├── sendMail.util.js           # Nodemailer SMTP transporter & sendOtp helper
        │   └── token.js                   # HS256 JWT generator (tokenGenerate)
        └── workers/
            └── dispatch.worker.js         # BullMQ Worker processing dispatch-order & check-offer-expiry
```

---

## 5. Authentication and Authorization Flow

Authentication is implemented via [auth.controller.js](file:///c:/Users/bobde/Desktop/tomato%20food%20delivery/backend/src/controllers/auth.controller.js), [auth.middleware.js](file:///c:/Users/bobde/Desktop/tomato%20food%20delivery/backend/src/middleware/auth.middleware.js), [token.js](file:///c:/Users/bobde/Desktop/tomato%20food%20delivery/backend/src/utils/token.js), and [user.model.js](file:///c:/Users/bobde/Desktop/tomato%20food%20delivery/backend/src/models/user.model.js).

### Registration (`POST /api/auth/register`)
1. Validates presence of `fullname`, `email`, `password`, and `mobileNumber`.
2. Normalizes `email` (trim + lowercase) and validates `mobileNumber` (`^\d{10}$`), password length (`>= 6`), and optional `role` against `["user", "owner", "deliveryBoy"]` (defaults to `"user"`).
3. Checks for an existing user matching either `email` or `mobileNumber` (returns `409` on conflict, and handles MongoDB `11000` race condition).
4. Creates the `User` document; the `pre("save")` hook hashes `password` using `bcryptjs.hash(this.password, 12)`.
5. Signs a JWT with `tokenGenerate(user._id)` (`{ userId }`, HS256, expiry `JWT_EXPIRES_IN || "30d"`).
6. Sets cookie `token` (`httpOnly: true`, `sameSite: "strict"`, `secure: process.env.NODE_ENV === "production"`, `maxAge: 30d`, `path: "/"`) and returns `{ success, message, user, token }` (`201`) using `sanitizeUser()` to exclude sensitive fields.

> **Security Note:** Clients can self-assign `role: "owner"` or `role: "deliveryBoy"` during registration without an admin approval step. Delivery partners do, however, start with `isVerified: false` on their `DeliveryBoy` profile.

### Login (`POST /api/auth/login`)
1. Accepts `email` or `mobileNumber` plus `password`.
2. Queries `User.findOne(query).select("+password")` (password has `select: false` in the schema).
3. Verifies via `user.comparePassword(password)` (`bcrypt.compare`).
4. Issues JWT cookie + response body `token` (`200`).

### Logout (`POST /api/auth/logout`)
- Clears the `token` cookie using the same cookie flags (`httpOnly`, `secure`, `sameSite`, `path`). Because JWTs are stateless with no revocation store, Bearer tokens remain valid until expiration.

### OTP-Based Password Reset (`send-otp` → `verify-otp` → `reset-password`)
1. **`POST /api/auth/send-otp`:** Always responds `200` with a generic message to prevent email enumeration. For existing users, `user.createResetOTP()` generates a 6-digit code (`crypto.randomInt(100000, 1000000)`), stores its **SHA-256 hash** in `resetOTP`, sets `otpExpired` to **+10 minutes**, resets `isOtpVerified = false` and `otpAttempts = 0`, and emails the raw OTP via Nodemailer. On SMTP error, OTP state is rolled back and `502` is returned.
2. **`POST /api/auth/verify-otp`:** Loads `+resetOTP +otpExpired +isOtpVerified +otpAttempts`. Enforces expiration and a lockout limit of `MAX_OTP_ATTEMPTS = 5` (`429`). Verifies via `crypto.timingSafeEqual` in `user.verifyResetOTP()`. On success, consumes `resetOTP`, sets `isOtpVerified = true`, resets `otpAttempts = 0`, and extends `otpExpired` by `RESET_WINDOW_MS = 10 min`.
3. **`POST /api/auth/reset-password`:** Requires `isOtpVerified === true` and unexpired `otpExpired`. Updates `user.password` (re-hashed by `pre("save")`), calls `user.clearResetOTP()`, and clears the `token` cookie.

### JWT Verification & RBAC (`src/middleware/auth.middleware.js`)
- **`isAuth`:**
  1. Verifies `process.env.JWT_SECRET_KEY` is configured (`500` if missing).
  2. Extracts token from `req.cookies?.token` first, falling back to `Authorization: Bearer <token>`.
  3. Verifies signature with `jwt.verify` and checks `decoded?.userId`.
  4. Fetches `User.findById(decoded.userId).select("_id role email")` to confirm the account still exists.
  5. Attaches `req.user` and `req.userId`.
- **`authorizeRoles(...allowedRoles)`:** Checks `req.user && allowedRoles.includes(req.user.role)`; otherwise returns `403`.
- **Ownership Checks:** Performed inside controllers (e.g., matching `restaurant.owner` against `req.user._id`, `order.user` against `req.user._id`, and `offer.deliveryBoy` against the authenticated rider's `DeliveryBoy._id`).

---

## 6. Order Management Flow

Order lifecycle logic resides in [order.controller.js](file:///c:/Users/bobde/Desktop/tomato%20food%20delivery/backend/src/controllers/order.controller.js) and [order.model.js](file:///c:/Users/bobde/Desktop/tomato%20food%20delivery/backend/src/models/order.model.js).

### Order Creation (`POST /api/order`)
1. **Authentication & Validation:** Requires `isAuth`. Validates `cartItems` (non-empty array, valid unique ObjectIds, positive safe-integer quantities), `paymentMethod` (`"COD"` or `"ONLINE"`), `deliveryAddress` (`text` + valid GeoJSON `Point` `[longitude, latitude]`), and `Idempotency-Key` header (`1..128` chars).
2. **Idempotency Deduplication:** Computes a deterministic SHA-256 `requestHash` from sorted `{ foodItemId, quantity }` pairs, `paymentMethod`, and `deliveryAddress`. Checks `{ user, idempotencyKey }` (backed by a unique compound index):
   - Matching hash → returns `200` with the existing order.
   - Different hash → returns `409` conflict.
   - Concurrent duplicate race (`error.code === 11000`) → caught and re-queried for the same idempotency resolution.
3. **Server-Side Lookup & Pricing (Multi-Restaurant Grouping):**
   - Fetches all `FoodItem` documents and all referenced `Restaurant` documents in two `$in` queries.
   - Verifies food item availability (`foodItem.isAvailable !== false`).
   - **Known Bug:** Checks `restaurant.isActive === false` and references `restaurant.name`, whereas `restaurant.model.js` defines `isOpen`, `isDeleted`, and `restaurantName`. As a result, closed or soft-deleted restaurants are **not** rejected during order creation.
   - Converts `foodItem.foodPrice` to integer paise (`Math.round(Number(foodItem.foodPrice) * 100)`) — never trusts frontend prices.
   - Groups items by `restaurant._id` into `restaurantOrders[]`, storing snapshots of `name`, `image`, `priceInPaise`, `quantity`, `owner`, and `subTotalInPaise`.
4. **Delivery Fee Calculation:** Flat rule in code:
   - Food subtotal `< 15000` paise (₹150) → `deliveryFeeInPaise = 2500` (₹25)
   - Food subtotal `>= 15000` paise (₹150) → `deliveryFeeInPaise = 0` (Free delivery)
5. **Persistence:** Creates the parent `Order` with `paymentStatus: "pending"`, `orderStatus: "placed"`, `deliveryStatus: "pending"`, `dispatchStatus: "not_started"`. Returns `201`. Dispatch is **not** queued at creation time.

### Multi-Restaurant Order Handling
A single parent `Order` holds an array of `restaurantOrders[]`, one per restaurant represented in the cart. Each suborder tracks its own:
- `restaurant` (`ObjectId` ref `Restaurant`)
- `owner` (`ObjectId` ref `User`)
- `items[]`, `subTotalInPaise`
- `status` (`"placed" | "confirmed" | "preparing" | "ready" | "cancelled"`)
- `statusHistory[]`

Owners see only their own suborders when querying `GET /api/order/restaurant/:restaurantId` (via MongoDB `$filter` projection). A single `deliveryPartner` is assigned at the parent `Order` level for the entire order.

### Restaurant Suborder Status Updates (`PATCH /api/order/:orderId/restaurant-orders/:restaurantOrderId/status`)
Allowed state machine (`ALLOWED_TRANSITIONS`):
- `placed` → `confirmed`, `cancelled`
- `confirmed` → `preparing`, `cancelled`
- `preparing` → `ready`
- `ready` → *(terminal in owner endpoint)*
- `cancelled` → *(terminal)*

Execution flow:
1. Validates owner identity and checks `restaurant.owner === ownerId`.
2. Applies an **atomic conditional `Order.updateOne`** matching `orderStatus: { $ne: "cancelled" }` and `restaurantOrders: { $elemMatch: { _id, owner, status: currentStatus } }` with `arrayFilters` to prevent concurrent double transitions (`409` on mismatch).
3. Reloads the parent order and checks whether **every** suborder has `status === "confirmed"`.
4. If all are confirmed and `orderStatus === "placed"`, atomically promotes parent `orderStatus` to `"confirmed"` and appends a `statusHistory` entry.
5. If all are confirmed, calls `queueOrderForDispatch(orderId)`. Dispatch enqueue errors are logged and surfaced in the response's `dispatch` field without rolling back the restaurant's status update.

> **Known Limitations in Status Handling:**
> - If one restaurant advances from `confirmed` to `preparing` before another restaurant confirms, `allRestaurantsConfirmed` becomes `false` and dispatch will never trigger.
> - There is no endpoint to transition parent `orderStatus` to `out_for_delivery` or `delivered`, nor any endpoint to transition `deliveryStatus` beyond `assigned`.
> - There is no payment confirmation endpoint or webhook to change `ONLINE` orders from `paymentStatus: "pending"` to `"paid"`.

### Order Cancellation (`PATCH /api/order/:orderId/cancel`)
- Only the ordering customer (`order.user === req.user._id`) can cancel.
- Blocks cancellation if already `cancelled` or if `deliveryStatus` is one of `["picked_up", "on_the_way", "reached_customer", "delivered"]`.
- Sets parent `orderStatus = "cancelled"`, `deliveryStatus = "cancelled"`, `cancelledAt`, `cancellationReason` (defaults to `"Cancelled by customer"`), and marks all non-cancelled `restaurantOrders` as `"cancelled"` with `statusHistory` entries.
- **Known Gaps:** Does **not** use an atomic conditional update, does **not** update parent `order.statusHistory`, does **not** set `dispatchStatus = "cancelled"`, does **not** expire/cancel pending `DeliveryOffer` documents, and does **not** release an already-assigned `DeliveryBoy` (`activeOrder`, `availabilityStatus`).

---

## 7. Delivery Dispatch Architecture

The asynchronous dispatch pipeline spans:
- [dispatch.service.js](file:///c:/Users/bobde/Desktop/tomato%20food%20delivery/backend/src/services/dispatch.service.js)
- [dispatch.queue.js](file:///c:/Users/bobde/Desktop/tomato%20food%20delivery/backend/src/queues/dispatch.queue.js)
- [dispatch.worker.js](file:///c:/Users/bobde/Desktop/tomato%20food%20delivery/backend/src/workers/dispatch.worker.js)
- [worker.js](file:///c:/Users/bobde/Desktop/tomato%20food%20delivery/backend/worker.js)
- [deliveryBoy.controller.js](file:///c:/Users/bobde/Desktop/tomato%20food%20delivery/backend/src/controllers/deliveryBoy.controller.js) (`acceptDeliveryOffer`)

### Queue & Redis Configuration
- **Queue name:** `order-dispatch` (`DISPATCH_QUEUE_NAME`)
- **Redis client:** Shared `IORedis` instance from [redis.js](file:///c:/Users/bobde/Desktop/tomato%20food%20delivery/backend/src/config/redis.js) using `REDIS_URL || "redis://127.0.0.1:6379"` and `maxRetriesPerRequest: null` (required by BullMQ).
- **Default job options:**
  - `attempts: 5`
  - `backoff: { type: "exponential", delay: 1000 }`
  - `removeOnComplete: { count: 1000 }`
  - `removeOnFail: { count: 5000 }`
- **Worker concurrency:** `1` (sequential processing per worker process).
- **Job types processed by `dispatchWorker`:**
  1. `dispatch-order` (payload: `{ orderId }`, initial jobId: `dispatch-${orderId}`, retry jobId: `dispatch-${orderId}-retry-${offerId}`)
  2. `check-offer-expiry` (payload: `{ orderId, offerId }`, delayed by `30s`, jobId: `offer-expiry-${offerId}`)

### Eligibility & Atomic Claiming (`queueOrderForDispatch`)
1. `isOrderEligibleForDispatch(order)` requires:
   - Order not `cancelled`
   - Non-empty `restaurantOrders`, **all** with `status === "confirmed"`
   - If `COD`: eligible immediately
   - If `ONLINE`: `paymentStatus === "paid"` required
2. Atomically claims the order in MongoDB (`Order.findOneAndUpdate`) transitioning `dispatchStatus` from `["not_started", "failed"]` → `"queued"`, setting `dispatchQueuedAt`, clearing `dispatchError`.
3. Adds `dispatch-order` to BullMQ. If enqueueing throws, reverts `dispatchStatus` to `"failed"` and stores `dispatchError`.

### Rider Selection & Offer Creation (`dispatch.worker.js`)
Constants: `OFFER_EXPIRY_SECONDS = 30`, `SEARCH_RADIUS_METERS = 5000` (5 km).
1. Checks no `pending` `DeliveryOffer` already exists for the order.
2. Re-validates eligibility (`!cancelled`, `!deliveryPartner`, `deliveryStatus === "pending"`, all suborders `confirmed`, paid if `ONLINE`).
3. Atomically moves `dispatchStatus` from `"queued"` → `"searching"` (setting `dispatchStartedAt`) and increments `dispatchAttempts`.
4. **Pickup coordinates (`getPickupCoordinates`):** Intended to read the first restaurant suborder's GeoJSON `location.coordinates`.
   > **Critical Runtime Bug:** Line 66 of `src/workers/dispatch.worker.js` declares `const firstRestaurantOrder = order.restaurantOrders[0];` and then calls `Restaurant.findById(restaurantId)` without defining `restaurantId`. This will throw a `ReferenceError` until `firstRestaurantOrder.restaurant` is passed.
5. **Nearest Rider Query (`findNextDeliveryBoy`):**
   - Queries all existing `DeliveryOffer` docs for `order` and excludes those `deliveryBoy` IDs (`$nin`) so no rider receives duplicate offers for the same order.
   - Queries `DeliveryBoy.findOne` requiring:
     - `isVerified: true`
     - `availabilityStatus: "available"`
     - `activeOrder: null`
     - `lastLocationUpdatedAt` within the last **60 seconds** (`$gte: now - 60s, $lte: now`)
     - `currentLocation` within `5000m` via MongoDB `$near` (automatically returns the nearest match first using the `2dsphere` index)
6. If no rider matches: updates `dispatchStatus = "failed"` and `dispatchError = "No eligible delivery partner found."` (no automatic radius expansion or delayed retry).
7. If a rider matches: creates a `DeliveryOffer` (`status: "pending"`, `expiresAt: now + 30s`) and schedules a delayed `check-offer-expiry` job (`delay: 30000`, `jobId: offer-expiry-${offer._id}`).

### Offer Expiry & Retry (`processOfferExpiry`)
1. Skips if the offer is missing, no longer `pending`, or not yet past `expiresAt`.
2. Atomically transitions `{ _id: offerId, status: "pending", expiresAt: { $lte: now } }` → `"expired"`.
3. Re-checks the parent order (`dispatchStatus === "searching"`, `!deliveryPartner`, `!cancelled`).
4. Enqueues the next `dispatch-order` job with a unique `jobId: dispatch-${orderId}-retry-${offerId}`.

### Offer Acceptance & Duplicate-Assignment Prevention (`POST /api/deliveryBoy/offers/:offerId/accept`)
Prevents double-assignment and double-booking without requiring a multi-document transaction by executing three sequential atomic conditional updates with compensating rollbacks:
1. **Idempotent Retry Check:** If the offer is already `accepted` and the order's `deliveryPartner` matches this rider, returns `200`.
2. **Pre-checks:** Rider verified, offer belongs to rider, offer `pending` and unexpired (`410` if expired, marking it expired), rider `available` with no `activeOrder` and GPS updated within 60s, order eligible (not cancelled, unassigned, all suborders `confirmed`, `paid` if `ONLINE`).
3. **Atomic Step 1 — Reserve Rider:** `DeliveryBoy.findOneAndUpdate` matching `{ _id, isVerified: true, availabilityStatus: "available", activeOrder: null, lastLocationUpdatedAt: [now-60s, now] }` sets `{ availabilityStatus: "busy", activeOrder: orderId }`.
4. **Atomic Step 2 — Assign Order:** `Order.findOneAndUpdate` matching `{ _id, deliveryPartner: null, deliveryStatus: "pending", orderStatus: { $ne: "cancelled" }, all suborders confirmed }` sets `{ deliveryPartner: deliveryBoyId, deliveryStatus: "assigned", dispatchStatus: "assigned" }`.
5. **Atomic Step 3 — Accept Offer:** `DeliveryOffer.findOneAndUpdate` matching `{ _id, order, deliveryBoy, status: "pending", expiresAt: { $gt: now } }` sets `{ status: "accepted", acceptedAt: now }`.
6. **Compensating Rollback:** If Step 2 or Step 3 fails, the `catch` block reverts whichever prior steps completed (resetting `Order` to `deliveryPartner: null, deliveryStatus: "pending", dispatchStatus: "searching"` and `DeliveryBoy` to `activeOrder: null, availabilityStatus: "available"`).
7. **Invalidate Competing Offers:** Best-effort `DeliveryOffer.updateMany` marks any other `pending` offers for the order as `"expired"`.

### Dispatch Sequence Diagram

```mermaid
sequenceDiagram
    participant Owner as Restaurant Owner
    participant API as Express API
    participant DB as MongoDB
    participant Queue as BullMQ (Redis)
    participant Worker as Dispatch Worker
    participant Rider as Delivery Boy

    Owner->>API: PATCH /api/order/:orderId/restaurant-orders/:roId/status (confirmed)
    API->>DB: Atomic update suborder status -> confirmed
    API->>DB: Check all suborders confirmed & promote orderStatus -> confirmed
    API->>DB: Atomic claim dispatchStatus (not_started/failed -> queued)
    API->>Queue: Add job "dispatch-order" (jobId: dispatch-orderId)
    API-->>Owner: 200 OK (dispatch: { queued: true, jobId })

    Queue->>Worker: Deliver "dispatch-order"
    Worker->>DB: Set dispatchStatus -> searching, inc dispatchAttempts
    Worker->>DB: Read first restaurant location (BUG: restaurantId undefined)
    Worker->>DB: Find nearest verified/available rider within 5km (GPS <= 60s, $nin prior offers)

    alt Eligible rider found
        Worker->>DB: Create DeliveryOffer (status: pending, expiresAt: +30s)
        Worker->>Queue: Add delayed job "check-offer-expiry" (delay: 30s)
    else No rider found
        Worker->>DB: Set dispatchStatus -> failed
    end

    par Rider accepts before expiry
        Rider->>API: POST /api/deliveryBoy/offers/:offerId/accept
        API->>DB: Atomic 1: Reserve DeliveryBoy (busy, activeOrder)
        API->>DB: Atomic 2: Assign Order (deliveryPartner, assigned)
        API->>DB: Atomic 3: Mark DeliveryOffer accepted
        API->>DB: Expire competing pending offers (best-effort)
        API-->>Rider: 200 OK (order + offer)
    and Expiry job fires after 30s
        Queue->>Worker: Deliver "check-offer-expiry"
        Worker->>DB: Atomic expire if still pending & past expiresAt
        alt Was expired
            Worker->>Queue: Add retry "dispatch-order" (dispatch-orderId-retry-offerId)
        else Already accepted
            Worker-->>Worker: No-op
        end
    end
```

---

## 8. Real-Time Order Tracking

> **Important Codebase Discovery:** The repository contains **two** Socket.IO modules:
> 1. **[src/config/socket.js](file:///c:/Users/bobde/Desktop/tomato%20food%20delivery/backend/src/config/socket.js) (ACTIVE)** — imported by `backend/index.js` and `deliveryBoy.controller.js`.
> 2. **[src/socket/index.js](file:///c:/Users/bobde/Desktop/tomato%20food%20delivery/backend/src/socket/index.js) (UNUSED / LEGACY)** — not imported anywhere; references non-matching env vars (`JWT_SECRET`, `CLIENT_URL`) and the unused `orderAccess.util.js`.

### Active Implementation (`src/config/socket.js`)

#### Initialization & CORS
- Attached to the Node `http.createServer(app)` instance in `backend/index.js` via `initSocket(httpServer)`.
- CORS origin: `process.env.CORS_ORIGIN?.split(",") || ["http://localhost:5173"]` with `credentials: true`.
- Transports: `["polling", "websocket"]`.

#### Socket Authentication Middleware
1. Requires `process.env.JWT_SECRET_KEY`.
2. Extracts JWT from `socket.handshake.auth?.token`, falling back to parsing the `token` cookie from `socket.handshake.headers.cookie` using the `cookie` package.
3. Verifies signature with `jwt.verify`, checks `decoded.userId`, queries `User.findById(decoded.userId).select("_id role email")`, and populates `socket.user = { id, role, email }`.

#### Room Authorization & Events (Active)

| Direction | Event Name | Payload / Ack | Behavior |
|---|---|---|---|
| Client → Server | `order:join` | `{ orderId }`, ack `callback({ success, message, orderId? })` | Validates ObjectId, authorizes either the customer (`order.user === socket.user.id`) or the assigned rider (`order.deliveryPartner === DeliveryBoy._id`), then joins room `order:${order._id}`. |
| Client → Server | `order:leave` | `{ orderId }`, ack `callback({ success, message })` | Validates ObjectId and leaves room `order:${orderId}`. |
| Server → Room | `rider:location:update` | `{ orderId, deliveryBoyId, location: { latitude, longitude }, timestamp }` | Emitted from `PATCH /api/deliveryBoy/location` (`deliveryBoy.controller.js`) when the rider has a non-cancelled `activeOrder` assigned to them. Broadcast to `order:${order._id}`. |
| Lifecycle | `connection` / `disconnect` | — | Logs socket connect/disconnect with `socket.user.id`. |

> **Critical Runtime Bug in Active Socket Module:** `src/config/socket.js` calls `mongoose.isValidObjectId(orderId)` inside both `order:join` and `order:leave`, **without importing `mongoose`**. This causes a `ReferenceError` when clients attempt to join or leave rooms.

#### Rider Location Update Flow
1. Delivery boy sends `PATCH /api/deliveryBoy/location` with numeric `{ longitude, latitude }` (validated for finite bounds `-180..180`, `-90..90`).
2. Requires `isAuth`, `authorizeRoles("deliveryBoy")`, and `deliveryBoy.isVerified === true`.
3. Updates `currentLocation` (`GeoJSON Point [longitude, latitude]`) and `lastLocationUpdatedAt = new Date()` in MongoDB.
4. If `activeOrder` is set, looks up that order (matching `deliveryPartner: deliveryBoy._id` and `orderStatus: { $ne: "cancelled" }`), gets the active Socket.IO instance via `getIO()`, and emits `rider:location:update` to `order:${order._id}`.
5. Customers also have a REST polling fallback via `GET /api/order/:orderId/track`.

#### Legacy/Unused Socket Module (`src/socket/index.js`) — For Reference Only
This file is **not wired into the running server**. It defines different contracts:
- Auth env var: `process.env.JWT_SECRET` (mismatches `.env` key `JWT_SECRET_KEY`).
- Rooms: `user:${userId}` and `delivery:${restaurantOrderId}`.
- Events: `join_delivery_room`, `joined_delivery_room`, `rider_location_update`, `rider_location_changed`, `leave_delivery_room`, `tracking_error`.
- Uses throttled in-memory DB writes (`10_000ms`) and calls `verifyOrderParticipant` from `src/utils/orderAccess.util.js`, which incorrectly checks `subOrder.deliveryPartner` (a field that exists on `Order`, not on `restaurantOrderSchema`).

---

## 9. Database Design

Six Mongoose models exist under `backend/src/models/`. All use `{ timestamps: true }` (`createdAt`, `updatedAt`).

### Entity-Relationship Diagram

```mermaid
erDiagram
    User ||--o{ Restaurant : "owns (owner)"}
    User ||--o{ Order : "places (user)"}
    User ||--o| DeliveryBoy : "has profile (user, unique)"
    Restaurant ||--o{ FoodItem : "lists (restaurant / items[])"}
    DeliveryBoy ||--o{ Order : "delivers (deliveryPartner)"}
    DeliveryBoy ||--o| Order : "currently assigned (activeOrder)"
    Order ||--|{ RestaurantOrder : "embeds (restaurantOrders[])"}
    Restaurant ||--o{ RestaurantOrder : "referenced by"}
    User ||--o{ RestaurantOrder : "owner ref"}
    FoodItem ||--o{ OrderItem : "referenced by (item)"}
    RestaurantOrder ||--|{ OrderItem : "embeds (items[])"}
    Order ||--o{ DeliveryOffer : "generates (order)"}
    DeliveryBoy ||--o{ DeliveryOffer : "receives (deliveryBoy)"}

    User {
        ObjectId _id PK
        string fullname
        string email UK
        string password "select:false"
        string mobileNumber UK
        string role "user|owner|deliveryBoy"
        string resetOTP "select:false"
        bool isOtpVerified "select:false"
        Date otpExpired "select:false"
        number otpAttempts "select:false"
    }

    Restaurant {
        ObjectId _id PK
        string restaurantName
        ObjectId owner FK
        string restaurantImage
        string restaurantImagePublicId
        string state
        string city
        string address
        ObjectId[] items FK
        bool isOpen
        bool isDeleted
        GeoPoint location "2dsphere"
    }

    FoodItem {
        ObjectId _id PK
        string foodName
        string description
        string foodImage
        string foodImagePublicId
        ObjectId restaurant FK
        string category "10 enums"
        number foodPrice "rupees"
        string foodType "Veg|Non Veg"
        object rating "average, count"
        bool isAvailable
    }

    Order {
        ObjectId _id PK
        ObjectId user FK
        string idempotencyKey
        string requestHash
        string paymentMethod "COD|ONLINE"
        string paymentStatus "pending|paid|failed|refunded"
        string paymentId
        object deliveryAddress "text + GeoPoint"
        number deliveryFeeInPaise
        number totalAmountInPaise
        string orderStatus "7 enums"
        ObjectId deliveryPartner FK
        string deliveryStatus "8 enums"
        string dispatchStatus "6 enums"
        number dispatchAttempts
        string deliveryOtpHash "select:false"
        Date deliveryOtpExpiresAt "select:false"
    }

    RestaurantOrder {
        ObjectId _id
        ObjectId restaurant FK
        ObjectId owner FK
        number subTotalInPaise
        string status "5 enums"
        array statusHistory
    }

    OrderItem {
        ObjectId item FK
        string name
        string image
        number priceInPaise
        number quantity
    }

    DeliveryBoy {
        ObjectId _id PK
        ObjectId user FK "unique"
        string vehicleType "bike|scooter|bicycle|ev"
        string vehicleNumber "partial unique"
        string licenseNumber "partial unique"
        bool isVerified
        string availabilityStatus "offline|available|busy"
        GeoPoint currentLocation "2dsphere"
        Date lastLocationUpdatedAt
        ObjectId activeOrder FK
        number totalDeliveries
        number totalEarningsInPaise
        number rating
        number ratingCount
    }

    DeliveryOffer {
        ObjectId _id PK
        ObjectId order FK
        ObjectId deliveryBoy FK
        string status "pending|accepted|rejected|expired|cancelled"
        Date expiresAt
        Date acceptedAt
        Date rejectedAt
    }
```

### Model Details & Indexes

#### 1. `User` ([user.model.js](backend/src/models/user.model.js))
- **Key Fields:** `fullname`, `email` (unique, lowercase, regex-validated), `password` (`minlength: 6`, `select: false`), `mobileNumber` (unique), `role` (`user`, `owner`, `deliveryBoy`; default `user`), OTP fields (`resetOTP`, `isOtpVerified`, `otpExpired`, `otpAttempts`, all `select: false`).
- **Hooks & Methods:** `pre("save")` bcrypt hash (cost `12`); `comparePassword()`; `createResetOTP()`; `verifyResetOTP()` (`timingSafeEqual`); `clearResetOTP()`.
- **Indexes:** Unique on `email` and `mobileNumber`.

#### 2. `Restaurant` ([restaurant.model.js](backend/src/models/restaurant.model.js))
- **Key Fields:** `restaurantName` (`3..100`), `owner` (ref `User`), `restaurantImage`, `restaurantImagePublicId`, `state`, `city`, `address` (`maxlength: 300`), `items[]` (ref `FoodItem`), `isOpen` (default `true`), `isDeleted` (default `false`), `location` (GeoJSON `Point`, validated `[lng, lat]`).
- **Indexes:** Single-field on `owner`, `city`; **`2dsphere`** on `location`.

#### 3. `FoodItem` ([foodItems.model.js](backend/src/models/foodItems.model.js))
- **Key Fields:** `foodName` (`2..100`), `description`, `foodImage`, `foodImagePublicId`, `restaurant` (ref `Restaurant`), `category` (`Pizza`, `Burgers`, `North Indian`, `South Indian`, `Sandwiches`, `Chinese`, `Fast Food`, `Breads`, `Main Course`, `Starters`), `foodPrice` (`0..1000000`, stored in rupees — converted to paise on order creation), `foodType` (`Veg`, `Non Veg`), `rating: { average, count }` (unused placeholder), `isAvailable` (default `true`).
- **Indexes:** `restaurant`; compound `{ restaurant: 1, isAvailable: 1 }`; compound `{ restaurant: 1, category: 1, isAvailable: 1 }`.

#### 4. `Order` ([order.model.js](backend/src/models/order.model.js))
- **Monetary Representation:** All order totals/prices stored as safe integers in **paise** (`priceInPaise`, `subTotalInPaise`, `deliveryFeeInPaise`, `totalAmountInPaise`).
- **Enums:**
  - `ORDER_STATUSES`: `placed`, `confirmed`, `preparing`, `ready`, `out_for_delivery`, `delivered`, `cancelled`
  - `RESTAURANT_ORDER_STATUSES`: `placed`, `confirmed`, `preparing`, `ready`, `cancelled`
  - `DELIVERY_STATUSES`: `pending`, `assigned`, `reached_restaurant`, `picked_up`, `on_the_way`, `reached_customer`, `delivered`, `cancelled`
  - `PAYMENT_METHODS`: `COD`, `ONLINE`
  - `PAYMENT_STATUSES`: `pending`, `paid`, `failed`, `refunded`
  - `dispatchStatus`: `not_started`, `queued`, `searching`, `assigned`, `failed`, `cancelled`
- **Unused Schema Fields:** `paymentId`, `deliveryOtpHash`, `deliveryOtpExpiresAt`, `estimatedDeliveryTime`, `deliveredAt`.
- **Indexes:**
  - `{ user: 1, createdAt: -1 }`
  - `{ user: 1, idempotencyKey: 1 }` (**unique** — enforces idempotent order creation)
  - `{ "restaurantOrders.restaurant": 1, "restaurantOrders.status": 1, createdAt: -1 }`
  - `{ "restaurantOrders.owner": 1, createdAt: -1 }`
  - `{ deliveryPartner: 1, deliveryStatus: 1 }`
  - `{ "deliveryAddress.location": "2dsphere" }`
  - `{ dispatchStatus: 1, createdAt: 1 }`

#### 5. `DeliveryBoy` ([deliveryBoy.model.js](backend/src/models/deliveryBoy.model.js))
- **Key Fields:** `user` (unique ref `User`), `vehicleType` (`bike`, `scooter`, `bicycle`, `ev`), `vehicleNumber` (required unless `bicycle`), `licenseNumber`, `isVerified` (default `false`), `availabilityStatus` (`offline`, `available`, `busy`), `currentLocation` (GeoJSON `Point`, defaults to `undefined`), `lastLocationUpdatedAt`, `activeOrder` (ref `Order`), `totalDeliveries`, `totalEarningsInPaise`, `rating`, `ratingCount`.
- **Indexes:**
  - Unique on `user`
  - Partial unique on `vehicleNumber` (`{ vehicleNumber: { $type: "string" } }`)
  - Partial unique on `licenseNumber` (`{ licenseNumber: { $type: "string" } }`)
  - **`2dsphere`** on `currentLocation`
  - Compound `{ availabilityStatus: 1, isVerified: 1, activeOrder: 1, lastLocationUpdatedAt: 1 }`

#### 6. `DeliveryOffer` ([deliveryOffer.model.js](backend/src/models/deliveryOffer.model.js))
- **Key Fields:** `order` (ref `Order`), `deliveryBoy` (ref `DeliveryBoy`), `status` (`pending`, `accepted`, `rejected`, `expired`, `cancelled`), `expiresAt`, `acceptedAt`, `rejectedAt`.
- **Indexes:**
  - `{ order: 1, deliveryBoy: 1 }` (**unique** — prevents duplicate offers to the same rider for one order)
  - `{ deliveryBoy: 1, status: 1, expiresAt: 1 }`
  - `{ order: 1, status: 1 }`
  - Single-field indexes on `order` and `deliveryBoy`.

---

## 10. API Architecture

Base URL: `http://localhost:4000` (health check `GET /` returns `"Backend is Running."`). All route mounts are declared in [index.js](backend/index.js).

### Auth — `/api/auth` ([auth.route.js](backend/src/routes/auth.route.js))

| Method | Full Path | Auth / Role | Handler | Purpose |
|---|---|---|---|---|
| `POST` | `/api/auth/register` | Public | `userRegister` | Register user (`user`, `owner`, or `deliveryBoy`), issue JWT |
| `POST` | `/api/auth/login` | Public | `userLogin` | Login via email or mobileNumber + password, issue JWT |
| `POST` | `/api/auth/logout` | Public | `userLogOut` | Clear `token` HTTP-only cookie |
| `POST` | `/api/auth/send-otp` | Public | `sendOTP` | Generate & email 6-digit reset OTP (enumeration-safe) |
| `POST` | `/api/auth/verify-otp` | Public | `verifyOTP` | Verify OTP (5-attempt lockout, timing-safe hash check) |
| `POST` | `/api/auth/reset-password` | Public | `resetPassword` | Set new password inside 10-min post-OTP window |

### User — `/api/user` ([user.route.js](backend/src/routes/user.route.js))

| Method | Full Path | Auth / Role | Handler | Purpose |
|---|---|---|---|---|
| `GET` | `/api/user/current-user` | `isAuth` | `getCurrentUser` | Return sanitized profile of logged-in user |

### Restaurant — `/api/restaurant` ([restaurant.route.js](backend/src/routes/restaurant.route.js))

| Method | Full Path | Auth / Role | Middleware | Handler | Purpose |
|---|---|---|---|---|---|
| `POST` | `/api/restaurant/create` | `isAuth`, `owner` | `upload.single("restaurantImage")` | `createRestaurant` | Create restaurant with Cloudinary image (returns `200`; parses `location` as object, not JSON string) |
| `PUT` | `/api/restaurant/edit/:_id` | `isAuth`, `owner` | `upload.single("restaurantImage")` | `editRestaurant` | Update owned restaurant details, location, optional image replacement |
| `GET` | `/api/restaurant/:_id` | Public | — | `getRestaurant` | Get restaurant by ID (does not filter `isDeleted`) |
| `GET` | `/api/restaurant/city/:city` | Public | — | `getAllRestaurantByCity` | Paginated restaurants by city (case-insensitive escaped regex, populates available `items`) |
| `DELETE` | `/api/restaurant/delete/:_id` | `isAuth`, `owner` | — | `deleteRestaurant` | Soft-delete restaurant (`isDeleted=true`, `isOpen=false`) & mark items unavailable |

### Food Items — `/api/foodItem` ([foodItems.route.js](backend/src/routes/foodItems.route.js))

| Method | Full Path | Auth / Role | Middleware | Handler | Purpose |
|---|---|---|---|---|---|
| `POST` | `/api/foodItem/:restaurantId/food-items` | `isAuth`, `owner` | `upload.single("foodImage")` | `addFoodItem` | Add item + upload image + push ID to `Restaurant.items` (**bug:** reads `restaurantId` from `req.body`) |
| `GET` | `/api/foodItem/:restaurantId/food-items` | Public | — | `getFoodItems` | Paginated menu with `category`, `foodType`, `search`, `sort`, `isAvailable` filters |
| `PATCH` | `/api/foodItem/:restaurantId/food-items/:foodItemId` | `isAuth`, `owner` | `upload.single("foodImage")` | `updateFoodItem` | Update item fields and/or replace image (**bug:** reads `restaurantId` from `req.body`) |
| `DELETE` | `/api/foodItem/:restaurantId/food-items/:foodItemId` | `isAuth`, `owner` | — | `deleteFoodItem` | Transactionally delete item & pull ref from `Restaurant.items`, then delete Cloudinary asset |

### Orders — `/api/order` ([order.route.js](backend/src/routes/order.route.js))

| Method | Full Path | Auth / Role | Handler | Purpose |
|---|---|---|---|---|
| `POST` | `/api/order/` | `isAuth` | `createOrder` | Create idempotent multi-restaurant order (`Idempotency-Key` header required) |
| `GET` | `/api/order/my-orders` | `isAuth` | `getMyOrders` | Paginated orders for logged-in customer |
| `GET` | `/api/order/restaurant/:restaurantId/history` | `isAuth`, `owner` | `getRestaurantOrderHistory` | Paginated completed/cancelled suborders for owned restaurant |
| `GET` | `/api/order/restaurant/:restaurantId` | `isAuth`, `owner` | `getRestaurantOrders` | Paginated restaurant suborders (returns all statuses, not filtered to active-only) |
| `PATCH` | `/api/order/:orderId/restaurant-orders/:restaurantOrderId/status` | `isAuth`, `owner` | `updateRestaurantOrderStatus` | Atomic suborder transition; promotes parent & enqueues dispatch when all confirmed |
| `PATCH` | `/api/order/:orderId/cancel` | `isAuth` | `cancelOrder` | Customer cancels order prior to `picked_up` |
| `GET` | `/api/order/:orderId/track` | `isAuth` | `getOrderStatus` | Customer fetches order/delivery tracking status projection |
| `GET` | `/api/order/:orderId` | `isAuth` | `getOrderById` | Customer fetches full order details by ID |

### Delivery Boy — `/api/deliveryBoy` ([deliveryBoy.route.js](backend/src/routes/deliveryBoy.route.js))

All routes under `/api/deliveryBoy` inherit router-level `deliveryBoyRouter.use(isAuth, authorizeRoles("deliveryBoy"))`.

| Method | Full Path | Handler | Purpose |
|---|---|---|---|
| `POST` | `/api/deliveryBoy/profile` | `createDeliveryBoyProfile` | Create rider vehicle profile (`isVerified` starts `false`) |
| `GET` | `/api/deliveryBoy/profile` | `getDeliveryBoyProfile` | Fetch rider profile (**bug:** populates `fullName`/`phone` instead of `fullname`/`mobileNumber`) |
| `PATCH` | `/api/deliveryBoy/profile` | `updateDeliveryBoyProfile` | Update `vehicleType`, `vehicleNumber`, `licenseNumber` |
| `PATCH` | `/api/deliveryBoy/availability` | `updateAvailability` | Toggle `available` / `offline` (requires verified + GPS `<= 60s` + no `activeOrder`) |
| `PATCH` | `/api/deliveryBoy/location` | `updateLocation` | Persist GPS `[lng, lat]` & emit `rider:location:update` if assigned to active order |
| `GET` | `/api/deliveryBoy/orders` | `getDeliveryBoyOrders` | Paginated orders assigned to rider (filters: `status`, `startDate`, `endDate`) |
| `POST` | `/api/deliveryBoy/offers/:offerId/accept` | `acceptDeliveryOffer` | Atomically accept pending offer, reserve rider, assign order, expire competing offers |

---

## 11. Docker Architecture

Containerization is defined in [Dockerfile](backend/Dockerfile) and [docker-compose.yml](backend/docker-compose.yml).

```mermaid
flowchart LR
    ExternalClient["External Clients (HTTP / WS :4000)"]
    ExternalMongo[("MongoDB (External via MONGODB_URI)")]
    ExternalCloud["Cloudinary & SMTP"]

    subgraph ComposeNet["Docker Compose Network"]
        API["Container: tomato-api (npm start, port 4000:4000)"]
        Worker["Container: tomato-worker (npm run worker)"]
        Redis["Container: tomato-redis-docker (redis:7-alpine, AOF)"]
        Vol[("Volume: redis_data (/data)")]
    end

    ExternalClient <--> API
    API -->|"REDIS_URL=redis://redis:6379"| Redis
    Worker -->|"REDIS_URL=redis://redis:6379"| Redis
    Redis --- Vol
    API --> ExternalMongo
    Worker --> ExternalMongo
    API --> ExternalCloud
```

### Image Build (`backend/Dockerfile`)
- Base image: `node:22-alpine`
- Installs production dependencies only via `npm ci --omit=dev`
- Copies source files (excluding `node_modules`, `.env`, `.git`, `public/temp` via `.dockerignore`)
- Exposes port `4000`, default command `npm start`

### Services (`backend/docker-compose.yml`)

| Service | Container Name | Command | Ports | Persistence & Health |
|---|---|---|---|---|
| `api` | `tomato-api` | `npm start` (`node index.js`) | `4000:4000` (host-exposed) | `restart: unless-stopped`; `depends_on: redis (service_healthy)` |
| `worker` | `tomato-worker` | `npm run worker` (`node worker.js`) | Internal only | `restart: unless-stopped`; `depends_on: redis (service_healthy)` |
| `redis` | `tomato-redis-docker` | `redis-server --appendonly yes` | Internal only (`6379`) | Named volume `redis_data:/data`; healthcheck `redis-cli ping` (5s interval, 3s timeout, 5 retries) |

### Startup & Environment Handling
- Both `api` and `worker` share the same built Docker image, load secrets via `env_file: .env`, and override `REDIS_URL` to `redis://redis:6379` so containers communicate over Docker DNS rather than `127.0.0.1`.
- Compose waits until `redis` passes its `redis-cli ping` healthcheck before starting `api` and `worker`.
- **Important:** `mongodb` is not a Compose service; `MONGODB_URI` must point to a reachable MongoDB instance (e.g., MongoDB Atlas or a host-accessible deployment). Also, `foodItems.controller.js` (`deleteFoodItem`) uses MongoDB transactions, which require a replica set.
- Start command (from `backend/`): `docker compose up --build -d`.

---

## 12. External Integrations

| Service | Module | Environment Variables | Actual Usage & Notes |
|---|---|---|---|
| **Cloudinary** | [cloudinary.util.js](backend/src/utils/cloudinary.util.js) | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Uploads restaurant & food images with `resource_type: "auto"`, stores `secure_url` and `public_id`, deletes old/orphaned assets on update/delete or DB failure. Note: `fs.unlinkSync` is called without `fs.existsSync` guards. |
| **Nodemailer (SMTP)** | [sendMail.util.js](backend/src/utils/sendMail.util.js) | `EMAIL_USER`, `EMAIL_PASS`, optional `SMTP_HOST` (default `smtp.gmail.com`), `SMTP_PORT` (default `465`), `EMAIL_FROM` | Sends plain-text + HTML password reset OTP emails with fail-fast timeouts (`10s` connect/greeting, `15s` socket). |
| **MongoDB** | [db.js](backend/src/config/db.js) | `MONGODB_URI` | External database connection; process exits (`1`) on connection failure. |
| **Payment Gateway** | — | — | **Not Implemented.** No Razorpay/Stripe SDK or webhook exists. |
| **AI Customer Support (Groq)** | — | — | **Not Implemented.** No Groq SDK, LLM client, or support endpoints exist in the repository. |

---

## 13. Error Handling and Security

### Implemented Protections
- **Password Security:** `bcryptjs` hashing with cost factor `12` in Mongoose `pre("save")` hook; `password` marked `select: false`.
- **OTP Security:** 6-digit codes generated with `crypto.randomInt`, hashed with SHA-256 before persistence, verified with `crypto.timingSafeEqual`, limited to 5 attempts (`429` lockout), 10-minute TTL, and enumeration-safe `send-otp` response.
- **JWT Handling:** HS256 signing, `httpOnly: true`, `sameSite: "strict"`, `secure` in production, dual support for cookies and `Authorization: Bearer`, DB user existence check on every request (`isAuth`).
- **Role-Based Access Control:** `authorizeRoles` guards owner and delivery partner routes; controller-level ownership checks verify `restaurant.owner`, `order.user`, and `offer.deliveryBoy`.
- **Server-Side Pricing & Integrity:** Order totals computed exclusively from MongoDB `FoodItem.foodPrice` in integer paise (`Number.isSafeInteger` checks).
- **Idempotency & Concurrency:** `Idempotency-Key` + SHA-256 `requestHash` with unique index prevents duplicate orders; atomic conditional updates guard suborder transitions, dispatch claiming, offer expiry, and rider offer acceptance (with compensating rollbacks).
- **Regex Escaping (Partial):** `getAllRestaurantByCity` escapes regex metacharacters before building `RegExp`.
- **Explicit Safe Responses:** `sanitizeUser` in auth controller prevents leaking password/OTP fields; `editRestaurant` gates error details behind `NODE_ENV === "development"`.
- **Secret Hygiene:** `.env` is excluded by both `.gitignore` and `.dockerignore`.

### Honest Limitations & Bugs Found in Code
- **Startup Order (`index.js`):** `httpServer.listen(PORT)` is invoked **before** `app.use(cookieParser())`, `app.use(express.json())`, and all route registrations.
- **No Global Error / 404 Handler:** Unhandled middleware errors (e.g., malformed JSON, Multer errors) fall back to Express's default error handler.
- **No HTTP CORS, Rate Limiting, or Security Headers:** `helmet` is installed in `package.json` but never mounted; no `cors` package is installed for Express REST routes; no rate limiter protects `/api/auth/*` or `/api/auth/send-otp`.
- **No Schema Validation Library Active:** `zod` is installed but unused; all validation is manual per controller.
- **Self-Assigned Roles at Registration:** `/api/auth/register` accepts `"owner"` or `"deliveryBoy"` directly from the request body.
- **Stateless JWT Logout:** No token blacklist or refresh/rotation mechanism; logged-out Bearer tokens stay valid until expiry (`30d`).
- **Multer Hardening Gaps (`multer.middleware.js`):** Uses raw `file.originalname` (filename collision risk) with no `fileSize` limit or `fileFilter` in Multer; `restaurant.controller.js` does not validate MIME type before upload and does not clean up `./public/temp` on early validation failures.
- **Unescaped Search Regex (`foodItems.controller.js`):** `getFoodItems` passes `search.trim()` directly into `$regex` (potential ReDoS / invalid regex error).
- **Cloudinary Cleanup Bug (`cloudinary.util.js`):** `fs.unlinkSync(localFilePath)` runs inside both `try` and `catch` without checking `fs.existsSync`.
- **Functional Bugs Discovered:**
  1. `src/workers/dispatch.worker.js`: `restaurantId` is undefined in `getPickupCoordinates()` (`ReferenceError`).
  2. `src/config/socket.js`: `mongoose` is not imported, yet `mongoose.isValidObjectId` is called in `order:join` and `order:leave` (`ReferenceError`).
  3. `src/controllers/order.controller.js`: `createOrder` checks `restaurant.isActive` / `restaurant.name` instead of `isOpen` / `isDeleted` / `restaurantName`.
  4. `src/controllers/foodItems.controller.js`: `addFoodItem` and `updateFoodItem` read `restaurantId` from `req.body` instead of `req.params`.
  5. `src/controllers/restaurant.controller.js`: `createRestaurant` expects `location.coordinates` as an array on a `multipart/form-data` route without JSON parsing (unlike `editRestaurant`).
  6. `src/controllers/deliveryBoy.controller.js` & `src/services/deliveryBoy.service.js`: `.populate("user", "fullName email phone")` references wrong field names (`User` uses `fullname` and `mobileNumber`).
  7. `src/controllers/order.controller.js`: `cancelOrder` skips releasing `DeliveryBoy.activeOrder`, expiring pending `DeliveryOffer`s, and setting `dispatchStatus: "cancelled"`.
  8. `backend/src/config/redis.js`: Single `IORedis` connection is shared across BullMQ `Queue` and `Worker` (BullMQ recommends dedicated connections for blocking workers).

---

## 14. Current Implementation Status

| Feature | Status | Relevant Files |
|---|---|---|
| User registration, login, logout (JWT cookie + Bearer) | Completed | `src/routes/auth.route.js`, `src/controllers/auth.controller.js`, `src/utils/token.js`, `src/middleware/auth.middleware.js` |
| Current user profile endpoint | Completed | `src/routes/user.route.js`, `src/controllers/user.controller.js` |
| OTP-based password reset via email | Completed | `src/controllers/auth.controller.js`, `src/models/user.model.js`, `src/utils/sendMail.util.js` |
| Restaurant CRUD & soft deletion | Partial | `src/routes/restaurant.route.js`, `src/controllers/restaurant.controller.js` (`createRestaurant` multipart parsing gap, active-order deletion guard missing, `getRestaurant` returns deleted docs) |
| Food item CRUD, filtering, sorting, pagination | Partial | `src/routes/foodItems.route.js`, `src/controllers/foodItems.controller.js` (`req.body.restaurantId` mismatch, unescaped `$regex` search) |
| Cloudinary image upload & cleanup | Partial | `src/utils/cloudinary.util.js`, `src/middleware/multer.middleware.js` (raw filename, no size limit/filter, unguarded `unlinkSync`) |
| Multi-restaurant order creation & idempotency | Partial | `src/routes/order.route.js`, `src/controllers/order.controller.js`, `src/models/order.model.js` (`restaurant.isActive` / `isDeleted` mismatch) |
| Restaurant suborder status transitions & order views | Partial | `src/controllers/order.controller.js` (`getRestaurantOrders` returns all statuses; dispatch only triggers if all suborders remain `confirmed`) |
| Order cancellation | Partial | `src/controllers/order.controller.js` (no rider release, no offer cancellation, no `dispatchStatus` update, non-atomic) |
| Delivery partner profile, availability & GPS update | Partial | `src/routes/deliveryBoy.route.js`, `src/controllers/deliveryBoy.controller.js` (`populate` field-name mismatch) |
| Asynchronous BullMQ dispatch queue & worker | Partial | `src/queues/dispatch.queue.js`, `src/services/dispatch.service.js`, `src/workers/dispatch.worker.js`, `worker.js` (`restaurantId` `ReferenceError` in `getPickupCoordinates`, no rider push notification, no retry on zero riders) |
| Delivery offer acceptance & duplicate-assignment guard | Completed | `src/controllers/deliveryBoy.controller.js` (`acceptDeliveryOffer`), `src/models/deliveryOffer.model.js` |
| Delivery offer listing & rejection endpoints | Not Implemented | — (`rejected` status exists in `deliveryOffer.model.js` only) |
| Delivery lifecycle updates (`picked_up`, `on_the_way`, `delivered`) | Not Implemented | — (enum values exist in `order.model.js` only) |
| Real-time Socket.IO tracking | Partial | `src/config/socket.js`, `src/controllers/deliveryBoy.controller.js` (missing `mongoose` import in active module; duplicate unused `src/socket/index.js`) |
| Online payment gateway & webhooks | Not Implemented | — (`paymentMethod`, `paymentStatus`, `paymentId` fields exist in `order.model.js` only) |
| Delivery confirmation OTP (generate/verify) | Not Implemented | — (`deliveryOtpHash`, `deliveryOtpExpiresAt` fields exist in `order.model.js` only) |
| Admin role & delivery partner verification endpoint | Not Implemented | — (`isVerified` defaults to `false`; no admin role or verification route exists) |
| Ratings & reviews (food, restaurant, rider) | Not Implemented | — (placeholder `rating` fields in schemas + comment in `foodItems.controller.js`) |
| **AI-powered customer support (Groq)** | **Not Implemented** | — (no Groq dependency, config, service, controller, or route exists) |
| Docker Compose deployment (`api`, `worker`, `redis`) | Completed | `backend/Dockerfile`, `backend/docker-compose.yml`, `backend/.dockerignore` |
| Automated unit/integration tests | Not Implemented | — (`jest`/`supertest` installed, no test files or `test` script; only manual scripts in `src/scripts/`) |
| Security hardening (`helmet`, CORS, rate limiting, `zod`) | Not Implemented | — (`helmet` and `zod` installed in `package.json`, not wired in code) |

---

## 15. Future Improvements

The following are **proposed improvements** and do **not** currently exist in the codebase:

1. **Fix Immediate Runtime Bugs First:**
   - Define `const restaurantId = firstRestaurantOrder.restaurant;` in `src/workers/dispatch.worker.js`.
   - Import `mongoose` in `src/config/socket.js` and remove or archive the unused `src/socket/index.js` and `src/utils/orderAccess.util.js`.
   - Fix `restaurant.isOpen` / `isDeleted` / `restaurantName` checks in `createOrder`, `req.params.restaurantId` in `foodItems.controller.js`, JSON parsing for `location` in `createRestaurant`, and `populate("user", "fullname email mobileNumber")` in `deliveryBoy.controller.js`.
   - Move `httpServer.listen(PORT)` in `index.js` after all middleware and route mounts, and wait for `connectDB()` before accepting traffic.
2. **Complete Delivery & Order Lifecycles:**
   - Add rider endpoints to fetch pending offers, reject offers (`rejected`), and advance `deliveryStatus` (`reached_restaurant` → `picked_up` → `on_the_way` → `reached_customer` → `delivered`) with earnings/count updates.
   - Implement delivery OTP generation and verification upon handoff.
   - Harden `cancelOrder` to atomically cancel, expire pending `DeliveryOffer`s, update `dispatchStatus`, and release assigned riders when cancelled pre-pickup.
   - Trigger dispatch reliably when all suborders have progressed to `confirmed` or beyond (instead of strictly `=== "confirmed"`).
3. **Real-Time Dispatch Notifications:**
   - Integrate `@socket.io/redis-emitter` or Redis Pub/Sub so the standalone `worker` container can push new `DeliveryOffer` and expiry events to riders immediately over Socket.IO.
   - Use dedicated `IORedis` connections for BullMQ `Queue` and `Worker`.
4. **Payments & Admin Operations:**
   - Integrate a payment gateway (e.g., Razorpay/Stripe) with signed webhook verification to flip `ONLINE` orders to `paymentStatus: "paid"` and trigger dispatch automatically.
   - Introduce an `admin` role and verification routes to approve delivery partners (`isVerified: true`) and handle refunds/disputes.
5. **Security & Production Readiness:**
   - Wire `helmet`, Express `cors`, rate limiting (especially on `/api/auth/*`), `zod` request validation, global 404/error middleware, and graceful shutdown for HTTP/Socket.IO/MongoDB/Redis.
   - Switch Multer to UUID filenames with file-size limits and MIME `fileFilter`; guard `fs.unlinkSync` with `fs.existsSync` (or use `fs.promises.unlink` ignoring `ENOENT`).
   - Escape regex characters in `getFoodItems` search query.
   - Move to short-lived access tokens + rotating refresh tokens (or a Redis-backed token revocation list) for true logout invalidation.
6. **Observability, Testing & CI:**
   - Replace `console.log` with structured logging (e.g., Pino/Winston) and add `/health` + `/ready` endpoints checking MongoDB and Redis.
   - Add Jest + Supertest integration tests covering auth, idempotent orders, concurrent dispatch claiming, offer acceptance races, and Socket.IO room access.
   - Add delayed retry / expanding search radius when no rider is found within 5 km.
7. **Planned Features:**
   - Add ratings/reviews endpoints for food items, restaurants, and riders.
   - Optionally integrate Groq-powered AI customer support if required, with strict read-only order-status tool scoping and rate limiting.
