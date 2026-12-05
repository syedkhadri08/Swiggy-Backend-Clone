const mongoose = require("mongoose");

// Short-lived price quote so the fee shown to the user is the fee charged at confirmation.
const quoteSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  restaurant: { type: mongoose.Schema.Types.ObjectId, ref: "Restaurant", required: true },
  deliveryFee: { type: Number, required: true },
  surgeMultiplier: { type: Number, required: true },
  distanceKm: Number,
  expiresAt: { type: Date, required: true, index: { expires: 0 } }, // TTL
});

module.exports = mongoose.model("DeliveryQuote", quoteSchema);
