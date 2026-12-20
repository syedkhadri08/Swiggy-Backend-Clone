# Swiggy Backend Clone

A food-delivery REST API (Swiggy-style) built with **Node.js, Express 5 and MongoDB (Mongoose 9)**. Customers browse restaurants, fill a cart and place orders; restaurants manage menus and orders; delivery partners receive assignments automatically; admins moderate the platform, configure pricing and review suspicious orders.
#Live URL:- https://swiggy-backend-clone-b1f6.onrender.com/

---

## Live demo

**API base URL:** https://swiggy-backend-clone-b1f6.onrender.com

This is a backend-only project (REST API), so the live URL is the API itself. Opening it shows `{"success":true,"message":"Welcome to Swiggy API"}`.

> Hosted on a free Render instance: if it has been idle, the first request can take 30-60 seconds to wake up.

**Try it in 30 seconds** (no login needed):

- Search with a typo: https://swiggy-backend-clone-b1f6.onrender.com/api/restaurants/search?q=piza
- Filter: https://swiggy-backend-clone-b1f6.onrender.com/api/restaurants/search?cuisine=indian&veg=true&maxDeliveryTime=40&sortBy=rating

**Demo accounts** (passwords are provided in the project report, not stored in this repository):

| Role | Email |
|---|---|
| Customer | `customer@swiggydemo.com` |
| Delivery partner | `partner@swiggydemo.com` |
| Restaurant owner | `owner.pizza@swiggydemo.com` (also `owner.biryani@`, `owner.wok@`, `owner.burger@`) |
| Admin | see project report |

Log in with `POST /api/auth/login` and send the returned token as `Authorization: Bearer <token>`. A full walkthrough of every feature is in [section 10](#10-end-to-end-demo-walkthrough); use the live URL in place of `http://localhost:5000`.

---

## Table of contents

0. [Live demo](#live-demo)
1. [Features](#1-features)
2. [Tech stack](#2-tech-stack)
3. [Getting started](#3-getting-started)
4. [Environment variables](#4-environment-variables)
5. [Project structure](#5-project-structure)
6. [Authentication and roles](#6-authentication-and-roles)
7. [API reference](#7-api-reference)
8. [Feature deep dives](#8-feature-deep-dives)
   - 8.1 [Fraud detection and order validation](#81-fraud-detection-and-order-validation)
   - 8.2 [Advanced restaurant search](#82-advanced-restaurant-search)
   - 8.3 [Dynamic surge pricing](#83-dynamic-surge-pricing)
   - 8.4 [Smart delivery partner assignment](#84-smart-delivery-partner-assignment)
   - 8.5 [Real-time order status and notifications](#85-real-time-order-status-and-notifications)
   - 8.6 [Restaurant recommendations](#86-restaurant-recommendations)
9. [Data models](#9-data-models)
10. [End-to-end demo walkthrough](#10-end-to-end-demo-walkthrough)
11. [Testing](#11-testing)
12. [Security notes](#12-security-notes)
13. [Known limitations](#13-known-limitations)
14. [Migration notes](#14-migration-notes)

---

## 1. Features

**Core**
- JWT authentication with four roles: `user`, `restaurant`, `delivery`, `admin`
- Restaurant registration with admin approval, menu management (veg flag, price, category, availability)
- Single-restaurant cart, order placement, mock payment

**Advanced**

| # | Feature | Summary |
|---|---|---|
| 1 | Fraud detection | Behaviour logging, rule-based risk score, suspicious orders held for admin review |
| 2 | Restaurant search | Indexed filters + fuzzy text search (typos, partial words), sorting, pagination |
| 3 | Surge pricing | Delivery fee varies by time of day and regional demand, admin-configurable |
| 4 | Delivery assignment | Nearest, least-loaded available partner is assigned automatically; decline triggers reassignment |
| 5 | Real-time status | Order lifecycle with role-based transitions, stored notifications, live push over SSE |
| 6 | Recommendations | Personalised ranked restaurants from order history via an aggregation pipeline |

## 2. Tech stack

| Area | Choice |
|---|---|
| Runtime | Node.js 18+ (developed on 22) |
| Web framework | Express 5.2 |
| Database | MongoDB with Mongoose 9.2 (2dsphere geo indexes, aggregation pipelines, TTL indexes) |
| Auth | `jsonwebtoken` (1-day tokens), `bcrypt` password hashing |
| Real-time | Server-Sent Events (no extra dependency) |
| Dev tooling | `nodemon`, Node's built-in test runner |

MongoDB **4.4+ (5.0+ recommended)** is required for `$geoNear` with `$expr` and the recommendation pipeline.

## 3. Getting started

```bash
# 1. Install
npm install

# 2. Configure
cp .env.example .env        # then edit MONGO_URL and JWT_SECRET

# 3. Create an admin account (do this once)
ADMIN_EMAIL=admin@example.com ADMIN_PASSWORD='use-a-strong-one' npm run seed

# 4. Run
npm run dev                 # nodemon on src/server.js   (npm start does the same)
```

### Maintenance scripts

Run these from the project root. They use `MONGO_URL` from `.env`, print the database name first, and never touch admin accounts.

```bash
# Demo data: 4 labelled demo restaurants with menus, a demo customer and an online delivery partner (safe to re-run)
DEMO_PASSWORD='choose-a-password' node src/scripts/seedDemo.js

# Remove leftover automated-test data (emails user123@test.com, owner123@test.com, dev123@test.com and their restaurants/orders)
node src/scripts/cleanupTestData.js             # dry run: shows what would be deleted
node src/scripts/cleanupTestData.js --confirm   # deletes it
```

On Windows PowerShell set variables first: `$env:DEMO_PASSWORD='choose-a-password'; node src/scripts/seedDemo.js`.

The API listens on `http://localhost:5000` (override with `PORT`). `GET /` returns a welcome message.

## 4. Environment variables

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `MONGO_URL` | yes | – | MongoDB connection string |
| `JWT_SECRET` | yes | – | Secret used to sign tokens |
| `PORT` | no | `5000` | HTTP port |
| `FRAUD_RISK_THRESHOLD` | no | `50` | Risk score at or above which an order is held for review |
| `DELIVERY_MAX_RADIUS_KM` | no | `10` | Max distance between restaurant and partner for assignment |
| `ALLOW_ADMIN_SIGNUP` | no | `false` | If `true`, `/api/auth/register` accepts `role: "admin"`. **Local demos only.** |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | seed only | – | Credentials used by `npm run seed` |
| `DEMO_PASSWORD` | demo seed only | – | Password given to the demo accounts by `seedDemo.js` (min 8 chars) |

## 5. Project structure

```
.
├── src/
│   ├── server.js                 # entry point: env, DB connect, listen
│   ├── app.js                    # express app, route mounting
│   ├── config/db.js              # mongoose connection
│   ├── middleware/authMiddleware.js   # protect (JWT) + authorize(...roles)
│   ├── models/
│   │   ├── User.js  restaurant.js  Menu.js  Cart.js  order.js
│   │   ├── DeliveryPartner.js    # availability, load, GeoJSON location
│   │   ├── SurgeSetting.js       # admin-editable pricing rules (singleton)
│   │   ├── DeliveryQuote.js      # 5-minute fee quotes (TTL)
│   │   ├── ActivityLog.js        # behaviour events for fraud rules (90-day TTL)
│   │   ├── Notification.js       # persisted notifications
│   │   └── UserPreference.js     # taste profile for recommendations
│   ├── services/                 # business logic (no req/res)
│   │   ├── orderStatus.js        # states, transitions, role permissions
│   │   ├── orderService.js       # applyStatusChange: history, release partner, notify
│   │   ├── fraudService.js       # rule table, scoring, signal collection
│   │   ├── surgeService.js       # multiplier + fee maths, settings validation
│   │   ├── deliveryAssignmentService.js
│   │   ├── notificationService.js    # persist + SSE push
│   │   └── recommendationService.js  # profile update + scoring pipeline
│   ├── controllers/              # HTTP handlers
│   ├── routes/                   # route tables (auth, restaurant, menu, cart, order, admin, delivery, notifications)
│   ├── utils/                    # geo, fuzzy matcher, validators, restaurant payload whitelist
│   └── scripts/seedAdmin.js
├── tests/logic.test.js           # 11 tests, no database required
├── .env.example
└── package.json
```

## 6. Authentication and roles

Send the token on every protected request:

```
Authorization: Bearer <token>
```

| Role | Can do |
|---|---|
| `user` | Cart, place/cancel/pay orders, view own orders, search, recommendations, notifications |
| `restaurant` | Manage own restaurant and menu, see own orders, set `Restaurant Accepted` / `Preparing Food` / `Cancelled` |
| `delivery` | Set availability, receive/decline assignments, set `Out for Delivery` / `Delivered` on assigned orders |
| `admin` | Everything under `/api/admin/*`, any valid order status change, view any order |

Blocked users (`isblocked`) cannot log in or use a token. Users restricted by the fraud module can browse but cannot place orders until `restrictedUntil`.

Admins cannot be created through the API unless `ALLOW_ADMIN_SIGNUP=true`; use `npm run seed`.

## 7. API reference

All responses are JSON: `{ "success": true|false, ... }`. Errors carry a `message`.

### Auth
| Method | Path | Body | Notes |
|---|---|---|---|
| POST | `/api/auth/register` | `name, email, password, role?` | role: `user` (default), `restaurant`, `delivery` |
| POST | `/api/auth/login` | `email, password` | returns `token` |

### Restaurants and menu
| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/api/restaurants` | public | approved only; `?city=&page=&limit=` |
| GET | `/api/restaurants/search` | public | see [8.2](#82-advanced-restaurant-search) |
| GET | `/api/restaurants/recommendations/:userId` | any (own id, or admin) | see [8.6](#86-restaurant-recommendations) |
| POST | `/api/restaurants` | restaurant | one restaurant per owner; starts unapproved |
| GET | `/api/restaurants/my` | restaurant | |
| PUT | `/api/restaurants/:id` | restaurant (owner) | whitelisted fields only |
| POST | `/api/menu` | restaurant | owner's approved restaurant |
| GET | `/api/menu/:restaurantId` | public | `?isVeg=&minPrice=&maxPrice=&category=` (price filter needs both bounds) |
| PUT / DELETE | `/api/menu/:id` | restaurant (owner) | |

### Cart
| Method | Path | Body |
|---|---|---|
| POST | `/api/cart` | `menuItemId, quantity` (one restaurant at a time) |
| GET | `/api/cart` | |
| PUT | `/api/cart/:itemId` | `quantity` (0 removes) |
| DELETE | `/api/cart` | |

### Orders
| Method | Path | Role | Purpose |
|---|---|---|---|
| POST / GET | `/api/orders/calculate-delivery-fee` | user | Quote delivery fee (surge aware) |
| POST | `/api/orders/create` | user | Place order from cart (`POST /api/orders` is a legacy alias) |
| PUT / POST | `/api/orders/cancel/:orderId` | user | Cancel own order |
| GET | `/api/orders/my` | user | Own orders |
| POST | `/api/orders/verify` | user | Mock payment `{ orderId }` |
| GET | `/api/orders/restaurant` | restaurant | Orders of own restaurant (excludes ones under fraud review) |
| PUT | `/api/orders/update-status/:orderId` | restaurant, delivery, admin | Change status `{ status, note? }` (`PUT /:orderId/status` is a legacy alias) |
| GET | `/api/orders/:orderId` | owner, restaurant owner, assigned partner, admin | Order detail with partner info |

### Delivery partner
| Method | Path | Body |
|---|---|---|
| PUT | `/api/delivery/set-status` | `{ isAvailable, latitude?, longitude? }` (location required to go available) |
| POST | `/api/delivery/decline/:orderId` | – |
| GET | `/api/delivery/my-orders` | – |

### Notifications
| Method | Path | Notes |
|---|---|---|
| GET | `/api/notifications/stream` | Server-Sent Events stream |
| GET | `/api/notifications` | `?unread=true&limit=` |
| PUT | `/api/notifications/:id/read` | |

### Admin (`role: admin`)
| Method | Path | Purpose |
|---|---|---|
| GET | `/api/admin` | List users |
| PUT | `/api/admin/users/:id/block` | Toggle block |
| PUT | `/api/admin/restaurant/:id/approve` | Toggle approval |
| GET | `/api/admin/statistics` | Users, restaurants, orders, paid revenue |
| GET | `/api/admin/orders` | All orders |
| POST | `/api/admin/restaurants/create` | Create restaurant for an owner (`ownerId` required, auto-approved) |
| PUT | `/api/admin/restaurants/update/:restaurantId` | Update any restaurant (admin may set `rating`, `isApproved`) |
| GET / PUT | `/api/admin/surge-settings` | Read / update pricing rules |
| GET | `/api/admin/fraud/orders` | Flagged orders (see below) |
| PUT | `/api/admin/fraud/orders/:orderId/approve` | Release the order |
| PUT | `/api/admin/fraud/orders/:orderId/reject` | Reject the order |
| PUT | `/api/admin/fraud/orders/:orderId/restrict-user` | Reject + restrict the user |

## 8. Feature deep dives

### 8.1 Fraud detection and order validation

**Flow.** Every create and cancel is written to `ActivityLog`. On create, the user's prior activity is turned into signals and scored; at or above the threshold the order is saved with status `Under Review` and `fraud.reviewStatus = "pending"`. It is hidden from the restaurant, no partner is assigned and the restaurant is not notified until an admin approves. On cancel, cancellation and refund patterns are re-evaluated and the order is flagged for review (it stays cancelled).

**Rules** (signals count *prior* activity; points add up, capped at 100):

| Code | Condition | Points | Evaluated on |
|---|---|---|---|
| `RAPID_ORDERS` | 2+ prior orders in 10 min / 4+ | 30 / 55 | create |
| `REPEATED_CANCELLATIONS` | 3+ cancellations in 24 h / 5+ | 30 / 50 | create, cancel |
| `COUPON_ABUSE` | same coupon used 1+ times in 24 h / 3+ | 20 / 35 | create |
| `EXCESSIVE_REFUNDS` | 2+ refund requests in 30 days / 4+ | 30 / 50 | create, cancel |
| `NEW_ACCOUNT_HIGH_VALUE` | account < 24 h old and order >= 2000 | 15 | create |

A refund request is logged when a **paid** order is cancelled by the user. Restaurant- or admin-initiated cancellations do not count against the customer.

**Admin review**

```
GET /api/admin/fraud/orders?status=pending&minScore=50&page=1&limit=20
PUT /api/admin/fraud/orders/:orderId/approve        { "note": "verified by phone" }
PUT /api/admin/fraud/orders/:orderId/reject         { "note": "..." }
PUT /api/admin/fraud/orders/:orderId/restrict-user  { "hours": 48, "note": "..." }   # or { "permanent": true }
```

Each order can be reviewed once (a second attempt returns 409). Admin accounts cannot be restricted. Risk data (`fraud`) is only returned to admins.

### 8.2 Advanced restaurant search

```
GET /api/restaurants/search?q=piza&cuisine=indian,chinese&rating=4&minPrice=200&maxPrice=800&maxDeliveryTime=30&veg=true&city=Bangalore&sortBy=rating&page=1&limit=10
```

| Param | Meaning |
|---|---|
| `q` | Free text, matched fuzzily against name, cuisines, city, address |
| `cuisine` | Comma-separated; any match |
| `rating` | Minimum rating |
| `minPrice`, `maxPrice` | Range on `priceForTwo` |
| `maxDeliveryTime` | Max `avgDeliveryTime` in minutes |
| `veg=true` | Restaurants with vegetarian options (kept in sync when a veg menu item is added) |
| `city` | Case-insensitive exact match |
| `sortBy` | `relevance` (default with `q`), `popularity` (default without `q`), `rating`, `deliveryTime`, `priceLow`, `priceHigh` |
| `page`, `limit` | `limit` max 50 |

**How it works.** Structured filters run as an indexed `$match` in an aggregation pipeline (`$facet` for data + total). When `q` is present, matches are narrowed in MongoDB first (up to 2000 candidates) and then ranked in Node by a typo-tolerant matcher (exact > prefix > substring > edit distance), where **every query word must match**. Responses include `matchScore`. Invalid numbers or `sortBy` return 400.

Cuisines are stored lowercase so filters can use the index.

### 8.3 Dynamic surge pricing

```
fee        = (baseFee + distanceKm x perKmFee) x multiplier
multiplier = min(maxMultiplier, timeMultiplier x demandMultiplier)
```

- **Time**: highest matching peak window (local time via `utcOffsetMinutes`; start inclusive, end exclusive; windows may wrap midnight).
- **Demand**: number of non-cancelled orders in the same region (restaurant city) within the last `windowMinutes`; highest matching tier wins.
- **Distance**: restaurant to customer coordinates when `latitude`/`longitude` are supplied; otherwise 0.

Defaults: base 30, per-km 8, cap 2.5x, IST, Lunch 12-14 x1.3, Dinner 19-22 x1.5, demand window 15 min with tiers 10 orders x1.2, 20 x1.5, 40 x2.

```
POST /api/orders/calculate-delivery-fee   { "latitude": 12.97, "longitude": 77.59 }
-> { quoteId, expiresAt, deliveryFee, baseFee, distanceFee, distanceKm, surgeMultiplier, isSurge,
     surgeReason: { peak, timeMultiplier, demandMultiplier, recentOrdersInRegion } }

POST /api/orders/create   { "deliveryAddress": "...", "quoteId": "<quoteId>", "latitude": 12.97, "longitude": 77.59 }
```

A valid quote (5 minutes, same user and restaurant) is honoured at confirmation so the user pays what they saw; otherwise the fee is recomputed. The fee, multiplier and `itemsTotal` are stored on the order; `totalAmount = itemsTotal + deliveryFee`.

Admin configuration (partial updates; arrays replace the stored arrays):

```
PUT /api/admin/surge-settings
{
  "enabled": true, "baseFee": 40, "perKmFee": 10, "maxMultiplier": 2,
  "peakHours": [ { "label": "Dinner", "startHour": 19, "endHour": 23, "multiplier": 1.6 } ],
  "demand": { "windowMinutes": 10, "tiers": [ { "minOrders": 8, "multiplier": 1.2 } ] }
}
```

### 8.4 Smart delivery partner assignment

1. A partner sends `PUT /api/delivery/set-status { isAvailable: true, latitude, longitude }`.
2. When a non-flagged order is created (or approved by an admin), candidates are found with `$geoNear` around the restaurant, filtered to available partners with spare capacity (`activeOrders < maxActiveOrders`, default 2) within `DELIVERY_MAX_RADIUS_KM`.
3. Ranking score = `distanceKm + activeOrders x 1.5` (lower is better).
4. Capacity is claimed with a conditional atomic update before the order is touched, so two orders cannot grab the same last slot; on a lost race the next candidate is tried.
5. The order stores `deliveryPartner`, `assignmentStatus` and `partnerEtaMinutes` (25 km/h estimate); partner and customer are notified.
6. `POST /api/delivery/decline/:orderId` removes the partner (only before pickup), remembers them in `declinedBy` and reassigns automatically.
7. If nobody is available the order stays `Unassigned`; waiting orders are retried when a partner goes available or capacity is freed by a delivered/cancelled order.

If the restaurant has no coordinates, the least-loaded available partner is chosen instead.

### 8.5 Real-time order status and notifications

**Lifecycle**

```
Order Placed -> Restaurant Accepted -> Preparing Food -> Out for Delivery -> Delivered
        \______________ Cancelled (before Out for Delivery) ______________/
Under Review (fraud hold) -> Order Placed (approved) | Rejected
```

| Role | Statuses it may set | Extra rule |
|---|---|---|
| restaurant | Restaurant Accepted, Preparing Food, Cancelled | own restaurant's orders only |
| delivery | Out for Delivery, Delivered | assigned partner only |
| admin | any valid next status | may bypass the "partner assigned" check |
| user | cancel via `/cancel/:orderId` | until the kitchen starts preparing |

Moving to `Out for Delivery` requires an assigned partner (admins excepted). Illegal transitions return 400; `Under Review` orders return 409 until resolved through the fraud endpoints. Every change is appended to `statusHistory`, releases the partner on terminal states, bumps restaurant popularity on `Delivered`, and creates notifications.

**Live updates (SSE)**

```bash
curl -N -H "Authorization: Bearer $TOKEN" http://localhost:5000/api/notifications/stream
```
```
event: connected
data: {"userId":"..."}

event: notification
data: {"type":"ORDER_STATUS","title":"Order Preparing Food","message":"Your food is being prepared.","order":"...", ...}
```

Browsers' `EventSource` cannot set headers; use `fetch` streaming or an EventSource polyfill that supports headers. Notifications are also stored (`GET /api/notifications`) so nothing is lost while offline. Notification types: `ORDER_STATUS`, `NEW_ORDER`, `DELIVERY_ASSIGNED`, `PARTNER_ASSIGNED`.

### 8.6 Restaurant recommendations

Each order updates the user's `UserPreference` (cuisine counts, restaurant counts, favourite dishes by name). `GET /api/restaurants/recommendations/:userId?limit=10` then ranks approved restaurants in one aggregation:

| Signal | Weight | Meaning |
|---|---|---|
| Cuisine similarity | 0.35 | share of the user's orders in the restaurant's cuisines |
| Item affinity | 0.15 | favourite dishes this restaurant also sells (3 matches = max) |
| Rating | 0.20 | rating / 5 |
| Popularity | 0.15 | log-scaled completed orders |
| Interaction | 0.15 | how often the user ordered here |

Response: `{ personalised, count, data: [ { ...restaurant, recommendationScore, breakdown, reason } ] }`. Users with no history get a rating/popularity ranking (`personalised: false`). Users can only fetch their own recommendations; admins can fetch any.

## 9. Data models

| Model | Key fields |
|---|---|
| **User** | name, email, password (hidden), role, isblocked, restrictedUntil, restrictionReason |
| **Restaurant** | name, owner, city, address, rating, isApproved, cuisines[], priceForTwo, avgDeliveryTime, hasVegOptions, orderCount, location (GeoJSON) |
| **Menu** | restaurant, name, price, category, isVeg, isAvailable |
| **Cart** | user (unique), restaurant, items[], totalAmount |
| **Order** | user, restaurant, items[], itemsTotal, deliveryFee, surgeMultiplier, totalAmount, paymentStatus, refundStatus, orderStatus, statusHistory[], region, couponCode, deliveryPartner, assignmentStatus, declinedBy[], partnerEtaMinutes, fraud{riskScore, flagged, reasons[], reviewStatus, reviewedBy, reviewedAt, reviewNote} |
| **DeliveryPartner** | user (unique), isAvailable, activeOrders, maxActiveOrders, location (2dsphere) |
| **SurgeSetting** | baseFee, perKmFee, maxMultiplier, utcOffsetMinutes, peakHours[], demand{windowMinutes, tiers[]} |
| **DeliveryQuote** | user, restaurant, deliveryFee, surgeMultiplier, expiresAt (TTL) |
| **ActivityLog** | user, type, order, meta, createdAt (90-day TTL) |
| **Notification** | user, order, type, title, message, readAt |
| **UserPreference** | user, totalOrders, cuisines[], restaurants[], items[] |

Indexes: orders by user/restaurant/region/fraud/assignment, restaurants by city/cuisine/popularity and `2dsphere` location, partners by `2dsphere` location.

## 10. End-to-end demo walkthrough

```bash
B=http://localhost:5000
j() { curl -s -H 'Content-Type: application/json' "$@"; }

# Accounts (admin comes from `npm run seed`)
j -X POST $B/api/auth/register -d '{"name":"Rahul","email":"rahul@test.com","password":"123456","role":"user"}'
j -X POST $B/api/auth/register -d '{"name":"Amit","email":"amit@pizza.com","password":"123456","role":"restaurant"}'
j -X POST $B/api/auth/register -d '{"name":"Dev","email":"dev@test.com","password":"123456","role":"delivery"}'

# Log in as each (copy the tokens)
j -X POST $B/api/auth/login -d '{"email":"admin@example.com","password":"..."}'   # ADMIN_TOKEN
# likewise USER_TOKEN, REST_TOKEN, PARTNER_TOKEN

# Admin creates an approved, searchable restaurant for the owner (ownerId from GET /api/admin)
j -X POST $B/api/admin/restaurants/create -H "Authorization: Bearer $ADMIN_TOKEN" -d '{
  "ownerId":"<OWNER_ID>","name":"Pizza Palace","city":"Bangalore","address":"MG Road",
  "cuisines":["italian","pizza"],"priceForTwo":600,"avgDeliveryTime":25,"hasVegOptions":true,
  "rating":4.4,"latitude":12.9756,"longitude":77.6101}'

# Restaurant adds a menu item; user searches (note the typo) and fills the cart
j -X POST $B/api/menu -H "Authorization: Bearer $REST_TOKEN" -d '{"name":"Veg Margherita","price":299,"category":"Pizza","isVeg":true}'
j "$B/api/restaurants/search?q=piza&veg=true&rating=4"
j -X POST $B/api/cart -H "Authorization: Bearer $USER_TOKEN" -d '{"menuItemId":"<MENU_ID>","quantity":2}'

# Partner goes online near the restaurant
j -X PUT $B/api/delivery/set-status -H "Authorization: Bearer $PARTNER_TOKEN" -d '{"isAvailable":true,"latitude":12.98,"longitude":77.60}'

# Quote, order, pay
j -X POST $B/api/orders/calculate-delivery-fee -H "Authorization: Bearer $USER_TOKEN" -d '{"latitude":12.97,"longitude":77.59}'
j -X POST $B/api/orders/create -H "Authorization: Bearer $USER_TOKEN" -d '{"deliveryAddress":"Koramangala","quoteId":"<QUOTE_ID>","latitude":12.97,"longitude":77.59}'
j -X POST $B/api/orders/verify -H "Authorization: Bearer $USER_TOKEN" -d '{"orderId":"<ORDER_ID>"}'

# Kitchen and partner move the order along; user watches it
j -X PUT $B/api/orders/update-status/<ORDER_ID> -H "Authorization: Bearer $REST_TOKEN"    -d '{"status":"Restaurant Accepted"}'
j -X PUT $B/api/orders/update-status/<ORDER_ID> -H "Authorization: Bearer $REST_TOKEN"    -d '{"status":"Preparing Food"}'
j -X PUT $B/api/orders/update-status/<ORDER_ID> -H "Authorization: Bearer $PARTNER_TOKEN" -d '{"status":"Out for Delivery"}'
j -X PUT $B/api/orders/update-status/<ORDER_ID> -H "Authorization: Bearer $PARTNER_TOKEN" -d '{"status":"Delivered"}'
j $B/api/orders/<ORDER_ID> -H "Authorization: Bearer $USER_TOKEN"
j $B/api/restaurants/recommendations/<USER_ID> -H "Authorization: Bearer $USER_TOKEN"

# Trigger fraud review: place several orders within 10 minutes (or cancel repeatedly), then
j $B/api/admin/fraud/orders -H "Authorization: Bearer $ADMIN_TOKEN"
```

## 11. Testing

```bash
npm test
```

Runs 11 tests with Node's built-in runner and **no database**. They cover fuzzy matching, every fraud threshold, surge maths (time windows, midnight wrap, caps, disabled), settings validation, the status state machine, geo distance, payload whitelisting, schema validation, recommendation pipeline construction (including cold start), registration of every documented route, and 401/400 behaviour over real HTTP.

Not covered by automated tests: anything needing a live MongoDB (`$geoNear` assignment, aggregation results, atomic capacity claims) and the SSE stream. Verify those with the walkthrough above.

## 12. Security notes

- **Never commit real credentials.** `.env` is git-ignored. If a report or demo needs an admin login, seed a throwaway demo admin and delete it afterwards.
- Self-service admin registration is disabled by default.
- Restaurant and admin payloads are whitelisted, so clients cannot set `isApproved`, `rating`, `owner` or `orderCount` through ordinary endpoints.
- Customers never receive `fraud` data; order detail is limited to participants and admins.
- Delivery fees are always computed server-side (or from a server-issued, expiring quote).
- Set a long random `JWT_SECRET`, restrict CORS (`cors()` currently allows all origins) and add rate limiting before any public deployment.

## 13. Known limitations

- **Coupons**: there is no discount engine; only reuse of `couponCode` is tracked for fraud.
- **Payments**: `/api/orders/verify` is a mock; refunds are only marked `Requested`.
- **Real-time**: SSE rather than WebSockets (server to client only).
- **Fuzzy search** ranks at most 2000 pre-filtered candidates in Node; for very large catalogues move it to Atlas Search or a search engine.
- **Surge region** is the restaurant city, not a finer geo grid.
- **Recommendation profile** updates on order creation, so later-cancelled orders still count.
- Not yet implemented: user email uniqueness, menu update field whitelisting, rate limiting, request schema validation library.

## 14. Migration notes

- Order statuses were renamed: `Pending` -> `Order Placed`, `Confirmed` -> `Restaurant Accepted`, `Preparing` -> `Preparing Food`. Update existing order documents before running against old data.
- Existing restaurants have no `cuisines`, `location`, `priceForTwo` or `avgDeliveryTime`; they appear in search but match few filters until updated (`PUT /api/admin/restaurants/update/:restaurantId`).
- Delivery partners need a `delivery` role account and must call `set-status` with their location before they can receive orders.
