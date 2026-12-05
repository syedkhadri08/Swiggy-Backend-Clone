const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
    },
    email: {
      type: String,
      required: true,
    },
    password: {
      type: String,
      required: true,
      select: false,
    },
    role: {
      type: String,
      enum: ["user", "admin", "restaurant", "delivery"],
      default: "user",
    },
    isblocked: {
      type: Boolean,
      default: false,
    },
    // Set by the fraud module: user may browse but cannot place orders until this time.
    restrictedUntil: { type: Date },
    restrictionReason: { type: String },
  },
  { timestamps: true },
);
module.exports = mongoose.model("User", userSchema);
