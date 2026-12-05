const mongoose = require("mongoose");

// Single-document collection (key = "default") holding admin-editable pricing rules.
const surgeSettingSchema = new mongoose.Schema(
  {
    key: { type: String, default: "default", unique: true },
    enabled: { type: Boolean, default: true },
    baseFee: { type: Number, default: 30, min: 0 },
    perKmFee: { type: Number, default: 8, min: 0 },
    maxMultiplier: { type: Number, default: 2.5, min: 1 },
    utcOffsetMinutes: { type: Number, default: 330 }, // IST
    // Hours are local (after utcOffsetMinutes), start inclusive, end exclusive; start > end wraps midnight.
    peakHours: {
      type: [
        {
          _id: false,
          label: String,
          startHour: { type: Number, min: 0, max: 24 },
          endHour: { type: Number, min: 0, max: 24 },
          multiplier: { type: Number, min: 1 },
        },
      ],
      default: () => [
        { label: "Lunch", startHour: 12, endHour: 14, multiplier: 1.3 },
        { label: "Dinner", startHour: 19, endHour: 22, multiplier: 1.5 },
      ],
    },
    // Orders created in the same region (restaurant city) within the window.
    demand: {
      windowMinutes: { type: Number, default: 15, min: 1 },
      tiers: {
        type: [{ _id: false, minOrders: { type: Number, min: 1 }, multiplier: { type: Number, min: 1 } }],
        default: () => [
          { minOrders: 10, multiplier: 1.2 },
          { minOrders: 20, multiplier: 1.5 },
          { minOrders: 40, multiplier: 2 },
        ],
      },
    },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

module.exports = mongoose.model("SurgeSetting", surgeSettingSchema);
