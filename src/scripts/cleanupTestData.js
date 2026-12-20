// Removes the throwaway data created by live-test.ps1 (user123@test.com, owner123@test.com, dev123@test.com,
// their restaurants "Live Test Pizza 123", orders, carts, partners, notifications...).
// It NEVER touches admins or any account whose email does not match those patterns.
//
//   node src/scripts/cleanupTestData.js            -> dry run: only prints what would be deleted
//   node src/scripts/cleanupTestData.js --confirm  -> actually deletes
require("dotenv").config();
const mongoose = require("mongoose");
const User = require("../models/User");
const Restaurant = require("../models/restaurant");
const Menu = require("../models/Menu");
const Cart = require("../models/Cart");
const Order = require("../models/order");
const DeliveryPartner = require("../models/DeliveryPartner");
const DeliveryQuote = require("../models/DeliveryQuote");
const ActivityLog = require("../models/ActivityLog");
const Notification = require("../models/Notification");
const UserPreference = require("../models/UserPreference");

const CONFIRM = process.argv.includes("--confirm");
const TEST_EMAIL = /^(user|owner|dev)\d+@test\.com$/i;
const TEST_RESTAURANT = /^Live Test Pizza \d+$/;

(async () => {
  if (!process.env.MONGO_URL) throw new Error("MONGO_URL is not set (check your .env)");
  await mongoose.connect(process.env.MONGO_URL);
  console.log(`Database: "${mongoose.connection.name}" on ${mongoose.connection.host}`);
  console.log(CONFIRM ? "MODE: DELETE (--confirm)\n" : "MODE: DRY RUN (nothing is deleted)\n");

  const users = await User.find({ email: TEST_EMAIL, role: { $ne: "admin" } }).select("_id email").lean();
  const userIds = users.map((u) => u._id);
  const restaurants = await Restaurant.find({
    $or: [{ owner: { $in: userIds } }, { name: TEST_RESTAURANT }],
  }).select("_id name").lean();
  const restIds = restaurants.map((r) => r._id);
  const partners = await DeliveryPartner.find({ user: { $in: userIds } }).select("_id").lean();
  const partnerIds = partners.map((p) => p._id);

  // Dependent data first, users last.
  const plan = [
    ["orders", Order, { $or: [{ user: { $in: userIds } }, { restaurant: { $in: restIds } }, { deliveryPartner: { $in: partnerIds } }] }],
    ["carts", Cart, { $or: [{ user: { $in: userIds } }, { restaurant: { $in: restIds } }] }],
    ["menu items", Menu, { restaurant: { $in: restIds } }],
    ["restaurants", Restaurant, { _id: { $in: restIds } }],
    ["delivery partners", DeliveryPartner, { _id: { $in: partnerIds } }],
    ["notifications", Notification, { user: { $in: userIds } }],
    ["activity logs", ActivityLog, { user: { $in: userIds } }],
    ["preference profiles", UserPreference, { user: { $in: userIds } }],
    ["delivery quotes", DeliveryQuote, { user: { $in: userIds } }],
    ["users", User, { _id: { $in: userIds } }],
  ];

  console.log(`Matched ${users.length} test users, e.g.: ${users.slice(0, 3).map((u) => u.email).join(", ") || "(none)"}`);
  console.log(`Matched ${restaurants.length} test restaurants, e.g.: ${restaurants.slice(0, 3).map((r) => r.name).join(", ") || "(none)"}\n`);

  for (const [label, Model, filter] of plan) {
    const n = await Model.countDocuments(filter);
    if (CONFIRM && n > 0) {
      const r = await Model.deleteMany(filter);
      console.log(`deleted ${String(r.deletedCount).padStart(5)}  ${label}`);
    } else {
      console.log(`${CONFIRM ? "deleted" : "would delete"} ${String(n).padStart(5)}  ${label}`);
    }
  }
  if (!CONFIRM) console.log("\nNothing was deleted. If the numbers look right, run again with --confirm.");
  await mongoose.disconnect();
})().catch((e) => { console.error("Error:", e.message); process.exit(1); });