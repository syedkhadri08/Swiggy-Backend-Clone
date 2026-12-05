const express = require("express");
const router = express.Router();
const { protect } = require("../middleware/authMiddleware");
const { stream, list, markRead } = require("../controllers/notificationController");

router.use(protect);
router.get("/stream", stream);
router.get("/", list);
router.put("/:id/read", markRead);

module.exports = router;
