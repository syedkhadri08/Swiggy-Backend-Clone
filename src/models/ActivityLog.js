const mongoose = require("mongoose");

// Behavioural events used by the fraud rules. Auto-expires after 90 days.
const activityLogSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  type: {
    type: String,
    enum: ["ORDER_CREATED", "ORDER_CANCELLED", "REFUND_REQUESTED", "COUPON_USED"],
    required: true,
  },
  order: { type: mongoose.Schema.Types.ObjectId, ref: "Order" },
  meta: { type: mongoose.Schema.Types.Mixed },
  createdAt: { type: Date, default: Date.now, expires: 60 * 60 * 24 * 90 },
});

activityLogSchema.index({ user: 1, type: 1, createdAt: -1 });

module.exports = mongoose.model("ActivityLog", activityLogSchema);
