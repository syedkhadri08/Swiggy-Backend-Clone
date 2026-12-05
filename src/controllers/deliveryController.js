const DeliveryPartner = require("../models/DeliveryPartner");
const Order = require("../models/order");
const { STATUS } = require("../services/orderStatus");
const { assignPartner, releasePartner, assignPendingOrders, ASSIGNABLE_STATUSES } = require("../services/deliveryAssignmentService");
const { toPoint } = require("../utils/geo");
const { isValidId } = require("../utils/validators");

const fail = (res, code, message) => res.status(code).json({ success: false, message });

// PUT /api/delivery/set-status   { isAvailable: boolean, latitude?, longitude? }
exports.setStatus = async (req, res) => {
  try {
    const { isAvailable } = req.body;
    if (typeof isAvailable !== "boolean") return fail(res, 400, "isAvailable must be a boolean");

    const set = { isAvailable };
    if (req.body.latitude !== undefined || req.body.longitude !== undefined) {
      const p = toPoint(req.body.latitude, req.body.longitude);
      if (!p) return fail(res, 400, "latitude/longitude must be valid coordinates");
      set.location = p;
      set.lastLocationAt = new Date();
    }
    const existing = await DeliveryPartner.findOne({ user: req.user._id });
    if (isAvailable && !set.location && !existing?.location?.coordinates?.length) {
      return fail(res, 400, "Share your location (latitude, longitude) to go available");
    }
    const partner = await DeliveryPartner.findOneAndUpdate(
      { user: req.user._id },
      { $set: set },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
    );
    const newlyAssigned = isAvailable ? await assignPendingOrders() : 0;
    res.status(200).json({ success: true, data: partner, ordersAssignedNow: newlyAssigned });
  } catch (error) {
    fail(res, 500, error.message);
  }
};

// POST /api/delivery/decline/:orderId   -> backend reassigns automatically
exports.declineOrder = async (req, res) => {
  try {
    const { orderId } = req.params;
    if (!isValidId(orderId)) return fail(res, 400, "Invalid order id");
    const partner = await DeliveryPartner.findOne({ user: req.user._id });
    if (!partner) return fail(res, 404, "Delivery profile not found");

    // Atomic: only the currently assigned partner can decline, and only before pickup.
    const order = await Order.findOneAndUpdate(
      { _id: orderId, deliveryPartner: partner._id, orderStatus: { $in: ASSIGNABLE_STATUSES } },
      { $set: { deliveryPartner: null, assignmentStatus: "Unassigned" }, $addToSet: { declinedBy: partner._id }, $unset: { partnerEtaMinutes: "" } },
      { returnDocument: "after" },
    );
    if (!order) return fail(res, 400, "Order is not assigned to you or can no longer be declined");

    await releasePartner(partner._id);
    const reassigned = await assignPartner(order._id);
    res.status(200).json({
      success: true,
      message: reassigned ? "Order declined and reassigned" : "Order declined; waiting for another available partner",
      reassigned: !!reassigned,
    });
  } catch (error) {
    fail(res, 500, error.message);
  }
};

// GET /api/delivery/my-orders
exports.myOrders = async (req, res) => {
  try {
    const partner = await DeliveryPartner.findOne({ user: req.user._id });
    if (!partner) return res.status(200).json({ success: true, data: [] });
    const orders = await Order.find({
      deliveryPartner: partner._id,
      orderStatus: { $in: [STATUS.PLACED, STATUS.ACCEPTED, STATUS.PREPARING, STATUS.OUT_FOR_DELIVERY] },
    })
      .select("-fraud")
      .populate("restaurant", "name address location")
      .sort({ createdAt: 1 });
    res.status(200).json({ success: true, data: orders });
  } catch (error) {
    fail(res, 500, error.message);
  }
};
