const mongoose = require("mongoose");

// Per-user taste profile, updated every time the user places an order.
const userPreferenceSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    totalOrders: { type: Number, default: 0 },
    cuisines: [{ _id: false, name: String, count: Number }],
    restaurants: [
      { _id: false, restaurant: { type: mongoose.Schema.Types.ObjectId, ref: "Restaurant" }, count: Number, lastOrderedAt: Date },
    ],
    items: [{ _id: false, name: String, count: Number }], // lowercase item names
  },
  { timestamps: true },
);

module.exports = mongoose.model("UserPreference", userPreferenceSchema);
