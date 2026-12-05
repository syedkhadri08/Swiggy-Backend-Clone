// Small dependency-free fuzzy matcher (typos + partial keywords).

const normalize = (s) =>
  String(s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .trim();

const tokenize = (s) => normalize(s).split(/\s+/).filter(Boolean);

/** Levenshtein distance with an early-exit bound. */
function levenshtein(a, b, maxDist = Infinity) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > maxDist) return maxDist + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (cur[j] < rowMin) rowMin = cur[j];
    }
    if (rowMin > maxDist) return maxDist + 1;
    prev = cur;
  }
  return prev[b.length];
}

const allowedEdits = (len) => (len <= 3 ? 0 : len <= 6 ? 1 : 2);

/** Similarity (0..1) of one query token against one field token. 0 = no match. */
function tokenSimilarity(q, f) {
  if (q === f) return 1;
  if (q.length >= 2 && f.startsWith(q)) return 0.9; // partial keyword ("pizz" -> "pizza")
  if (q.length >= 3 && f.includes(q)) return 0.75;
  const maxEdits = allowedEdits(q.length);
  if (maxEdits === 0) return 0;
  const d = levenshtein(q, f, maxEdits);
  if (d <= maxEdits) return 0.8 - d * 0.1; // typo ("piza" -> "pizza")
  // typo inside a partial keyword ("pizzaa" vs prefix of longer word)
  if (f.length > q.length) {
    const d2 = levenshtein(q, f.slice(0, q.length), maxEdits);
    if (d2 <= maxEdits) return 0.7 - d2 * 0.1;
  }
  return 0;
}

/**
 * Score a query against weighted fields: [{ text, weight }].
 * Every query token must match something; returns 0 when any token has no match.
 */
function fuzzyScore(query, fields) {
  const qTokens = tokenize(query);
  if (qTokens.length === 0) return 0;
  const prepared = fields.map((f) => ({ tokens: tokenize(f.text), weight: f.weight }));
  let total = 0;
  for (const q of qTokens) {
    let best = 0;
    for (const f of prepared) {
      for (const t of f.tokens) {
        const s = tokenSimilarity(q, t) * f.weight;
        if (s > best) best = s;
      }
    }
    if (best === 0) return 0;
    total += best;
  }
  return total / qTokens.length;
}

module.exports = { normalize, tokenize, levenshtein, tokenSimilarity, fuzzyScore };
