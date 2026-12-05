const SurgeSetting = require("../models/SurgeSetting");
const Order = require("../models/order");
const { STATUS } = require("./orderStatus");
const { haversineKm } = require("../utils/geo");

const round2 = (n) => Math.round(n * 100) / 100;

async function getSettings() {
  const opts = { upsert: true, returnDocument: "after", setDefaultsOnInsert: true };
  const update = { $setOnInsert: { key: "default" } };
  try {
    return await SurgeSetting.findOneAndUpdate({ key: "default" }, update, opts);
  } catch (err) {
    if (err.code === 11000) return SurgeSetting.findOne({ key: "default" }); // concurrent first insert
    throw err;
  }
}

/** Local fractional hour (0..24) for a Date given a UTC offset in minutes. */
function localHour(now, utcOffsetMinutes) {
  const minutes = now.getUTCHours() * 60 + now.getUTCMinutes() + utcOffsetMinutes;
  return (((minutes % 1440) + 1440) % 1440) / 60;
}

const inWindow = (hour, start, end) =>
  start === end ? false : start < end ? hour >= start && hour < end : hour >= start || hour < end;

/**
 * Pure function: derive the surge multiplier.
 * Final multiplier = time-of-day x demand, capped at settings.maxMultiplier.
 */
function computeMultiplier(settings, now, regionOrderCount) {
  if (!settings.enabled) {
    return { multiplier: 1, timeMultiplier: 1, demandMultiplier: 1, peakLabel: null, regionOrderCount };
  }
  const hour = localHour(now, settings.utcOffsetMinutes);
  let timeMultiplier = 1;
  let peakLabel = null;
  for (const p of settings.peakHours || []) {
    if (inWindow(hour, p.startHour, p.endHour) && p.multiplier > timeMultiplier) {
      timeMultiplier = p.multiplier;
      peakLabel = p.label || "Peak";
    }
  }
  let demandMultiplier = 1;
  for (const t of settings.demand?.tiers || []) {
    if (regionOrderCount >= t.minOrders && t.multiplier > demandMultiplier) demandMultiplier = t.multiplier;
  }
  const multiplier = round2(Math.min(settings.maxMultiplier, timeMultiplier * demandMultiplier));
  return { multiplier, timeMultiplier, demandMultiplier, peakLabel, regionOrderCount };
}

/** Pure function: fee from settings, distance and multiplier. */
function computeFee(settings, distanceKm, multiplier) {
  const baseFee = settings.baseFee;
  const distanceFee = round2((distanceKm || 0) * settings.perKmFee);
  return {
    baseFee,
    distanceFee,
    deliveryFee: round2((baseFee + distanceFee) * multiplier),
  };
}

/**
 * Quote the delivery fee for a restaurant (+ optional customer coordinates [lng, lat]).
 */
async function quoteDeliveryFee(restaurant, customerCoords, now = new Date()) {
  const settings = await getSettings();
  const since = new Date(now.getTime() - settings.demand.windowMinutes * 60 * 1000);
  const regionOrderCount = await Order.countDocuments({
    region: restaurant.city,
    createdAt: { $gte: since },
    orderStatus: { $nin: [STATUS.CANCELLED, STATUS.REJECTED] },
  });
  const surge = computeMultiplier(settings, now, regionOrderCount);

  let distanceKm = 0;
  const rCoords = restaurant.location?.coordinates;
  if (customerCoords && rCoords?.length === 2) {
    distanceKm = round2(haversineKm(rCoords, customerCoords));
  }
  const fee = computeFee(settings, distanceKm, surge.multiplier);
  return { ...fee, distanceKm, ...surge, isSurge: surge.multiplier > 1 };
}

/** Validate and normalise an admin PUT body. Returns { value, errors }. */
function validateSettingsPatch(body = {}) {
  const errors = [];
  const value = {};
  const numField = (key, min, max) => {
    if (body[key] === undefined) return;
    const n = Number(body[key]);
    if (!Number.isFinite(n) || n < min || n > max) errors.push(`${key} must be a number between ${min} and ${max}`);
    else value[key] = n;
  };
  if (body.enabled !== undefined) {
    if (typeof body.enabled !== "boolean") errors.push("enabled must be a boolean");
    else value.enabled = body.enabled;
  }
  numField("baseFee", 0, 10000);
  numField("perKmFee", 0, 10000);
  numField("maxMultiplier", 1, 10);
  numField("utcOffsetMinutes", -720, 840);

  if (body.peakHours !== undefined) {
    if (!Array.isArray(body.peakHours)) errors.push("peakHours must be an array");
    else {
      const out = [];
      body.peakHours.forEach((p, i) => {
        const s = Number(p?.startHour);
        const e = Number(p?.endHour);
        const m = Number(p?.multiplier);
        if (![s, e].every((h) => Number.isFinite(h) && h >= 0 && h <= 24) || !Number.isFinite(m) || m < 1 || m > 10) {
          errors.push(`peakHours[${i}] needs startHour/endHour in 0-24 and multiplier in 1-10`);
        } else out.push({ label: String(p.label || "Peak"), startHour: s, endHour: e, multiplier: m });
      });
      value.peakHours = out;
    }
  }
  if (body.demand !== undefined) {
    const d = body.demand || {};
    const demand = {};
    if (d.windowMinutes !== undefined) {
      const w = Number(d.windowMinutes);
      if (!Number.isFinite(w) || w < 1 || w > 240) errors.push("demand.windowMinutes must be between 1 and 240");
      else demand.windowMinutes = w;
    }
    if (d.tiers !== undefined) {
      if (!Array.isArray(d.tiers)) errors.push("demand.tiers must be an array");
      else {
        demand.tiers = [];
        d.tiers.forEach((t, i) => {
          const n = Number(t?.minOrders);
          const m = Number(t?.multiplier);
          if (!Number.isFinite(n) || n < 1 || !Number.isFinite(m) || m < 1 || m > 10)
            errors.push(`demand.tiers[${i}] needs minOrders >= 1 and multiplier in 1-10`);
          else demand.tiers.push({ minOrders: n, multiplier: m });
        });
      }
    }
    value.demand = demand;
  }
  return { value, errors };
}

module.exports = { getSettings, computeMultiplier, computeFee, quoteDeliveryFee, validateSettingsPatch, localHour };
