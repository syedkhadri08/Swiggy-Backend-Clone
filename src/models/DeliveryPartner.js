const mongoose = require("mongoose");

const deliveryPartnerSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    isAvailable: { type: Boolean, default: false },
    activeOrders: { type: Number, default: 0, min: 0 },
    maxActiveOrders: { type: Number, default: 2, min: 1 },
    location: {
      type: { type: String, enum: ["Point"] },
      coordinates: { type: [Number], default: undefined },
    },
    lastLocationAt: Date,
  },
  { timestamps: true },
);

deliveryPartnerSchema.index({ location: "2dsphere" });
deliveryPartnerSchema.index({ isAvailable: 1, activeOrders: 1 });

module.exports = mongoose.model("DeliveryPartner", deliveryPartnerSchema);
