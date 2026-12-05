const Notification = require("../models/Notification");

// userId -> Set<res>. Server-Sent Events: one-way push over plain HTTP, no extra dependency.
const clients = new Map();
const HEARTBEAT_MS = 25000;

function addClient(userId, res) {
  const key = String(userId);
  if (!clients.has(key)) clients.set(key, new Set());
  clients.get(key).add(res);
  const timer = setInterval(() => res.write(": ping\n\n"), HEARTBEAT_MS);
  res.on("close", () => {
    clearInterval(timer);
    clients.get(key)?.delete(res);
    if (clients.get(key)?.size === 0) clients.delete(key);
  });
}

function push(userId, event, payload) {
  const set = clients.get(String(userId));
  if (!set) return 0;
  const frame = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of set) res.write(frame);
  return set.size;
}

/** Persist a notification and push it live. Never throws: notification failure must not break an order. */
async function notifyUser(userId, { type, title, message, order, data }) {
  if (!userId) return null;
  try {
    const n = await Notification.create({ user: userId, order, type, title, message, data });
    push(userId, "notification", n.toObject());
    return n;
  } catch (err) {
    console.error("notifyUser failed:", err.message);
    return null;
  }
}

const connectedCount = () => [...clients.values()].reduce((a, s) => a + s.size, 0);

module.exports = { addClient, push, notifyUser, connectedCount };
