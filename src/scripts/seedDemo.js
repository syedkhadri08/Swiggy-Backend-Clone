// Creates clearly-labelled demo data so reviewers see real search/recommendation results.
// Safe to run more than once: existing accounts/restaurants/items are left as they are.
//   DEMO_PASSWORD='something-strong' node src/scripts/seedDemo.js
require("dotenv").config();
const mongoose = require("mongoose");
const bcrypt = require("bcrypt");
const User = require("../models/User");
const Restaurant = require("../models/restaurant");
const Menu = require("../models/Menu");
const DeliveryPartner = require("../models/DeliveryPartner");

const DOMAIN = "swiggydemo.com";
const DEMO = [
  {
    ownerEmail: `owner.pizza@${DOMAIN}`,
    restaurant: { name: "Pizza Palace (Demo)", city: "Hyderabad", address: "Madhapur, Hyderabad", cuisines: ["italian", "pizza"], priceForTwo: 600, avgDeliveryTime: 25, rating: 4.4, coords: [78.3908, 17.4486] },
    menu: [
      { name: "Veg Margherita", price: 299, category: "Pizza", isVeg: true },
      { name: "Farmhouse Pizza", price: 399, category: "Pizza", isVeg: true },
      { name: "Chicken Pepperoni", price: 449, category: "Pizza", isVeg: false },
    ],
  },
  {
    ownerEmail: `owner.biryani@${DOMAIN}`,
    restaurant: { name: "Biryani House (Demo)", city: "Hyderabad", address: "Gachibowli, Hyderabad", cuisines: ["hyderabadi", "biryani", "indian"], priceForTwo: 500, avgDeliveryTime: 35, rating: 4.6, coords: [78.3489, 17.4401] },
    menu: [
      { name: "Chicken Dum Biryani", price: 329, category: "Biryani", isVeg: false },
      { name: "Veg Biryani", price: 249, category: "Biryani", isVeg: true },
      { name: "Paneer Butter Masala", price: 279, category: "Curries", isVeg: true },
    ],
  },
  {
    ownerEmail: `owner.wok@${DOMAIN}`,
    restaurant: { name: "Dragon Wok (Demo)", city: "Hyderabad", address: "Banjara Hills, Hyderabad", cuisines: ["chinese", "asian"], priceForTwo: 700, avgDeliveryTime: 30, rating: 4.1, coords: [78.4347, 17.4156] },
    menu: [
      { name: "Veg Hakka Noodles", price: 199, category: "Noodles", isVeg: true },
      { name: "Chicken Manchurian", price: 259, category: "Starters", isVeg: false },
      { name: "Veg Spring Rolls", price: 149, category: "Starters", isVeg: true },
    ],
  },
  {
    ownerEmail: `owner.burger@${DOMAIN}`,
    restaurant: { name: "Burger Hub (Demo)", city: "Hyderabad", address: "Jubilee Hills, Hyderabad", cuisines: ["american", "burgers"], priceForTwo: 400, avgDeliveryTime: 20, rating: 3.9, coords: [78.4071, 17.4326] },
    menu: [
      { name: "Veg Burger", price: 149, category: "Burgers", isVeg: true },
      { name: "Chicken Burger", price: 199, category: "Burgers", isVeg: false },
      { name: "French Fries", price: 99, category: "Sides", isVeg: true },
    ],
  },
];

(async () => {
  const pw = process.env.DEMO_PASSWORD;
  if (!process.env.MONGO_URL) throw new Error("MONGO_URL is not set (check your .env)");
  if (!pw || pw.length < 8) throw new Error("Set DEMO_PASSWORD (at least 8 characters) in the command, e.g. DEMO_PASSWORD='...' node src/scripts/seedDemo.js");
  await mongoose.connect(process.env.MONGO_URL);
  console.log(`Database: "${mongoose.connection.name}" on ${mongoose.connection.host}\n`);
  const hash = await bcrypt.hash(pw, 10);

  const ensureUser = async (name, email, role) => {
    let u = await User.findOne({ email });
    if (u) { console.log(`exists   ${role.padEnd(10)} ${email}`); return u; }
    u = await User.create({ name, email, password: hash, role });
    console.log(`created  ${role.padEnd(10)} ${email}`);
    return u;
  };

  for (const d of DEMO) {
    const r = d.restaurant;
    const owner = await ensureUser(`${r.name} Owner`, d.ownerEmail, "restaurant");
    let rest = await Restaurant.findOne({ name: r.name });
    if (rest) console.log(`exists   restaurant ${r.name}`);
    else {
      rest = await Restaurant.create({
        name: r.name, owner: owner._id, city: r.city, address: r.address, cuisines: r.cuisines,
        priceForTwo: r.priceForTwo, avgDeliveryTime: r.avgDeliveryTime, rating: r.rating,
        hasVegOptions: d.menu.some((m) => m.isVeg), isApproved: true,
        location: { type: "Point", coordinates: r.coords },
      });
      console.log(`created  restaurant ${r.name}`);
    }
    for (const item of d.menu) {
      if (!(await Menu.findOne({ restaurant: rest._id, name: item.name }))) {
        await Menu.create({ ...item, restaurant: rest._id });
        console.log(`created  menu       ${item.name}`);
      }
    }
  }

  // Leave the pre-existing "Swiggy Demo Restaurant" searchable too, only filling fields it lacks.
  const old = await Restaurant.findOne({ name: "Swiggy Demo Restaurant" });
  if (old && (!old.cuisines || old.cuisines.length === 0)) {
    old.set({ cuisines: ["indian"], priceForTwo: old.priceForTwo || 500, avgDeliveryTime: old.avgDeliveryTime || 30, location: { type: "Point", coordinates: [78.3908, 17.4486] } });
    await old.save();
    console.log("updated  restaurant Swiggy Demo Restaurant (added cuisine/location)");
  }

  await ensureUser("Demo Customer", `customer@${DOMAIN}`, "user");
  const partnerUser = await ensureUser("Demo Delivery Partner", `partner@${DOMAIN}`, "delivery");
  await DeliveryPartner.findOneAndUpdate(
    { user: partnerUser._id },
    { $set: { isAvailable: true, maxActiveOrders: 5, location: { type: "Point", coordinates: [78.3908, 17.4486] }, lastLocationAt: new Date() } },
    { upsert: true, setDefaultsOnInsert: true },
  );
  console.log("ready    delivery partner is online near Madhapur");

  console.log(`\nDone. Demo logins (password = the DEMO_PASSWORD you just used):\n  customer@${DOMAIN}  (user)\n  partner@${DOMAIN}   (delivery)\n  owner.pizza@${DOMAIN}, owner.biryani@${DOMAIN}, owner.wok@${DOMAIN}, owner.burger@${DOMAIN}  (restaurant owners)`);
  await mongoose.disconnect();
})().catch((e) => { console.error("Error:", e.message); process.exit(1); });