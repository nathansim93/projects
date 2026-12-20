/* Color analysis: how well a garment color suits a skin tone and undertone. */

(function (root) {
  const NAMED = typeof module !== 'undefined' ? require('./data.js').NAMED_COLORS : NAMED_COLORS;

  function hexToRgb(hex) {
    const h = hex.replace('#', '');
    const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function rgbToHex([r, g, b]) {
    return '#' + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
  }

  function hexToHsl(hex) {
    const [r, g, b] = hexToRgb(hex).map((v) => v / 255);
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const l = (max + min) / 2;
    if (max === min) return { h: 0, s: 0, l };
    const d = max - min;
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    let h;
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    return { h: h * 60, s, l };
  }

  function shade(hex, amount) {
    // amount < 0 darkens, > 0 lightens
    const rgb = hexToRgb(hex);
    return rgbToHex(rgb.map((v) => (amount < 0 ? v * (1 + amount) : v + (255 - v) * amount)));
  }

  function depthOf(skinHex) {
    const { l } = hexToHsl(skinHex);
    if (l > 0.72) return 'light';
    if (l > 0.45) return 'medium';
    return 'deep';
  }

  // Seasonal label, as used in personal color analysis.
  function seasonOf(skinHex, undertone) {
    const depth = depthOf(skinHex);
    if (undertone === 'warm') return depth === 'light' ? 'Spring' : 'Autumn';
    if (undertone === 'cool') return depth === 'deep' ? 'Winter' : 'Summer';
    return depth === 'light' ? 'Soft Summer' : depth === 'deep' ? 'Deep Autumn' : 'Soft Autumn';
  }

  function scoreColor(hex, skinHex, undertone) {
    const c = hexToHsl(hex);
    const skin = hexToHsl(skinHex);
    const depth = depthOf(skinHex);
    const reasons = [];
    let score = 58;

    const chroma = c.s * (1 - Math.abs(2 * c.l - 1));
    const isNeutral = chroma < 0.1;
    const warmth = Math.cos(((c.h - 45) * Math.PI) / 180); // +1 orange/gold, -1 blue

    if (isNeutral) {
      // Neutrals: judged on lightness against the undertone.
      if (c.l < 0.15) {
        if (undertone === 'cool' || depth === 'deep') { score += 22; reasons.push('Black gives you crisp, high contrast.'); }
        else { score += 4; reasons.push('Black can look harsh; charcoal or chocolate is softer.'); }
      } else if (c.l > 0.95) {
        if (undertone === 'warm') { score -= 4; reasons.push('Stark white can look cold; ivory is kinder to warm skin.'); }
        else { score += 18; reasons.push('Clean white flatters cool and neutral undertones.'); }
      } else {
        const yellowish = hexToRgb(hex)[0] - hexToRgb(hex)[2]; // warm neutrals lean red/yellow
        if ((yellowish > 8 && undertone === 'warm') || (yellowish < -4 && undertone === 'cool')) {
          score += 14; reasons.push('A neutral whose temperature matches your undertone.');
        } else { score += 6; reasons.push('Easy neutral to pair with anything.'); }
      }
    } else {
      const strength = Math.min(1, chroma * 2 + 0.3);
      let match;
      if (undertone === 'neutral') match = 0.55 - Math.abs(warmth) * 0.35;
      else match = warmth * (undertone === 'warm' ? 1 : -1);
      score += 34 * match * strength;
      if (match > 0.4) reasons.push(undertone === 'neutral' ? 'Balanced hue that suits a neutral undertone.' : `Hue harmonizes with your ${undertone} undertone.`);
      else if (match < -0.3) reasons.push(`Hue clashes with a ${undertone} undertone.`);

      // Saturation vs depth: deep skin carries vivid color well, light skin can be overpowered.
      if (depth === 'deep' && c.s > 0.55) { score += 8; reasons.push('Rich saturation stands up to deeper skin.'); }
      if (depth === 'light' && c.s > 0.75 && c.l < 0.45) { score -= 8; reasons.push('Very intense; may overpower lighter skin.'); }
    }

    // Too close to the skin itself washes the face out.
    const hueGap = Math.min(Math.abs(c.h - skin.h), 360 - Math.abs(c.h - skin.h));
    const lGap = Math.abs(c.l - skin.l);
    if (lGap < 0.1 && hueGap < 25 && !isNeutral) { score -= 22; reasons.push('Very close to your skin tone, so it can wash you out.'); }
    else if (lGap > 0.35) { score += 5; reasons.push('Good contrast with your complexion.'); }

    score = Math.round(Math.max(5, Math.min(98, score)));
    let verdict;
    if (score >= 78) verdict = 'Great match';
    else if (score >= 60) verdict = 'Works well';
    else if (score >= 45) verdict = 'Wearable, keep it away from the face';
    else verdict = 'Not your strongest';
    return { score, verdict, reasons };
  }

  function palette(skinHex, undertone) {
    return NAMED.map(([name, hex]) => ({ name, hex, ...scoreColor(hex, skinHex, undertone) }))
      .sort((a, b) => b.score - a.score);
  }

  const api = { hexToHsl, shade, depthOf, seasonOf, scoreColor, palette };
  if (typeof module !== 'undefined') module.exports = api;
  else root.ColorAdvisor = api;
})(typeof window !== 'undefined' ? window : globalThis);
