const express = require("express");
const router = express.Router();
const { protect, authorize } = require("../middleware/authMiddleware");
const { setStatus, declineOrder, myOrders } = require("../controllers/deliveryController");

router.use(protect, authorize("delivery"));
router.put("/set-status", setStatus);
router.post("/decline/:orderId", declineOrder);
router.get("/my-orders", myOrders);

module.exports = router;
