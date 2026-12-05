const { toPoint, isValidLatLng } = require("./geo");

const toList = (v) => {
  if (v === undefined) return undefined;
  const arr = Array.isArray(v) ? v : String(v).split(",");
  return [...new Set(arr.map((s) => String(s).trim().toLowerCase()).filter(Boolean))];
};

/**
 * Whitelist the restaurant fields a caller may set. Prevents mass-assignment
 * of owner / isApproved / rating / orderCount from request bodies.
 * Returns { data, error }.
 */
exports.buildRestaurantPayload = (body = {}, { admin = false } = {}) => {
  const data = {};
  for (const k of ["name", "city", "address", "image"]) {
    if (body[k] !== undefined) data[k] = body[k];
  }
  const cuisines = toList(body.cuisines ?? body.cuisine);
  if (cuisines) data.cuisines = cuisines;

  for (const k of ["priceForTwo", "avgDeliveryTime"]) {
    if (body[k] !== undefined) {
      const n = Number(body[k]);
      if (!Number.isFinite(n) || n < 0) return { error: `${k} must be a non-negative number` };
      data[k] = n;
    }
  }
  if (body.hasVegOptions !== undefined) data.hasVegOptions = body.hasVegOptions === true || body.hasVegOptions === "true";

  if (body.latitude !== undefined || body.longitude !== undefined) {
    const lat = Number(body.latitude);
    const lng = Number(body.longitude);
    if (!isValidLatLng(lat, lng)) return { error: "latitude/longitude must be valid coordinates" };
    data.location = toPoint(lat, lng);
  }

  if (admin) {
    if (body.rating !== undefined) {
      const r = Number(body.rating);
      if (!Number.isFinite(r) || r < 0 || r > 5) return { error: "rating must be between 0 and 5" };
      data.rating = r;
    }
    if (body.isApproved !== undefined) data.isApproved = body.isApproved === true || body.isApproved === "true";
  }
  return { data };
};
