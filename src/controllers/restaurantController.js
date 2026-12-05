const restaurant = require("../models/restaurant");
const { buildRestaurantPayload } = require("../utils/restaurantPayload");
const { fuzzyScore } = require("../utils/fuzzy");
const { escapeRegex, num, clampInt, isValidId } = require("../utils/validators");
const { getRecommendations } = require("../services/recommendationService");

exports.createRestaurant = async (req, res) => {
  try {
    if (req.user.role !== "restaurant") {
      return res.status(403).json({ success: false, message: "Only restaurant owners can create restaurants" });
    }
    const existingRestaurant = await restaurant.findOne({ owner: req.user._id });
    if (existingRestaurant) {
      return res.status(400).json({ success: false, message: "You already have a restaurant registered" });
    }
    const { data, error } = buildRestaurantPayload(req.body);
    if (error) return res.status(400).json({ success: false, message: error });
    const createdRestaurant = await restaurant.create({ ...data, owner: req.user._id });
    res.status(201).json({ success: true, message: "Restaurant created successfully", data: createdRestaurant });
  } catch (error) {
    res.status(500).json({ success: false, message: "Error creating restaurant", error: error.message });
  }
};

exports.getMyRestaurant = async (req, res) => {
  try {
    const mine = await restaurant.findOne({ owner: req.user._id });
    if (!mine) return res.status(404).json({ success: false, message: "You don't have a restaurant registered" });
    res.status(200).json({ success: true, data: mine });
  } catch (error) {
    res.status(500).json({ success: false, message: "Error fetching restaurant", error: error.message });
  }
};

exports.updateRestaurant = async (req, res) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid restaurant id" });
    const mine = await restaurant.findOne({ _id: req.params.id, owner: req.user._id });
    if (!mine) return res.status(404).json({ success: false, message: "Restaurant not found or not yours" });
    const { data, error } = buildRestaurantPayload(req.body);
    if (error) return res.status(400).json({ success: false, message: error });
    mine.set(data);
    await mine.save();
    res.status(200).json({ success: true, message: "Restaurant updated successfully", data: mine });
  } catch (error) {
    res.status(500).json({ success: false, message: "Error updating restaurant", error: error.message });
  }
};

exports.getAllRestaurants = async (req, res) => {
  try {
    const { city } = req.query;
    const page = clampInt(req.query.page, 1, 1, 100000);
    const limit = clampInt(req.query.limit, 10, 1, 100);
    const query = { isApproved: true };
    if (city) query.city = city;
    const restaurants = await restaurant.find(query).skip((page - 1) * limit).limit(limit).sort({ createdAt: -1 });
    res.status(200).json({ success: true, data: restaurants });
  } catch (error) {
    res.status(500).json({ success: false, message: "Error fetching restaurants", error: error.message });
  }
};

// ------------------------------------------------------------------ search
const SORTS = {
  popularity: { orderCount: -1, rating: -1, _id: 1 },
  rating: { rating: -1, orderCount: -1, _id: 1 },
  deliveryTime: { avgDeliveryTime: 1, rating: -1, _id: 1 },
  priceLow: { priceForTwo: 1, rating: -1, _id: 1 },
  priceHigh: { priceForTwo: -1, rating: -1, _id: 1 },
};
const FUZZY_CANDIDATE_CAP = 2000;
const FUZZY_MIN_SCORE = 0.45;

/**
 * GET /api/restaurants/search
 * ?q=piza&cuisine=indian,chinese&rating=4&minPrice=&maxPrice=&maxDeliveryTime=30&veg=true&city=&sortBy=&page=&limit=
 * Structured filters run as an indexed $match in an aggregation pipeline. Free text (q) is
 * matched fuzzily (typos + partial words) over the filtered candidates.
 */
exports.searchRestaurants = async (req, res) => {
  try {
    const { q, cuisine, city, veg, sortBy } = req.query;
    const nums = {};
    for (const k of ["rating", "minPrice", "maxPrice", "maxDeliveryTime"]) {
      nums[k] = num(req.query[k]);
      if (Number.isNaN(nums[k])) return res.status(400).json({ success: false, message: `${k} must be a number` });
    }
    if (sortBy && sortBy !== "relevance" && !SORTS[sortBy]) {
      return res.status(400).json({ success: false, message: `sortBy must be one of: relevance, ${Object.keys(SORTS).join(", ")}` });
    }
    const page = clampInt(req.query.page, 1, 1, 100000);
    const limit = clampInt(req.query.limit, 10, 1, 50);

    const match = { isApproved: true };
    if (cuisine) {
      const list = String(cuisine).split(",").map((c) => c.trim().toLowerCase()).filter(Boolean);
      if (list.length) match.cuisines = { $in: list };
    }
    if (city) match.city = new RegExp(`^${escapeRegex(city)}$`, "i");
    if (nums.rating !== undefined) match.rating = { $gte: nums.rating };
    if (nums.minPrice !== undefined || nums.maxPrice !== undefined) {
      match.priceForTwo = {};
      if (nums.minPrice !== undefined) match.priceForTwo.$gte = nums.minPrice;
      if (nums.maxPrice !== undefined) match.priceForTwo.$lte = nums.maxPrice;
    }
    if (nums.maxDeliveryTime !== undefined) match.avgDeliveryTime = { $lte: nums.maxDeliveryTime };
    if (veg === "true") match.hasVegOptions = true;

    const text = q && String(q).trim();
    const sortKey = sortBy && sortBy !== "relevance" ? sortBy : text ? "relevance" : "popularity";
    const hide = { isApproved: 0, owner: 0, __v: 0 };

    if (!text) {
      const [out] = await restaurant.aggregate([
        { $match: match },
        { $project: hide },
        {
          $facet: {
            data: [{ $sort: SORTS[sortKey] }, { $skip: (page - 1) * limit }, { $limit: limit }],
            total: [{ $count: "n" }],
          },
        },
      ]);
      const total = out.total[0]?.n || 0;
      return res.status(200).json({ success: true, total, page, pages: Math.ceil(total / limit), count: out.data.length, data: out.data });
    }

    const candidates = await restaurant.aggregate([{ $match: match }, { $project: hide }, { $limit: FUZZY_CANDIDATE_CAP }]);
    let scored = candidates
      .map((r) => ({
        ...r,
        matchScore: fuzzyScore(text, [
          { text: r.name, weight: 1 },
          { text: (r.cuisines || []).join(" "), weight: 0.85 },
          { text: r.city, weight: 0.5 },
          { text: r.address, weight: 0.4 },
        ]),
      }))
      .filter((r) => r.matchScore >= FUZZY_MIN_SCORE);

    const cmp =
      sortKey === "relevance"
        ? (a, b) => b.matchScore - a.matchScore || b.rating - a.rating || b.orderCount - a.orderCount
        : (a, b) => {
            for (const [f, dir] of Object.entries(SORTS[sortKey])) {
              if (f === "_id") continue;
              if (a[f] !== b[f]) return (a[f] - b[f]) * dir;
            }
            return b.matchScore - a.matchScore;
          };
    scored.sort(cmp);
    const total = scored.length;
    const data = scored.slice((page - 1) * limit, page * limit).map((r) => ({ ...r, matchScore: Math.round(r.matchScore * 100) / 100 }));
    res.status(200).json({ success: true, total, page, pages: Math.ceil(total / limit), count: data.length, data });
  } catch (error) {
    res.status(500).json({ success: false, message: "Error searching restaurants", error: error.message });
  }
};

// ------------------------------------------------------------------ recommendations
// GET /api/restaurants/recommendations/:userId?limit=
exports.recommendations = async (req, res) => {
  try {
    const { userId } = req.params;
    if (!isValidId(userId)) return res.status(400).json({ success: false, message: "Invalid user id" });
    if (req.user.role !== "admin" && String(req.user._id) !== userId) {
      return res.status(403).json({ success: false, message: "You can only view your own recommendations" });
    }
    const { personalised, data } = await getRecommendations(userId, clampInt(req.query.limit, 10, 1, 50));
    res.status(200).json({ success: true, personalised, count: data.length, data });
  } catch (error) {
    res.status(500).json({ success: false, message: "Error generating recommendations", error: error.message });
  }
};
