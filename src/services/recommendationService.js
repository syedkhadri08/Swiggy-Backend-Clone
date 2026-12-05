const mongoose = require("mongoose");
const Restaurant = require("../models/restaurant");
const UserPreference = require("../models/UserPreference");

// Score = weighted sum of normalised signals (each 0..1). Weights sum to 1.
const WEIGHTS = { cuisine: 0.35, item: 0.15, rating: 0.2, popularity: 0.15, interaction: 0.15 };
const KEEP_TOP = 50;

const bump = (arr, matchFn, make, inc) => {
  const found = arr.find(matchFn);
  if (found) found.count += inc;
  else arr.push(make(inc));
};

/** Update the user's preference profile for a newly placed order. */
async function updatePreferenceProfile(userId, restaurant, orderItems) {
  let profile = await UserPreference.findOne({ user: userId });
  if (!profile) profile = new UserPreference({ user: userId });

  profile.totalOrders += 1;
  for (const c of restaurant.cuisines || []) {
    bump(profile.cuisines, (x) => x.name === c, (n) => ({ name: c, count: n }), 1);
  }
  const rid = String(restaurant._id);
  const existing = profile.restaurants.find((r) => String(r.restaurant) === rid);
  if (existing) {
    existing.count += 1;
    existing.lastOrderedAt = new Date();
  } else {
    profile.restaurants.push({ restaurant: restaurant._id, count: 1, lastOrderedAt: new Date() });
  }
  for (const it of orderItems) {
    const name = String(it.name || "").trim().toLowerCase();
    if (name) bump(profile.items, (x) => x.name === name, (n) => ({ name, count: n }), it.quantity || 1);
  }
  profile.items = profile.items.sort((a, b) => b.count - a.count).slice(0, KEEP_TOP);
  profile.cuisines = profile.cuisines.sort((a, b) => b.count - a.count).slice(0, KEEP_TOP);
  await profile.save();
  return profile;
}

/** Build the aggregation pipeline (exported for tests). */
function buildPipeline(profile, maxOrderCount, limit) {
  const cuisineTotal = (profile?.cuisines || []).reduce((s, c) => s + c.count, 0);
  const cuisineWeights = cuisineTotal
    ? profile.cuisines.map((c) => ({ k: c.name, w: c.count / cuisineTotal }))
    : [];
  const restTotalMax = Math.max(1, ...(profile?.restaurants || []).map((r) => r.count));
  const restWeights = (profile?.restaurants || []).map((r) => ({ id: r.restaurant, w: r.count / restTotalMax }));
  const favItems = (profile?.items || []).slice(0, 10).map((i) => i.name);

  return [
    { $match: { isApproved: true } },
    // item affinity: how many of the user's favourite dishes (by name) this restaurant sells
    {
      $lookup: {
        from: "menus",
        let: { rid: "$_id" },
        pipeline: [
          { $match: { $expr: { $eq: ["$restaurant", "$$rid"] }, isAvailable: true } },
          { $addFields: { lname: { $toLower: "$name" } } },
          { $match: { $expr: { $in: ["$lname", { $literal: favItems }] } } },
          { $count: "matches" },
        ],
        as: "itemHits",
      },
    },
    {
      $addFields: {
        cuisineScore: {
          $min: [
            1,
            {
              $sum: {
                $map: {
                  input: {
                    $filter: {
                      input: { $literal: cuisineWeights },
                      as: "cw",
                      cond: { $in: ["$$cw.k", { $ifNull: ["$cuisines", []] }] },
                    },
                  },
                  as: "cw",
                  in: "$$cw.w",
                },
              },
            },
          ],
        },
        itemScore: { $min: [1, { $divide: [{ $ifNull: [{ $first: "$itemHits.matches" }, 0] }, 3] }] },
        ratingScore: { $divide: [{ $ifNull: ["$rating", 0] }, 5] },
        popularityScore:
          maxOrderCount > 0
            ? { $divide: [{ $ln: { $add: [1, { $ifNull: ["$orderCount", 0] }] } }, Math.log(1 + maxOrderCount)] }
            : 0,
        interactionScore: {
          $min: [
            1,
            {
              $sum: {
                $map: {
                  input: {
                    $filter: { input: { $literal: restWeights }, as: "rw", cond: { $eq: ["$$rw.id", "$_id"] } },
                  },
                  as: "rw",
                  in: "$$rw.w",
                },
              },
            },
          ],
        },
      },
    },
    {
      $addFields: {
        recommendationScore: {
          $add: [
            { $multiply: ["$cuisineScore", WEIGHTS.cuisine] },
            { $multiply: ["$itemScore", WEIGHTS.item] },
            { $multiply: ["$ratingScore", WEIGHTS.rating] },
            { $multiply: ["$popularityScore", WEIGHTS.popularity] },
            { $multiply: ["$interactionScore", WEIGHTS.interaction] },
          ],
        },
      },
    },
    { $sort: { recommendationScore: -1, rating: -1, _id: 1 } },
    { $limit: limit },
    {
      $project: {
        name: 1, city: 1, address: 1, image: 1, rating: 1, cuisines: 1, priceForTwo: 1,
        avgDeliveryTime: 1, hasVegOptions: 1, orderCount: 1,
        recommendationScore: { $round: ["$recommendationScore", 4] },
        breakdown: {
          cuisine: { $round: ["$cuisineScore", 3] },
          items: { $round: ["$itemScore", 3] },
          rating: { $round: ["$ratingScore", 3] },
          popularity: { $round: ["$popularityScore", 3] },
          interaction: { $round: ["$interactionScore", 3] },
        },
      },
    },
  ];
}

const REASONS = [
  ["cuisine", "Matches cuisines you order"],
  ["interaction", "You've ordered here before"],
  ["items", "Serves dishes you often order"],
  ["rating", "Highly rated"],
  ["popularity", "Popular right now"],
];

async function getRecommendations(userId, limit = 10) {
  const profile = await UserPreference.findOne({ user: userId }).lean();
  const top = await Restaurant.findOne({ isApproved: true }).sort({ orderCount: -1 }).select("orderCount").lean();
  const results = await Restaurant.aggregate(buildPipeline(profile, top?.orderCount || 0, limit));
  const personalised = !!profile && profile.totalOrders > 0;
  return {
    personalised,
    data: results.map((r) => {
      const b = r.breakdown;
      const reason = personalised
        ? REASONS.map(([k, text]) => [text, WEIGHTS[k === "items" ? "item" : k] * b[k]]).sort((a, c) => c[1] - a[1])[0][0]
        : "Popular and well rated";
      return { ...r, reason };
    }),
  };
}

module.exports = { WEIGHTS, updatePreferenceProfile, buildPipeline, getRecommendations };
