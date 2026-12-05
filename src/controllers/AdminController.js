const Order = require("../models/order");
const User = require("../models/User");
const restaurant = require("../models/restaurant");
const { buildRestaurantPayload } = require("../utils/restaurantPayload");
const { getSettings, validateSettingsPatch } = require("../services/surgeService");
const SurgeSetting = require("../models/SurgeSetting");
const { isValidId } = require("../utils/validators");

exports.getallUsers = async (req, res) => {
  try {
    const users = await User.find().select("-password");
    res.status(200).json({
      success: true,
      data: users,
      count: users.length,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

exports.toggleBlockUser = async (req, res) => {
  try {
    const user = await User.findById(req.params.id);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    user.isblocked = !user.isblocked;
    await user.save();

    res.status(200).json({
      success: true,
      message: `User ${user.isblocked ? "blocked" : "unblocked"} successfully`,
      data: user,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

exports.approveRestaurant = async (req, res) => {
  try {
    const Restaurant = await restaurant.findById(req.params.id);

    if (!Restaurant) {
      return res.status(404).json({
        success: false,
        message: "Restaurant not found",
      });
    }

    Restaurant.isApproved = !Restaurant.isApproved;
    await Restaurant.save();

    res.status(200).json({
      success: true,
      message: `Restaurant ${Restaurant.isApproved ? "approved" : "disapproved"} successfully`,
      data: Restaurant,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};
exports.getAllOrders = async (req, res) => {
  try {
    const orders = await Order.find()
      .populate("user", "name email")
      .populate("restaurant", "name");
    res.status(200).json({
      success: true,
      data: orders,
      count: orders.length,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

exports.getPlatformStatistics = async (req, res) => {
  try {
    const totalUsers = await User.countDocuments();
    const totalRestaurants = await restaurant.countDocuments();
    const totalOrders = await Order.countDocuments();
    const totalRevenue = await Order.aggregate([
      { $match: { paymentStatus: "Paid" } },
      { $group: { _id: null, totalRevenue: { $sum: "$totalAmount" } } },
    ]);
    res.status(200).json({
      success: true,
      data: {
        totalUsers,
        totalRestaurants,
        totalOrders,
        totalRevenue:
          totalRevenue.length > 0 ? totalRevenue[0].totalRevenue : 0,
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};


// POST /api/admin/restaurants/create   { ownerId, name, city, address, cuisines, ... }
exports.createRestaurantAsAdmin = async (req, res) => {
  try {
    const { ownerId } = req.body;
    if (!isValidId(ownerId)) return res.status(400).json({ success: false, message: "ownerId is required" });
    const owner = await User.findById(ownerId);
    if (!owner || owner.role !== "restaurant") {
      return res.status(400).json({ success: false, message: "ownerId must belong to a user with role 'restaurant'" });
    }
    if (await restaurant.findOne({ owner: ownerId })) {
      return res.status(409).json({ success: false, message: "This owner already has a restaurant" });
    }
    const { data, error } = buildRestaurantPayload(req.body, { admin: true });
    if (error) return res.status(400).json({ success: false, message: error });
    const created = await restaurant.create({ isApproved: true, ...data, owner: ownerId });
    res.status(201).json({ success: true, message: "Restaurant created", data: created });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// PUT /api/admin/restaurants/update/:restaurantId
exports.updateRestaurantAsAdmin = async (req, res) => {
  try {
    if (!isValidId(req.params.restaurantId)) return res.status(400).json({ success: false, message: "Invalid restaurant id" });
    const target = await restaurant.findById(req.params.restaurantId);
    if (!target) return res.status(404).json({ success: false, message: "Restaurant not found" });
    const { data, error } = buildRestaurantPayload(req.body, { admin: true });
    if (error) return res.status(400).json({ success: false, message: error });
    target.set(data);
    await target.save();
    res.status(200).json({ success: true, message: "Restaurant updated", data: target });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// GET /api/admin/surge-settings
exports.getSurgeSettings = async (req, res) => {
  try {
    res.status(200).json({ success: true, data: await getSettings() });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// PUT /api/admin/surge-settings   (partial update; arrays replace the stored arrays)
exports.updateSurgeSettings = async (req, res) => {
  try {
    const { value, errors } = validateSettingsPatch(req.body);
    if (errors.length) return res.status(400).json({ success: false, message: "Invalid settings", errors });
    if (Object.keys(value).length === 0) return res.status(400).json({ success: false, message: "No valid settings supplied" });
    const set = { updatedBy: req.user._id };
    for (const [k, v] of Object.entries(value)) {
      if (k === "demand") for (const [dk, dv] of Object.entries(v)) set[`demand.${dk}`] = dv;
      else set[k] = v;
    }
    await getSettings(); // make sure the document exists
    const updated = await SurgeSetting.findOneAndUpdate({ key: "default" }, { $set: set }, { returnDocument: "after", runValidators: true });
    res.status(200).json({ success: true, message: "Surge settings updated", data: updated });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
