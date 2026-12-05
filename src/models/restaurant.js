const mongoose = require("mongoose");

const restaurantSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    city: { type: String, required: true, trim: true },
    address: { type: String, required: true },
    rating: { type: Number, default: 0, min: 0, max: 5 },
    image: { type: String },
    isApproved: { type: Boolean, default: false },

    // --- search / filtering ---
    // Stored lowercase so filters can use the index (no case-insensitive regex).
    cuisines: {
      type: [String],
      default: [],
      set: (arr) => (Array.isArray(arr) ? arr.map((c) => String(c).trim().toLowerCase()).filter(Boolean) : arr),
    },
    priceForTwo: { type: Number, min: 0, default: 0 },
    avgDeliveryTime: { type: Number, min: 0, default: 30 }, // minutes
    hasVegOptions: { type: Boolean, default: false },
    orderCount: { type: Number, default: 0, min: 0 }, // completed orders = popularity

    // GeoJSON point [lng, lat]; left unset when unknown (a 2dsphere index rejects empty coordinates)
    location: {
      type: { type: String, enum: ["Point"] },
      coordinates: { type: [Number], default: undefined },
    },
  },
  { timestamps: true },
);

restaurantSchema.index({ isApproved: 1, city: 1, rating: -1 });
restaurantSchema.index({ isApproved: 1, cuisines: 1, rating: -1 });
restaurantSchema.index({ isApproved: 1, orderCount: -1 });
restaurantSchema.index({ owner: 1 });
restaurantSchema.index({ location: "2dsphere" });

module.exports = mongoose.model("Restaurant", restaurantSchema);
