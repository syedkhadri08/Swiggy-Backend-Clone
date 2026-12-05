const express = require("express");
const router = express.Router();

const { protect, authorize } = require("../middleware/authMiddleware");
const {
  createOrder,
  cancelOrder,
  calculateDeliveryFee,
  getOrderById,
  getMyOrders,
  getRestaurantOrders,
  updateOrderStatus,
  mockPayment,
} = require("../controllers/orderController");

router.use(protect);

// Customer
router.route("/calculate-delivery-fee").get(authorize("user"), calculateDeliveryFee).post(authorize("user"), calculateDeliveryFee);
router.post("/create", authorize("user"), createOrder);
router.post("/", authorize("user"), createOrder); // legacy alias
router.route("/cancel/:orderId").put(authorize("user"), cancelOrder).post(authorize("user"), cancelOrder);
router.get("/my", authorize("user"), getMyOrders);
router.post("/verify", authorize("user"), mockPayment);

// Restaurant
router.get("/restaurant", authorize("restaurant"), getRestaurantOrders);

// Restaurant / delivery partner / admin
router.put("/update-status/:orderId", authorize("restaurant", "delivery", "admin"), updateOrderStatus);
router.put("/:orderId/status", authorize("restaurant", "delivery", "admin"), updateOrderStatus); // legacy alias

// Any participant (access checked in controller). Keep last: it matches any single segment.
router.get("/:orderId", getOrderById);

module.exports = router;
