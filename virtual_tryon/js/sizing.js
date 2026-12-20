/* Size advice: estimate body measurements from height and weight, and pick a size from a typical chart. */

(function (root) {
  const CM = 2.54;

  // Rough population averages. A tape measure is always better; the page says so.
  const MODELS = {
    mens: { h: 175, w: 75, chest: [100, 0.55, -0.15], waist: [87, 0.85, -0.45], hips: [99, 0.45, -0.1] },
    womens: { h: 163, w: 62, chest: [92, 0.6, -0.2], waist: [76, 0.8, -0.4], hips: [100, 0.65, -0.15] },
  };

  // Returns inches. chest/waist/hips = base + perKg * (weight - ref) + perCm * (height - ref).
  function estimateBody(sex, heightCm, weightKg) {
    const m = MODELS[sex] || MODELS.mens;
    const one = ([base, perKg, perCm]) => Math.round(((base + perKg * (weightKg - m.w) + perCm * (heightCm - m.h)) / CM) * 2) / 2;
    return { chest: one(m.chest), waist: one(m.waist), hips: one(m.hips), inseam: Math.round(((heightCm * 0.45) / CM) * 2) / 2 };
  }

  // Typical US ready-to-wear body measurements per size, in inches (chest, waist, hips).
  const TYPICAL = {
    mens: { XS: [33, 27, 33.5], S: [36, 30, 36.5], M: [39, 33, 39.5], L: [42, 36, 42.5], XL: [45, 39, 45.5], XXL: [48, 42.5, 48.5], '3XL': [51.5, 46.5, 52] },
    womens: { XS: [32.5, 25.5, 35.5], S: [34.5, 27.5, 37.5], M: [36.5, 29.5, 39.5], L: [39, 32, 42], XL: [42, 35, 45], XXL: [45, 38.5, 48], '3XL': [48.5, 42, 51.5] },
  };

  // Which measurements matter for each kind of garment, with weights.
  const WEIGHTS = { top: [1.5, 0.5, 0], outerwear: [1.5, 0.5, 0], bottom: [0, 1.5, 1], dress: [1, 1, 1] };

  function typicalSize(kind, body, sex) {
    const w = WEIGHTS[kind];
    const chart = TYPICAL[sex] || TYPICAL.mens;
    if (!w || !body) return null;
    const mine = [body.chest, body.waist, body.hips];
    const score = (ref) => ref.reduce((sum, v, i) => sum + Math.abs(mine[i] - v) * w[i], 0);
    const labels = Object.keys(chart);
    const size = labels.reduce((best, s) => (score(chart[s]) < score(chart[best]) ? s : best));
    // Outside the chart when the measurement that matters most is well past the end sizes.
    const key = w.indexOf(Math.max(...w));
    const first = chart[labels[0]][key], last = chart[labels[labels.length - 1]][key];
    const outside = mine[key] > last + 2.5 ? 'above' : mine[key] < first - 2.5 ? 'below' : null;
    return { size, outside, used: ['chest', 'waist', 'hips'].filter((_, i) => w[i] > 0) };
  }

  const api = { estimateBody, typicalSize, TYPICAL };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Sizing = api;
})(typeof window !== 'undefined' ? window : globalThis);
