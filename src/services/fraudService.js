const ActivityLog = require("../models/ActivityLog");

const DAY = 24 * 60 * 60 * 1000;
const THRESHOLD = Number(process.env.FRAUD_RISK_THRESHOLD) || 50;

/**
 * Rule table. Each rule inspects behavioural signals and returns points + a reason,
 * or null. `on` lists the events the rule is evaluated for.
 * Signals count PRIOR activity (the current order is not included).
 */
const RULES = [
  {
    code: "RAPID_ORDERS",
    on: ["create"],
    check: (s) =>
      s.ordersLast10Min >= 4
        ? [55, `${s.ordersLast10Min} orders in the last 10 minutes`]
        : s.ordersLast10Min >= 2
          ? [30, `${s.ordersLast10Min} orders in the last 10 minutes`]
          : null,
  },
  {
    code: "REPEATED_CANCELLATIONS",
    on: ["create", "cancel"],
    check: (s) =>
      s.cancellationsLast24h >= 5
        ? [50, `${s.cancellationsLast24h} cancellations in 24 hours`]
        : s.cancellationsLast24h >= 3
          ? [30, `${s.cancellationsLast24h} cancellations in 24 hours`]
          : null,
  },
  {
    code: "COUPON_ABUSE",
    on: ["create"],
    check: (s) =>
      s.sameCouponUsesLast24h >= 3
        ? [35, `coupon reused ${s.sameCouponUsesLast24h + 1} times in 24 hours`]
        : s.sameCouponUsesLast24h >= 1
          ? [20, `coupon reused ${s.sameCouponUsesLast24h + 1} times in 24 hours`]
          : null,
  },
  {
    code: "EXCESSIVE_REFUNDS",
    on: ["create", "cancel"],
    check: (s) =>
      s.refundRequestsLast30d >= 4
        ? [50, `${s.refundRequestsLast30d} refund requests in 30 days`]
        : s.refundRequestsLast30d >= 2
          ? [30, `${s.refundRequestsLast30d} refund requests in 30 days`]
          : null,
  },
  {
    code: "NEW_ACCOUNT_HIGH_VALUE",
    on: ["create"],
    check: (s) =>
      s.accountAgeHours < 24 && s.orderValue >= 2000
        ? [15, `account ${Math.floor(s.accountAgeHours)}h old placing an order of ${s.orderValue}`]
        : null,
  },
];

/** Pure scoring function. */
function scoreRisk(signals, event = "create", threshold = THRESHOLD) {
  const reasons = [];
  let total = 0;
  for (const rule of RULES) {
    if (!rule.on.includes(event)) continue;
    const hit = rule.check(signals);
    if (hit) {
      reasons.push({ code: rule.code, points: hit[0], detail: hit[1] });
      total += hit[0];
    }
  }
  const riskScore = Math.min(100, total);
  return { riskScore, reasons, flagged: riskScore >= threshold, threshold };
}

/** Pull the behavioural signals for a user from the activity log. */
async function collectSignals(user, { couponCode, orderValue = 0 } = {}, now = new Date()) {
  const count = (type, windowMs, extra = {}) =>
    ActivityLog.countDocuments({ user: user._id, type, createdAt: { $gte: new Date(now - windowMs) }, ...extra });

  const [ordersLast10Min, cancellationsLast24h, refundRequestsLast30d, sameCouponUsesLast24h] = await Promise.all([
    count("ORDER_CREATED", 10 * 60 * 1000),
    count("ORDER_CANCELLED", DAY),
    count("REFUND_REQUESTED", 30 * DAY),
    couponCode ? count("COUPON_USED", DAY, { "meta.code": String(couponCode).toUpperCase() }) : 0,
  ]);

  return {
    ordersLast10Min,
    cancellationsLast24h,
    refundRequestsLast30d,
    sameCouponUsesLast24h,
    accountAgeHours: (now - new Date(user.createdAt || now)) / (60 * 60 * 1000),
    orderValue,
  };
}

const record = (user, type, order, meta) =>
  ActivityLog.create({ user, type, order, meta }).catch((e) => console.error("ActivityLog failed:", e.message));

module.exports = { THRESHOLD, RULES, scoreRisk, collectSignals, record };
