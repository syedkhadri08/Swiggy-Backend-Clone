process.env.JWT_SECRET = "test";
const test = require("node:test");
const assert = require("node:assert/strict");

const { fuzzyScore } = require("../src/utils/fuzzy");
const { scoreRisk } = require("../src/services/fraudService");
const { computeMultiplier, computeFee, validateSettingsPatch } = require("../src/services/surgeService");
const { STATUS, canTransition } = require("../src/services/orderStatus");
const { buildPipeline } = require("../src/services/recommendationService");
const { haversineKm } = require("../src/utils/geo");
const { buildRestaurantPayload } = require("../src/utils/restaurantPayload");
const Order = require("../src/models/order");
const Restaurant = require("../src/models/restaurant");
const SurgeSetting = require("../src/models/SurgeSetting");
const app = require("../src/app");

const calm = { ordersLast10Min: 0, cancellationsLast24h: 0, refundRequestsLast30d: 0, sameCouponUsesLast24h: 0, accountAgeHours: 1000, orderValue: 300 };

test("fuzzy: typos and partial keywords match, unrelated does not", () => {
  const f = (q) => fuzzyScore(q, [{ text: "Pizza Palace", weight: 1 }, { text: "italian", weight: 0.85 }]);
  assert.ok(f("piza") >= 0.45, "typo");
  assert.ok(f("pizz") >= 0.45, "prefix");
  assert.ok(f("palce") >= 0.45, "typo 2");
  assert.equal(f("pizza palace"), 1, "exact tokens score 1");
  assert.ok(f("pizza palce") < 1, "typo scores below exact");
  assert.equal(f("sushi"), 0);
  assert.equal(f("pizza sushi"), 0, "all tokens must match");
});

test("fraud: calm user scores 0; thresholds flag at 50", () => {
  assert.equal(scoreRisk(calm).flagged, false);
  assert.equal(scoreRisk({ ...calm, ordersLast10Min: 2 }).riskScore, 30);
  assert.equal(scoreRisk({ ...calm, ordersLast10Min: 2 }).flagged, false);
  assert.equal(scoreRisk({ ...calm, ordersLast10Min: 4 }).flagged, true);
  const combo = scoreRisk({ ...calm, ordersLast10Min: 2, sameCouponUsesLast24h: 1 });
  assert.equal(combo.riskScore, 50);
  assert.equal(combo.flagged, true);
  assert.deepEqual(combo.reasons.map((r) => r.code), ["RAPID_ORDERS", "COUPON_ABUSE"]);
  assert.equal(scoreRisk({ ...calm, refundRequestsLast30d: 2, cancellationsLast24h: 3 }, "cancel").flagged, true);
  assert.equal(scoreRisk({ ...calm, ordersLast10Min: 9 }, "cancel").riskScore, 0, "rapid orders ignored on cancel");
  assert.equal(scoreRisk({ ...calm, ordersLast10Min: 9, cancellationsLast24h: 9, refundRequestsLast30d: 9, sameCouponUsesLast24h: 9 }).riskScore <= 100, true);
  assert.equal(scoreRisk({ ...calm, accountAgeHours: 2, orderValue: 2500 }).riskScore, 15);
});

test("surge: time, demand, cap, midnight wrap, disabled", () => {
  const s = new SurgeSetting().toObject(); // defaults: lunch 12-14 x1.3, dinner 19-22 x1.5, IST
  const at = (h, m = 0) => new Date(Date.UTC(2026, 11, 5, h, m) - 330 * 60000); // local IST h:m
  assert.equal(computeMultiplier(s, at(10), 0).multiplier, 1);
  assert.equal(computeMultiplier(s, at(13), 0).multiplier, 1.3);
  assert.equal(computeMultiplier(s, at(14), 0).multiplier, 1, "end exclusive");
  assert.equal(computeMultiplier(s, at(20), 0).multiplier, 1.5);
  assert.equal(computeMultiplier(s, at(10), 25).multiplier, 1.5, "demand tier 20+");
  assert.equal(computeMultiplier(s, at(20), 45).multiplier, 2.5, "1.5*2=3 capped at 2.5");
  assert.equal(computeMultiplier({ ...s, enabled: false }, at(20), 99).multiplier, 1);
  const night = { ...s, peakHours: [{ label: "Late", startHour: 23, endHour: 2, multiplier: 1.4 }] };
  assert.equal(computeMultiplier(night, at(0, 30), 0).multiplier, 1.4);
  assert.equal(computeMultiplier(night, at(23, 30), 0).multiplier, 1.4);
  assert.equal(computeMultiplier(night, at(3), 0).multiplier, 1);
  assert.deepEqual(computeFee(s, 5, 1.5), { baseFee: 30, distanceFee: 40, deliveryFee: 105 });
});

test("surge settings validation rejects bad input", () => {
  assert.ok(validateSettingsPatch({ baseFee: -1 }).errors.length);
  assert.ok(validateSettingsPatch({ maxMultiplier: 0.5 }).errors.length);
  assert.ok(validateSettingsPatch({ peakHours: [{ startHour: 30, endHour: 2, multiplier: 2 }] }).errors.length);
  const ok = validateSettingsPatch({ baseFee: 40, demand: { windowMinutes: 10, tiers: [{ minOrders: 5, multiplier: 1.2 }] } });
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.value.baseFee, 40);
});

test("status machine", () => {
  assert.ok(canTransition(STATUS.PLACED, STATUS.ACCEPTED));
  assert.ok(canTransition(STATUS.OUT_FOR_DELIVERY, STATUS.DELIVERED));
  assert.ok(!canTransition(STATUS.PLACED, STATUS.DELIVERED));
  assert.ok(!canTransition(STATUS.DELIVERED, STATUS.CANCELLED));
  assert.ok(!canTransition(STATUS.UNDER_REVIEW, STATUS.ACCEPTED));
  assert.ok(!canTransition(STATUS.PREPARING, STATUS.PLACED));
});

test("geo: haversine Bangalore MG Road -> Indiranagar ~ 3-5km", () => {
  const d = haversineKm([77.6101, 12.9756], [77.6408, 12.9784]);
  assert.ok(d > 3 && d < 4, String(d));
});

test("restaurant payload whitelists fields", () => {
  const { data } = buildRestaurantPayload({ name: "X", isApproved: true, rating: 5, owner: "abc", orderCount: 99, cuisine: "Indian, Chinese", latitude: 12.9, longitude: 77.6 });
  assert.deepEqual(Object.keys(data).sort(), ["cuisines", "location", "name"]);
  assert.deepEqual(data.cuisines, ["indian", "chinese"]);
  assert.equal(buildRestaurantPayload({ isApproved: true, rating: 4 }, { admin: true }).data.isApproved, true);
  assert.ok(buildRestaurantPayload({ latitude: 999, longitude: 0 }).error);
});

test("models validate (no DB needed)", () => {
  const o = new Order({ user: "6570a1b2c3d4e5f607182930", restaurant: "6570a1b2c3d4e5f607182931", totalAmount: 10, deliveryAddress: "x" });
  assert.equal(o.validateSync(), undefined);
  assert.equal(o.orderStatus, "Order Placed");
  o.orderStatus = "Pending";
  assert.ok(o.validateSync(), "old status values are rejected");
  const r = new Restaurant({ name: "a", owner: "6570a1b2c3d4e5f607182930", city: "c", address: "a", cuisines: [" Indian ", "CHINESE"] });
  assert.deepEqual([...r.cuisines], ["indian", "chinese"]);
  assert.equal(r.location?.coordinates, undefined, "no empty coords that break 2dsphere");
});

test("recommendation pipeline is well-formed and handles cold start", () => {
  const profile = {
    totalOrders: 3,
    cuisines: [{ name: "indian", count: 3 }, { name: "chinese", count: 1 }],
    restaurants: [{ restaurant: "6570a1b2c3d4e5f607182930", count: 2 }],
    items: [{ name: "paneer tikka", count: 4 }],
  };
  const p = buildPipeline(profile, 50, 5);
  assert.equal(p[0].$match.isApproved, true);
  assert.equal(p.find((s) => s.$limit).$limit, 5);
  JSON.stringify(buildPipeline(null, 0, 5)); // cold start must not throw
});

test("routes: every endpoint from the spec is registered", () => {
  const routes = [];
  const walk = (stack, prefix = "") => {
    for (const l of stack) {
      if (l.route) for (const m of Object.keys(l.route.methods)) routes.push(`${m.toUpperCase()} ${prefix}${l.route.path}`);
      else if (l.name === "router" && l.handle.stack) {
        const mount = l.matchers?.[0]?.("") ; // express 5 layer
        walk(l.handle.stack, prefix + (l.__mount || ""));
      }
    }
  };
  // Express 5 doesn't expose mount paths on layers, so inspect each router module directly.
  const mods = {
    "/api/orders": require("../src/routes/orderRoutes"),
    "/api/admin": require("../src/routes/AdminRoutes"),
    "/api/restaurants": require("../src/routes/restaurantRoute"),
    "/api/delivery": require("../src/routes/deliveryRoutes"),
    "/api/notifications": require("../src/routes/notificationRoutes"),
  };
  for (const [prefix, r] of Object.entries(mods)) for (const l of r.stack) if (l.route) for (const m of Object.keys(l.route.methods)) routes.push(`${m.toUpperCase()} ${prefix}${l.route.path}`);
  const need = [
    "POST /api/orders/create", "PUT /api/orders/cancel/:orderId", "GET /api/admin/fraud/orders",
    "PUT /api/admin/fraud/orders/:orderId/approve", "PUT /api/admin/fraud/orders/:orderId/reject", "PUT /api/admin/fraud/orders/:orderId/restrict-user",
    "GET /api/restaurants/search", "POST /api/admin/restaurants/create", "PUT /api/admin/restaurants/update/:restaurantId",
    "POST /api/orders/calculate-delivery-fee", "GET /api/admin/surge-settings", "PUT /api/admin/surge-settings",
    "PUT /api/delivery/set-status", "GET /api/orders/:orderId", "POST /api/delivery/decline/:orderId",
    "PUT /api/orders/update-status/:orderId", "GET /api/restaurants/recommendations/:userId", "GET /api/notifications/stream",
  ];
  for (const n of need) assert.ok(routes.includes(n), `missing ${n}`);
  // static paths must be declared before the catch-all /:orderId
  const order = mods["/api/orders"].stack.filter((l) => l.route).map((l) => l.route.path);
  assert.ok(order.indexOf("/my") < order.indexOf("/:orderId"));
  assert.ok(order.indexOf("/restaurant") < order.indexOf("/:orderId"));
});

test("HTTP: unauthenticated and wrong-role access is rejected (no DB)", async () => {
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    for (const [m, p] of [["POST", "/api/orders/create"], ["GET", "/api/admin/fraud/orders"], ["PUT", "/api/delivery/set-status"], ["GET", "/api/orders/abc"], ["GET", "/api/notifications/stream"], ["GET", "/api/restaurants/recommendations/abc"]]) {
      const r = await fetch(base + p, { method: m });
      assert.equal(r.status, 401, `${m} ${p}`);
    }
    const open = await fetch(base + "/api/restaurants/search?rating=abc");
    assert.equal(open.status, 400, "search is public and validates input");
    const sortBad = await fetch(base + "/api/restaurants/search?sortBy=nonsense");
    assert.equal(sortBad.status, 400);
  } finally {
    server.close();
  }
});
