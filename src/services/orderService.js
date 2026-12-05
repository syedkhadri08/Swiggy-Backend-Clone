const Restaurant = require("../models/restaurant");
const DeliveryPartner = require("../models/DeliveryPartner");
const { STATUS, TERMINAL } = require("./orderStatus");
const { notifyUser } = require("./notificationService");
const { releasePartner, assignPendingOrders } = require("./deliveryAssignmentService");

const CUSTOMER_MESSAGES = {
  [STATUS.PLACED]: "Your order has been placed.",
  [STATUS.ACCEPTED]: "The restaurant accepted your order.",
  [STATUS.PREPARING]: "Your food is being prepared.",
  [STATUS.OUT_FOR_DELIVERY]: "Your order is out for delivery.",
  [STATUS.DELIVERED]: "Your order was delivered. Enjoy!",
  [STATUS.CANCELLED]: "Your order was cancelled.",
  [STATUS.REJECTED]: "Your order could not be processed.",
  [STATUS.UNDER_REVIEW]: "Your order is under review.",
};

/**
 * Single place where an order changes status: records history, releases the delivery
 * partner on terminal states, bumps restaurant popularity on delivery and notifies
 * everyone affected. Validation of WHO may do WHAT happens in the controllers.
 */
async function applyStatusChange(order, newStatus, actor = {}, note) {
  const from = order.orderStatus;
  order.orderStatus = newStatus;
  order.statusHistory.push({ status: newStatus, changedBy: actor.id, role: actor.role, note });
  if (newStatus === STATUS.CANCELLED) order.cancelledAt = new Date();
  if ((newStatus === STATUS.CANCELLED || newStatus === STATUS.REJECTED) && order.paymentStatus === "Paid") {
    order.refundStatus = "Requested";
  }
  await order.save();

  const isTerminal = TERMINAL.includes(newStatus);
  if (isTerminal && order.deliveryPartner) await releasePartner(order.deliveryPartner);
  if (newStatus === STATUS.DELIVERED) await Restaurant.updateOne({ _id: order.restaurant }, { $inc: { orderCount: 1 } });

  // Notifications (best effort)
  const payload = { orderId: order._id, from, status: newStatus };
  await notifyUser(order.user, {
    type: "ORDER_STATUS",
    title: `Order ${newStatus}`,
    message: CUSTOMER_MESSAGES[newStatus] || `Order status: ${newStatus}`,
    order: order._id,
    data: payload,
  });
  if (isTerminal && newStatus !== STATUS.DELIVERED) {
    const [rest, partner] = await Promise.all([
      Restaurant.findById(order.restaurant).select("owner"),
      order.deliveryPartner ? DeliveryPartner.findById(order.deliveryPartner).select("user") : null,
    ]);
    const msg = `Order ${String(order._id).slice(-6)} was ${newStatus.toLowerCase()}.`;
    const targets = [rest?.owner, partner?.user].filter((id) => id && String(id) !== String(actor.id));
    await Promise.all(targets.map((t) => notifyUser(t, { type: "ORDER_STATUS", title: `Order ${newStatus}`, message: msg, order: order._id, data: payload })));
  }

  // Freed capacity: let waiting orders pick it up (fire and forget)
  if (isTerminal) assignPendingOrders().catch((e) => console.error("assignPendingOrders:", e.message));
  return order;
}

module.exports = { applyStatusChange };
