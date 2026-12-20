/* Fit engine: compares a garment's finished measurements against the user's body. */

(function (root, D) {
  const { SIZES, SIZE_CHARTS, INSEAMS } = D;

  // Vertical body landmarks in inches from the top of the head.
  function bodyLevels(p) {
    const H = p.height;
    const inseam = Math.min(Math.max(p.inseam, H * 0.4), H * 0.5);
    const crotch = H - (inseam + 1);
    const hip = crotch - 3.5;
    const waist = hip - H * 0.11;
    const shoulder = H * 0.18;
    const knee = crotch + (H - crotch) * 0.47;
    return {
      H, inseam, shoulder, crotch, hip, waist, knee,
      chin: H * 0.125, neck: H * 0.158, armpit: H * 0.235, chest: H * 0.265,
      armLen: H * 0.35,
    };
  }

  function sizeIndex(size) { return SIZES.indexOf(size); }

  // Finished garment measurements for one size.
  function garmentSpecs(g, size, chartName) {
    const body = SIZE_CHARTS[chartName][size];
    const step = sizeIndex(size) - 2; // relative to M
    const lengthScale = chartName === 'womens' && g.slot !== 'bottom' ? 0.96 : 1;
    const spec = {};
    for (const k of Object.keys(g.ease)) spec[k] = body[k] + g.ease[k];
    if (g.length) spec.length = (g.length + step * 0.75) * lengthScale;
    if (g.sleeveLen) spec.sleeveLen = (g.sleeveLen + step * (g.sleeve === 'long' ? 0.6 : 0.25)) * lengthScale;
    return spec;
  }

  // Where this garment *should* end on this particular body.
  function idealLength(g, p) {
    const L = bodyLevels(p);
    switch (g.style) {
      case 'tee': return L.crotch - L.shoulder + 1;
      case 'vtee': return L.crotch - L.shoulder;
      case 'shirt': return L.crotch - L.shoulder + 3;
      case 'sweater': return L.crotch - L.shoulder;
      case 'blazer': return L.crotch - L.shoulder + 2;
      case 'dress': return L.knee + 3 - L.shoulder;
      case 'skirt': return L.knee + 3 - L.waist;
      default: return null;
    }
  }

  const LABELS = { chest: 'Chest', waist: 'Waist', hips: 'Hips', length: 'Length', sleeveLen: 'Sleeves', inseam: 'Inseam' };

  function classifyCirc(ease, target, tol) {
    if (ease < -0.5) return ['Too tight', 'bad'];
    const diff = ease - target;
    if (diff < -1.5 || ease < 0.5) return ['Snug', 'warn'];
    if (diff <= tol) return ['Just right', 'good'];
    if (diff <= tol + 3.5) return ['Roomy', 'warn'];
    return ['Too loose', 'bad'];
  }

  function classifyLength(diff, kind) {
    const shortWord = kind === 'sleeveLen' ? 'Short sleeves for you' : 'Runs short';
    if (diff < -4) return [kind === 'sleeveLen' ? 'Too short' : 'Cropped', 'bad'];
    if (diff < -1.5) return [shortWord, 'warn'];
    if (diff <= 1.5) return ['Just right', 'good'];
    if (diff <= 4) return ['Runs long', 'warn'];
    return ['Too long', 'bad'];
  }

  const RANK = { good: 0, warn: 1, bad: 2 };

  function evaluate(g, size, profile, inseam) {
    const spec = garmentSpecs(g, size, profile.chart);
    const rows = [];
    for (const k of ['chest', 'waist', 'hips']) {
      if (spec[k] == null) continue;
      const ease = spec[k] - profile[k];
      const tol = g.slot === 'bottom' && k === 'waist' ? 1.5 : 2.5;
      const [verdict, level] = classifyCirc(ease, g.ease[k], tol);
      rows.push({ key: k, label: LABELS[k], body: profile[k], garment: spec[k], ease, verdict, level });
    }
    if (spec.length != null) {
      const ideal = idealLength(g, profile);
      const diff = spec.length - ideal;
      const [verdict, level] = classifyLength(diff, 'length');
      rows.push({ key: 'length', label: LABELS.length, body: ideal, garment: spec.length, ease: diff, verdict, level });
    }
    if (g.sleeve === 'long') {
      const armLen = bodyLevels(profile).armLen;
      const diff = spec.sleeveLen - armLen;
      const [verdict, level] = classifyLength(diff, 'sleeveLen');
      rows.push({ key: 'sleeveLen', label: LABELS.sleeveLen, body: armLen, garment: spec.sleeveLen, ease: diff, verdict, level });
    }
    if (g.slot === 'bottom' && g.leg && inseam != null) {
      const diff = inseam - profile.inseam;
      let verdict, level;
      if (diff < -1.5) [verdict, level] = ['Too short', 'bad'];
      else if (diff < -0.5) [verdict, level] = ['Ankle length', 'warn'];
      else if (diff <= 1.5) [verdict, level] = ['Just right', 'good'];
      else if (diff <= 3) [verdict, level] = ['Bunches at hem', 'warn'];
      else [verdict, level] = ['Too long', 'bad'];
      rows.push({ key: 'inseam', label: LABELS.inseam, body: profile.inseam, garment: inseam, ease: diff, verdict, level });
    }
    const worst = rows.reduce((w, r) => (RANK[r.level] > RANK[w] ? r.level : w), 'good');
    return { size, spec, rows, overall: worst };
  }

  // Pick the size with the least deviation from the designed fit; tightness costs the most.
  function recommendSize(g, profile) {
    let best = null;
    for (const size of SIZES) {
      const spec = garmentSpecs(g, size, profile.chart);
      let score = 0;
      for (const k of ['chest', 'waist', 'hips']) {
        if (spec[k] == null) continue;
        const ease = spec[k] - profile[k];
        const weight = (g.slot === 'bottom' && k === 'waist') || (g.slot !== 'bottom' && k === 'chest') ? 1.5 : 1;
        score += ease < -0.5 ? 20 + 10 * Math.abs(ease) : Math.abs(ease - g.ease[k]) * weight;
      }
      if (!best || score < best.score) best = { size, score };
    }
    return best.size;
  }

  function recommendInseam(profile) {
    const options = INSEAMS[profile.chart];
    return options.reduce((b, v) => (Math.abs(v - (profile.inseam + 0.5)) < Math.abs(b - (profile.inseam + 0.5)) ? v : b));
  }

  const api = { bodyLevels, garmentSpecs, idealLength, evaluate, recommendSize, recommendInseam };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Fit = api;
})(
  typeof window !== 'undefined' ? window : globalThis,
  // In the browser, data.js defines these as globals.
  typeof module !== 'undefined' ? require('./data.js') : { SIZES, SIZE_CHARTS, INSEAMS },
);
