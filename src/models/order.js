const mongoose = require("mongoose");
const { STATUS } = require("../services/orderStatus");

const point = {
  type: { type: String, enum: ["Point"] },
  coordinates: { type: [Number], default: undefined },
};

const orderSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    restaurant: { type: mongoose.Schema.Types.ObjectId, ref: "Restaurant", required: true },
    items: [
      {
        menuItem: { type: mongoose.Schema.Types.ObjectId, ref: "Menu" },
        name: String,
        price: Number,
        quantity: Number,
      },
    ],

    // totalAmount = itemsTotal + deliveryFee (kept as the single payable amount)
    itemsTotal: { type: Number, default: 0 },
    deliveryFee: { type: Number, default: 0 },
    surgeMultiplier: { type: Number, default: 1 },
    totalAmount: { type: Number, required: true },

    paymentStatus: { type: String, enum: ["Pending", "Paid", "Failed"], default: "Pending" },
    refundStatus: { type: String, enum: ["None", "Requested"], default: "None" },
    orderStatus: {
      type: String,
      enum: Object.values(STATUS),
      default: STATUS.PLACED,
    },
    statusHistory: [
      {
        _id: false,
        status: String,
        changedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        role: String,
        note: String,
        at: { type: Date, default: Date.now },
      },
    ],
    cancelledAt: Date,

    deliveryAddress: { type: String, required: true },
    deliveryLocation: point,
    region: { type: String, index: true }, // restaurant city at order time (demand grouping)
    couponCode: { type: String },

    // --- delivery partner assignment ---
    deliveryPartner: { type: mongoose.Schema.Types.ObjectId, ref: "DeliveryPartner", default: null },
    assignmentStatus: { type: String, enum: ["Unassigned", "Assigned"], default: "Unassigned" },
    declinedBy: [{ type: mongoose.Schema.Types.ObjectId, ref: "DeliveryPartner" }],
    partnerEtaMinutes: Number,

    // --- fraud review ---
    fraud: {
      riskScore: { type: Number, default: 0 },
      flagged: { type: Boolean, default: false },
      reasons: [{ _id: false, code: String, points: Number, detail: String }],
      reviewStatus: {
        type: String,
        enum: ["none", "pending", "approved", "rejected", "restricted"],
        default: "none",
      },
      reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
      reviewedAt: Date,
      reviewNote: String,
    },
  },
  { timestamps: true },
);

orderSchema.index({ user: 1, createdAt: -1 });
orderSchema.index({ restaurant: 1, createdAt: -1 });
orderSchema.index({ region: 1, createdAt: -1 });
orderSchema.index({ "fraud.flagged": 1, "fraud.reviewStatus": 1, "fraud.riskScore": -1 });
orderSchema.index({ assignmentStatus: 1, orderStatus: 1, createdAt: 1 });
orderSchema.index({ deliveryPartner: 1, orderStatus: 1 });

module.exports = mongoose.model("Order", orderSchema);
