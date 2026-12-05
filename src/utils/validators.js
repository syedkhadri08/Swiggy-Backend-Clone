const mongoose = require("mongoose");

exports.isValidId = (id) => mongoose.Types.ObjectId.isValid(id) && String(id).length === 24;

/** Escape user input before using it inside a RegExp. */
exports.escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Returns a finite number or undefined. */
exports.num = (v) => {
  if (v === undefined || v === null || v === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
};

exports.clampInt = (v, def, min, max) => {
  const n = parseInt(v, 10);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, n));
};
