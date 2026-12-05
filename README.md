# Clone of Swiggy Backend System 

## New features

Setup: copy `.env.example` to `.env`, run `npm test` (logic tests, no DB needed), create an admin with
`ADMIN_EMAIL=... ADMIN_PASSWORD=... npm run seed`. `POST /api/auth/register` no longer accepts `role: "admin"`
(set `ALLOW_ADMIN_SIGNUP=true` for local demos only). Roles: `user`, `restaurant`, `delivery`, `admin`.

| Feature | Endpoints |
|---|---|
| Fraud detection | `POST /api/orders/create`, `PUT\|POST /api/orders/cancel/:orderId`, admin: `GET /api/admin/fraud/orders?status=pending\|approved\|rejected\|restricted\|all`, `PUT /api/admin/fraud/orders/:orderId/approve\|reject\|restrict-user` |
| Search | `GET /api/restaurants/search?q=&cuisine=&rating=&minPrice=&maxPrice=&maxDeliveryTime=&veg=true&city=&sortBy=&page=&limit=`; admin: `POST /api/admin/restaurants/create`, `PUT /api/admin/restaurants/update/:restaurantId` |
| Surge pricing | `POST\|GET /api/orders/calculate-delivery-fee`, admin: `GET\|PUT /api/admin/surge-settings` |
| Delivery assignment | `PUT /api/delivery/set-status`, `POST /api/delivery/decline/:orderId`, `GET /api/delivery/my-orders`, `GET /api/orders/:orderId` |
| Order status + notifications | `PUT /api/orders/update-status/:orderId`, `GET /api/orders/:orderId`, `GET /api/notifications/stream` (SSE), `GET /api/notifications`, `PUT /api/notifications/:id/read` |
| Recommendations | `GET /api/restaurants/recommendations/:userId` |

Order statuses: `Order Placed -> Restaurant Accepted -> Preparing Food -> Out for Delivery -> Delivered`, plus `Cancelled`,
`Under Review` and `Rejected` (fraud). Restaurants set Accepted/Preparing, the assigned delivery partner sets Out for Delivery/Delivered, admins can set any.

Fraud rules (score >= `FRAUD_RISK_THRESHOLD`, default 50, holds the order as `Under Review`): 3rd+ order in 10 min (+30, 5th+ +55),
3+ cancellations/24h (+30, 5+ +50), same coupon reused within 24h (+20, 3+ prior +35), 2+ refund requests/30d (+30, 4+ +50),
account < 24h old ordering >= 2000 (+15). Coupons have no discount engine in this project; only `couponCode` reuse is tracked.

Notes: real-time uses Server-Sent Events (`socket.io`/`ws` are not installed); send the `Authorization` header (use `fetch` streaming or an EventSource polyfill).
Fuzzy search filters in MongoDB, then fuzzy-ranks up to 2000 candidates in Node. Cuisines are stored lowercase.
Order statuses changed names (`Pending`/`Confirmed`/`Preparing` -> `Order Placed`/`Restaurant Accepted`/`Preparing Food`): migrate any existing orders.
