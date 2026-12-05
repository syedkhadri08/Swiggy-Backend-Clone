const Order = require("../models/order");
const User = require("../models/User");
const { STATUS, TERMINAL } = require("../services/orderStatus");
const { applyStatusChange } = require("../services/orderService");
const { assignPartner } = require("../services/deliveryAssignmentService");
const { notifyUser } = require("../services/notificationService");
const Restaurant = require("../models/restaurant");
const { isValidId, clampInt } = require("../utils/validators");

const fail = (res, code, message) => res.status(code).json({ success: false, message });

// GET /api/admin/fraud/orders?status=pending|approved|rejected|restricted|all&minScore=&page=&limit=
exports.listFlaggedOrders = async (req, res) => {
  try {
    const { status = "pending", minScore } = req.query;
    const page = clampInt(req.query.page, 1, 1, 10000);
    const limit = clampInt(req.query.limit, 20, 1, 100);
    const q = { "fraud.flagged": true };
    if (status !== "all") {
      if (!["pending", "approved", "rejected", "restricted"].includes(status)) return fail(res, 400, "Invalid status filter");
      q["fraud.reviewStatus"] = status;
    }
    if (minScore !== undefined) {
      if (!Number.isFinite(Number(minScore))) return fail(res, 400, "minScore must be a number");
      q["fraud.riskScore"] = { $gte: Number(minScore) };
    }
    const [orders, total] = await Promise.all([
      Order.find(q)
        .populate("user", "name email isblocked restrictedUntil")
        .populate("restaurant", "name")
        .sort({ "fraud.riskScore": -1, createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      Order.countDocuments(q),
    ]);
    res.status(200).json({ success: true, total, page, count: orders.length, data: orders });
  } catch (error) {
    fail(res, 500, error.message);
  }
};

/** approve | reject | restrict */
exports.reviewOrder = (action) => async (req, res) => {
  try {
    const { orderId } = req.params;
    if (!isValidId(orderId)) return fail(res, 400, "Invalid order id");
    const order = await Order.findById(orderId);
    if (!order || !order.fraud.flagged) return fail(res, 404, "Flagged order not found");
    if (order.fraud.reviewStatus !== "pending") return fail(res, 409, `Order already reviewed (${order.fraud.reviewStatus})`);

    const actor = { id: req.user._id, role: "admin" };
    const note = req.body?.note;
    const held = order.orderStatus === STATUS.UNDER_REVIEW;
    let message;

    if (action === "approve") {
      order.fraud.reviewStatus = "approved";
      if (held) {
        await applyStatusChange(order, STATUS.PLACED, actor, note || "Approved after fraud review");
        const rest = await Restaurant.findById(order.restaurant).select("owner");
        await notifyUser(rest?.owner, { type: "NEW_ORDER", title: "New order", message: `New order worth ${order.totalAmount}.`, order: order._id });
        await assignPartner(order._id).catch((e) => console.error("assignPartner:", e.message));
      }
      message = "Order approved";
    } else {
      let hours;
      if (action === "restrict") {
        const target = await User.findById(order.user);
        if (!target) return fail(res, 404, "User not found");
        if (target.role === "admin") return fail(res, 400, "Cannot restrict an admin account");
        if (req.body?.permanent === true) {
          target.isblocked = true;
          target.restrictionReason = note || "Blocked after fraud review";
        } else {
          hours = Number(req.body?.hours ?? 24);
          if (!Number.isFinite(hours) || hours <= 0 || hours > 24 * 90) return fail(res, 400, "hours must be between 1 and 2160");
          target.restrictedUntil = new Date(Date.now() + hours * 3600 * 1000);
          target.restrictionReason = note || "Restricted after fraud review";
        }
        await target.save();
      }
      order.fraud.reviewStatus = action === "restrict" ? "restricted" : "rejected";
      if (!TERMINAL.includes(order.orderStatus)) {
        // Pending-review orders and any still-active order are rejected.
        order.fraud.reviewedBy = req.user._id;
        order.fraud.reviewedAt = new Date();
        order.fraud.reviewNote = note;
        await applyStatusChange(order, STATUS.REJECTED, actor, note || "Rejected after fraud review");
      }
      message = action === "restrict" ? (req.body?.permanent === true ? "Order rejected and user blocked" : `Order rejected and user restricted for ${hours}h`) : "Order rejected";
    }

    order.fraud.reviewedBy = req.user._id;
    order.fraud.reviewedAt = new Date();
    order.fraud.reviewNote = note;
    await order.save();
    res.status(200).json({ success: true, message, data: order });
  } catch (error) {
    fail(res, 500, error.message);
  }
};
