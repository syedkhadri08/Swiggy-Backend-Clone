const Order = require("../models/order");
const Cart = require("../models/Cart");
const Restaurant = require("../models/restaurant");
const DeliveryPartner = require("../models/DeliveryPartner");
const DeliveryQuote = require("../models/DeliveryQuote");
const { STATUS, ROLE_ALLOWED, USER_CANCELLABLE, canTransition } = require("../services/orderStatus");
const { quoteDeliveryFee } = require("../services/surgeService");
const fraud = require("../services/fraudService");
const { assignPartner } = require("../services/deliveryAssignmentService");
const { applyStatusChange } = require("../services/orderService");
const { notifyUser } = require("../services/notificationService");
const { updatePreferenceProfile } = require("../services/recommendationService");
const { isValidId } = require("../utils/validators");
const { toPoint } = require("../utils/geo");

const QUOTE_TTL_MS = 5 * 60 * 1000;
const fail = (res, code, message) => res.status(code).json({ success: false, message });

// ---------------------------------------------------------------- delivery fee
// POST/GET /api/orders/calculate-delivery-fee   { latitude?, longitude?, restaurantId? }
exports.calculateDeliveryFee = async (req, res) => {
  try {
    const src = { ...req.query, ...req.body };
    let restaurant;
    if (src.restaurantId) {
      if (!isValidId(src.restaurantId)) return fail(res, 400, "Invalid restaurantId");
      restaurant = await Restaurant.findById(src.restaurantId);
    } else {
      const cart = await Cart.findOne({ user: req.user._id });
      if (!cart) return fail(res, 400, "Cart is empty and no restaurantId was given");
      restaurant = await Restaurant.findById(cart.restaurant);
    }
    if (!restaurant || !restaurant.isApproved) return fail(res, 404, "Restaurant not available");

    let coords;
    if (src.latitude !== undefined || src.longitude !== undefined) {
      const p = toPoint(src.latitude, src.longitude);
      if (!p) return fail(res, 400, "latitude/longitude must be valid coordinates");
      coords = p.coordinates;
    }
    const q = await quoteDeliveryFee(restaurant, coords);
    const quote = await DeliveryQuote.create({
      user: req.user._id,
      restaurant: restaurant._id,
      deliveryFee: q.deliveryFee,
      surgeMultiplier: q.multiplier,
      distanceKm: q.distanceKm,
      expiresAt: new Date(Date.now() + QUOTE_TTL_MS),
    });
    res.status(200).json({
      success: true,
      data: {
        quoteId: quote._id,
        expiresAt: quote.expiresAt,
        deliveryFee: q.deliveryFee,
        baseFee: q.baseFee,
        distanceFee: q.distanceFee,
        distanceKm: q.distanceKm,
        surgeMultiplier: q.multiplier,
        isSurge: q.isSurge,
        surgeReason: { peak: q.peakLabel, timeMultiplier: q.timeMultiplier, demandMultiplier: q.demandMultiplier, recentOrdersInRegion: q.regionOrderCount },
      },
    });
  } catch (error) {
    fail(res, 500, error.message);
  }
};

// ---------------------------------------------------------------- create
// POST /api/orders/create   { deliveryAddress, latitude?, longitude?, couponCode?, quoteId? }
exports.createOrder = async (req, res) => {
  try {
    const { deliveryAddress, couponCode, quoteId } = req.body;
    if (!deliveryAddress || !String(deliveryAddress).trim()) return fail(res, 400, "deliveryAddress is required");

    if (req.user.restrictedUntil && req.user.restrictedUntil > new Date()) {
      return fail(res, 403, `Ordering is temporarily restricted on this account until ${req.user.restrictedUntil.toISOString()}`);
    }

    let deliveryLocation;
    if (req.body.latitude !== undefined || req.body.longitude !== undefined) {
      deliveryLocation = toPoint(req.body.latitude, req.body.longitude);
      if (!deliveryLocation) return fail(res, 400, "latitude/longitude must be valid coordinates");
    }

    const cart = await Cart.findOne({ user: req.user._id }).populate("items.menuItem").populate("restaurant");
    if (!cart || cart.items.length === 0) return fail(res, 400, "Cart is empty");
    if (!cart.restaurant.isApproved) return fail(res, 400, "Restaurant not approved");
    if (cart.items.some((i) => !i.menuItem || !i.menuItem.isAvailable)) {
      return fail(res, 400, "Some items in your cart are no longer available");
    }

    const items = cart.items.map((item) => ({
      menuItem: item.menuItem._id,
      name: item.menuItem.name,
      price: item.menuItem.price,
      quantity: item.quantity,
    }));
    const itemsTotal = items.reduce((t, i) => t + i.price * i.quantity, 0);

    // Delivery fee: honour a valid unexpired quote, otherwise price it now.
    let deliveryFee, surgeMultiplier;
    const quote =
      quoteId && isValidId(quoteId)
        ? await DeliveryQuote.findOne({ _id: quoteId, user: req.user._id, restaurant: cart.restaurant._id, expiresAt: { $gt: new Date() } })
        : null;
    if (quote) {
      deliveryFee = quote.deliveryFee;
      surgeMultiplier = quote.surgeMultiplier;
    } else {
      const q = await quoteDeliveryFee(cart.restaurant, deliveryLocation?.coordinates);
      deliveryFee = q.deliveryFee;
      surgeMultiplier = q.multiplier;
    }
    const totalAmount = Math.round((itemsTotal + deliveryFee) * 100) / 100;

    // Fraud evaluation (based on activity BEFORE this order)
    const code = couponCode ? String(couponCode).trim().toUpperCase() : undefined;
    const signals = await fraud.collectSignals(req.user, { couponCode: code, orderValue: totalAmount });
    const risk = fraud.scoreRisk(signals, "create");

    const initial = risk.flagged ? STATUS.UNDER_REVIEW : STATUS.PLACED;
    const order = await Order.create({
      user: req.user._id,
      restaurant: cart.restaurant._id,
      items,
      itemsTotal,
      deliveryFee,
      surgeMultiplier,
      totalAmount,
      deliveryAddress: String(deliveryAddress).trim(),
      deliveryLocation: deliveryLocation || undefined,
      region: cart.restaurant.city,
      couponCode: code,
      orderStatus: initial,
      statusHistory: [{ status: initial, changedBy: req.user._id, role: "user" }],
      fraud: {
        riskScore: risk.riskScore,
        flagged: risk.flagged,
        reasons: risk.reasons,
        reviewStatus: risk.flagged ? "pending" : "none",
      },
    });

    await fraud.record(req.user._id, "ORDER_CREATED", order._id);
    if (code) await fraud.record(req.user._id, "COUPON_USED", order._id, { code });
    await Cart.findOneAndDelete({ user: req.user._id });
    await updatePreferenceProfile(req.user._id, cart.restaurant, items).catch((e) => console.error("preference update:", e.message));

    let assigned = null;
    if (!risk.flagged) {
      await notifyUser(order.user, { type: "ORDER_STATUS", title: "Order Placed", message: "Your order has been placed.", order: order._id, data: { orderId: order._id, status: initial } });
      await notifyUser(cart.restaurant.owner, { type: "NEW_ORDER", title: "New order", message: `New order worth ${totalAmount}.`, order: order._id });
      assigned = await assignPartner(order._id).catch((e) => (console.error("assignPartner:", e.message), null));
    } else {
      await notifyUser(order.user, { type: "ORDER_STATUS", title: "Order under review", message: "Your order is being reviewed and will be confirmed shortly.", order: order._id, data: { orderId: order._id, status: initial } });
    }

    const out = (await Order.findById(order._id).select("-fraud")).toObject();
    res.status(201).json({
      success: true,
      message: risk.flagged ? "Order received and is under review" : "Order placed successfully",
      data: { ...out, deliveryPartnerAssigned: !!assigned },
    });
  } catch (error) {
    fail(res, 500, error.message);
  }
};

// ---------------------------------------------------------------- cancel
// PUT|POST /api/orders/cancel/:orderId
exports.cancelOrder = async (req, res) => {
  try {
    const { orderId } = req.params;
    if (!isValidId(orderId)) return fail(res, 400, "Invalid order id");
    const order = await Order.findOne({ _id: orderId, user: req.user._id });
    if (!order) return fail(res, 404, "Order not found");
    if (!USER_CANCELLABLE.includes(order.orderStatus)) {
      return fail(res, 400, `Order cannot be cancelled once it is "${order.orderStatus}"`);
    }

    const wasPaid = order.paymentStatus === "Paid";
    await applyStatusChange(order, STATUS.CANCELLED, { id: req.user._id, role: "user" }, req.body?.reason);

    // Record behaviour, then evaluate cancellation / refund patterns including this one.
    await fraud.record(req.user._id, "ORDER_CANCELLED", order._id);
    if (wasPaid) await fraud.record(req.user._id, "REFUND_REQUESTED", order._id);
    const signals = await fraud.collectSignals(req.user, { orderValue: order.totalAmount });
    const risk = fraud.scoreRisk(signals, "cancel");
    if (risk.flagged && order.fraud.reviewStatus !== "pending") {
      order.fraud.riskScore = Math.max(order.fraud.riskScore || 0, risk.riskScore);
      order.fraud.flagged = true;
      order.fraud.reviewStatus = "pending";
      order.fraud.reasons = [...(order.fraud.reasons || []), ...risk.reasons];
      await order.save();
    }

    res.status(200).json({
      success: true,
      message: wasPaid ? "Order cancelled. Refund requested." : "Order cancelled",
      data: { orderId: order._id, orderStatus: order.orderStatus, refundStatus: order.refundStatus },
    });
  } catch (error) {
    fail(res, 500, error.message);
  }
};

// ---------------------------------------------------------------- reads
const publicShape = (order) => {
  const o = order.toObject ? order.toObject() : order;
  delete o.fraud; // risk data is admin-only
  return o;
};

// GET /api/orders/:orderId  (owner, restaurant owner, assigned partner, admin)
exports.getOrderById = async (req, res) => {
  try {
    const { orderId } = req.params;
    if (!isValidId(orderId)) return fail(res, 400, "Invalid order id");
    const order = await Order.findById(orderId)
      .populate("restaurant", "name address owner location")
      .populate({ path: "deliveryPartner", select: "user location lastLocationAt", populate: { path: "user", select: "name" } });
    if (!order) return fail(res, 404, "Order not found");

    const uid = String(req.user._id);
    const role = req.user.role;
    const allowed =
      role === "admin" ||
      String(order.user) === uid ||
      String(order.restaurant?.owner) === uid ||
      String(order.deliveryPartner?.user?._id) === uid;
    if (!allowed) return fail(res, 403, "Forbidden");

    const data = role === "admin" ? order.toObject() : publicShape(order);
    if (data.restaurant) delete data.restaurant.owner;
    res.status(200).json({ success: true, data });
  } catch (error) {
    fail(res, 500, error.message);
  }
};

exports.getMyOrders = async (req, res) => {
  try {
    const orders = await Order.find({ user: req.user._id }).select("-fraud").sort({ createdAt: -1 });
    res.status(200).json({ success: true, data: orders });
  } catch (error) {
    fail(res, 500, error.message);
  }
};

exports.getRestaurantOrders = async (req, res) => {
  try {
    const rest = await Restaurant.findOne({ owner: req.user._id });
    if (!rest) return fail(res, 404, "Restaurant not found");
    // Orders held for fraud review are not shown to the kitchen yet.
    const orders = await Order.find({ restaurant: rest._id, orderStatus: { $ne: STATUS.UNDER_REVIEW } })
      .select("-fraud")
      .sort({ createdAt: -1 });
    res.status(200).json({ success: true, data: orders });
  } catch (error) {
    fail(res, 500, error.message);
  }
};

// ---------------------------------------------------------------- payment (mock)
exports.mockPayment = async (req, res) => {
  try {
    const { orderId } = req.body;
    if (!isValidId(orderId)) return fail(res, 400, "Invalid orderId");
    const order = await Order.findOne({ _id: orderId, user: req.user._id });
    if (!order) return fail(res, 404, "Order not found");
    if ([STATUS.CANCELLED, STATUS.REJECTED].includes(order.orderStatus)) return fail(res, 400, `Cannot pay for a ${order.orderStatus.toLowerCase()} order`);
    if (order.paymentStatus === "Paid") return fail(res, 400, "Order already paid");
    order.paymentStatus = "Paid";
    await order.save();
    res.status(200).json({ success: true, message: "Mock payment successful" });
  } catch (error) {
    fail(res, 500, error.message);
  }
};

// ---------------------------------------------------------------- status updates
// PUT /api/orders/update-status/:orderId   { status, note? }
exports.updateOrderStatus = async (req, res) => {
  try {
    const orderId = req.params.orderId || req.params.id;
    const { status, note } = req.body;
    if (!isValidId(orderId)) return fail(res, 400, "Invalid order id");
    if (!Object.values(STATUS).includes(status)) {
      return fail(res, 400, `status must be one of: ${ROLE_ALLOWED[req.user.role].join(", ")}`);
    }
    const role = req.user.role;
    if (!ROLE_ALLOWED[role]?.includes(status)) {
      return fail(res, 403, `Role "${role}" cannot set status "${status}"`);
    }

    const order = await Order.findById(orderId);
    if (!order) return fail(res, 404, "Order not found");

    if (role === "restaurant") {
      const rest = await Restaurant.findOne({ owner: req.user._id });
      if (!rest || String(rest._id) !== String(order.restaurant)) return fail(res, 403, "Not authorized");
    } else if (role === "delivery") {
      const partner = await DeliveryPartner.findOne({ user: req.user._id });
      if (!partner || String(order.deliveryPartner) !== String(partner._id)) return fail(res, 403, "Order is not assigned to you");
    }

    if (order.orderStatus === STATUS.UNDER_REVIEW) return fail(res, 409, "Order is under fraud review; resolve it via the admin fraud endpoints");
    if (!canTransition(order.orderStatus, status)) {
      return fail(res, 400, `Cannot move order from "${order.orderStatus}" to "${status}"`);
    }
    if (status === STATUS.OUT_FOR_DELIVERY && !order.deliveryPartner && role !== "admin") {
      return fail(res, 400, "No delivery partner is assigned yet");
    }

    await applyStatusChange(order, status, { id: req.user._id, role }, note);
    res.status(200).json({ success: true, message: "Order status updated", data: publicShape(order) });
  } catch (error) {
    fail(res, 500, error.message);
  }
};
