const express = require("express");
const router = express.Router();

const { protect, authorize } = require("../middleware/authMiddleware");
const {
  getallUsers,
  toggleBlockUser,
  approveRestaurant,
  getAllOrders,
  getPlatformStatistics,
  createRestaurantAsAdmin,
  updateRestaurantAsAdmin,
  getSurgeSettings,
  updateSurgeSettings,
} = require("../controllers/AdminController");
const { listFlaggedOrders, reviewOrder } = require("../controllers/fraudController");

router.use(protect);
router.use(authorize("admin"));

router.get("/", getallUsers);
router.put("/users/:id/block", toggleBlockUser);
router.put("/restaurant/:id/approve", approveRestaurant);
router.get("/statistics", getPlatformStatistics);
router.get("/orders", getAllOrders);

// Restaurant management
router.post("/restaurants/create", createRestaurantAsAdmin);
router.put("/restaurants/update/:restaurantId", updateRestaurantAsAdmin);

// Surge pricing
router.route("/surge-settings").get(getSurgeSettings).put(updateSurgeSettings);

// Fraud review
router.get("/fraud/orders", listFlaggedOrders);
router.put("/fraud/orders/:orderId/approve", reviewOrder("approve"));
router.put("/fraud/orders/:orderId/reject", reviewOrder("reject"));
router.put("/fraud/orders/:orderId/restrict-user", reviewOrder("restrict"));

module.exports = router;
