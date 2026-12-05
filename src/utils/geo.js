// Geo helpers shared by surge pricing, delivery assignment and restaurant payloads.

const EARTH_RADIUS_KM = 6371;
const toRad = (deg) => (deg * Math.PI) / 180;

/** Great-circle distance in km between two [lng, lat] pairs. */
exports.haversineKm = ([lng1, lat1], [lng2, lat2]) => {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(a));
};

exports.isValidLatLng = (lat, lng) =>
  Number.isFinite(lat) &&
  Number.isFinite(lng) &&
  lat >= -90 &&
  lat <= 90 &&
  lng >= -180 &&
  lng <= 180;

/** Build a GeoJSON Point, or null when the inputs are not a valid coordinate pair. */
exports.toPoint = (latitude, longitude) => {
  const lat = Number(latitude);
  const lng = Number(longitude);
  if (
    latitude === undefined ||
    latitude === null ||
    latitude === "" ||
    longitude === undefined ||
    longitude === null ||
    longitude === "" ||
    !exports.isValidLatLng(lat, lng)
  ) {
    return null;
  }
  return { type: "Point", coordinates: [lng, lat] };
};
