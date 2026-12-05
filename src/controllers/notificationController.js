const Notification = require("../models/Notification");
const { addClient } = require("../services/notificationService");
const { isValidId, clampInt } = require("../utils/validators");

// GET /api/notifications/stream  -> Server-Sent Events (send the Authorization header)
exports.stream = (req, res) => {
  res.status(200).set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();
  res.write(`retry: 5000\nevent: connected\ndata: ${JSON.stringify({ userId: req.user._id })}\n\n`);
  addClient(req.user._id, res);
};

// GET /api/notifications?unread=true&limit=
exports.list = async (req, res) => {
  try {
    const q = { user: req.user._id };
    if (req.query.unread === "true") q.readAt = null;
    const data = await Notification.find(q).sort({ createdAt: -1 }).limit(clampInt(req.query.limit, 30, 1, 100));
    res.status(200).json({ success: true, count: data.length, data });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// PUT /api/notifications/:id/read
exports.markRead = async (req, res) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid id" });
    const n = await Notification.findOneAndUpdate({ _id: req.params.id, user: req.user._id }, { $set: { readAt: new Date() } }, { returnDocument: "after" });
    if (!n) return res.status(404).json({ success: false, message: "Notification not found" });
    res.status(200).json({ success: true, data: n });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
