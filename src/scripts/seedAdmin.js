// Usage: ADMIN_EMAIL=... ADMIN_PASSWORD=... node src/scripts/seedAdmin.js
require("dotenv").config();
const mongoose = require("mongoose");
const bcrypt = require("bcrypt");
const User = require("../models/User");

(async () => {
  const { ADMIN_EMAIL, ADMIN_PASSWORD, MONGO_URL } = process.env;
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) throw new Error("Set ADMIN_EMAIL and ADMIN_PASSWORD");
  await mongoose.connect(MONGO_URL);
  const existing = await User.findOne({ email: ADMIN_EMAIL });
  if (existing) {
    console.log("Admin already exists:", ADMIN_EMAIL);
  } else {
    await User.create({ name: "Admin", email: ADMIN_EMAIL, password: await bcrypt.hash(ADMIN_PASSWORD, 10), role: "admin" });
    console.log("Admin created:", ADMIN_EMAIL);
  }
  await mongoose.disconnect();
})().catch((e) => { console.error(e.message); process.exit(1); });
