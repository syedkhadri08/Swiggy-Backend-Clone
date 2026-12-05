const DeliveryPartner = require("../models/DeliveryPartner");
const Order = require("../models/order");
const Restaurant = require("../models/restaurant");
const { STATUS } = require("./orderStatus");
const { notifyUser } = require("./notificationService");

const MAX_RADIUS_KM = Number(process.env.DELIVERY_MAX_RADIUS_KM) || 10;
const WORKLOAD_PENALTY_KM = 1.5; // each active order costs the same as 1.5 km of extra distance
const AVG_SPEED_KMH = 25;

// Orders a partner can still be attached to (before hand-off completes).
const ASSIGNABLE_STATUSES = [STATUS.PLACED, STATUS.ACCEPTED, STATUS.PREPARING];

const hasCapacity = { $expr: { $lt: ["$activeOrders", "$maxActiveOrders"] } };

/** Rank candidate partners: nearest first, penalised by current workload. */
async function findCandidates(restaurant, excludeIds) {
  const base = { isAvailable: true, _id: { $nin: excludeIds } };
  const coords = restaurant.location?.coordinates;

  if (coords?.length === 2) {
    return DeliveryPartner.aggregate([
      {
        $geoNear: {
          near: { type: "Point", coordinates: coords },
          distanceField: "distanceMeters",
          maxDistance: MAX_RADIUS_KM * 1000,
          spherical: true,
          query: base,
        },
      },
      { $match: hasCapacity },
      { $addFields: { distanceKm: { $divide: ["$distanceMeters", 1000] } } },
      { $addFields: { score: { $add: ["$distanceKm", { $multiply: ["$activeOrders", WORKLOAD_PENALTY_KM] }] } } },
      { $sort: { score: 1 } },
      { $limit: 5 },
    ]);
  }
  // Restaurant has no coordinates: fall back to least-loaded partner.
  const partners = await DeliveryPartner.find({ ...base, ...hasCapacity }).sort({ activeOrders: 1 }).limit(5).lean();
  return partners.map((p) => ({ ...p, distanceKm: null }));
}

/**
 * Assign the best available partner to an order. Safe against races: capacity is
 * claimed with a conditional atomic update before the order is touched.
 * Returns the updated order, or null when nobody is available.
 */
async function assignPartner(orderId) {
  const order = await Order.findById(orderId);
  if (!order || order.deliveryPartner || !ASSIGNABLE_STATUSES.includes(order.orderStatus)) return null;
  const restaurant = await Restaurant.findById(order.restaurant).select("location name owner");
  if (!restaurant) return null;

  const candidates = await findCandidates(restaurant, order.declinedBy || []);
  for (const c of candidates) {
    const claimed = await DeliveryPartner.findOneAndUpdate(
      { _id: c._id, isAvailable: true, ...hasCapacity },
      { $inc: { activeOrders: 1 } },
      { returnDocument: "after" },
    );
    if (!claimed) continue; // lost the race for this partner, try the next one

    const eta = c.distanceKm != null ? Math.max(1, Math.ceil((c.distanceKm / AVG_SPEED_KMH) * 60)) : undefined;
    const updated = await Order.findOneAndUpdate(
      { _id: order._id, deliveryPartner: null, orderStatus: { $in: ASSIGNABLE_STATUSES } },
      { $set: { deliveryPartner: claimed._id, assignmentStatus: "Assigned", partnerEtaMinutes: eta } },
      { returnDocument: "after" },
    );
    if (!updated) {
      // Order was assigned/cancelled meanwhile: give the capacity back.
      await releasePartner(claimed._id);
      return null;
    }
    await notifyUser(claimed.user, {
      type: "DELIVERY_ASSIGNED",
      title: "New delivery assigned",
      message: `Pick up from ${restaurant.name}.`,
      order: updated._id,
    });
    await notifyUser(updated.user, {
      type: "PARTNER_ASSIGNED",
      title: "Delivery partner assigned",
      message: eta ? `Your partner is about ${eta} min from the restaurant.` : "A delivery partner has been assigned.",
      order: updated._id,
    });
    return updated;
  }
  return null;
}

/** Give back one unit of partner capacity (never below zero). */
const releasePartner = (partnerId) =>
  DeliveryPartner.updateOne({ _id: partnerId, activeOrders: { $gt: 0 } }, { $inc: { activeOrders: -1 } });

/** Try to place waiting orders, oldest first. Called when capacity frees up. */
async function assignPendingOrders(limit = 5) {
  const waiting = await Order.find({
    assignmentStatus: "Unassigned",
    deliveryPartner: null,
    orderStatus: { $in: ASSIGNABLE_STATUSES },
  })
    .sort({ createdAt: 1 })
    .limit(limit)
    .select("_id");
  let assigned = 0;
  for (const o of waiting) if (await assignPartner(o._id)) assigned++;
  return assigned;
}

module.exports = { assignPartner, releasePartner, assignPendingOrders, ASSIGNABLE_STATUSES };
