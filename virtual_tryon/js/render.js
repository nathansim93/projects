/* SVG renderer: draws a proportional mannequin and layers garments over it. */

(function (root) {
  const PX = 6.8; // pixels per inch
  const FLOOR = 612;
  const CX = 190;
  const VIEW_W = 500;
  const VIEW_H = 630;

  const n = (v) => Math.round(v * 10) / 10;
  const pt = ([x, y]) => `${n(x)},${n(y)}`;
  const mirror = ([x, y]) => [2 * CX - x, y];
  const lerp = (a, b, t) => a + (b - a) * t;

  // Smooth path through points (Catmull-Rom converted to cubic Béziers).
  function curve(pts, move = true) {
    let d = (move ? 'M' : 'L') + pt(pts[0]);
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
      const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
      const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
      d += ` C${pt(c1)} ${pt(c2)} ${pt(p2)}`;
    }
    return d;
  }

  // Piecewise-linear lookup in a [[y, value], ...] table sorted by y.
  function interp(table, y) {
    if (y <= table[0][0]) return table[0][1];
    for (let i = 1; i < table.length; i++) {
      if (y <= table[i][0]) {
        const [y0, v0] = table[i - 1], [y1, v1] = table[i];
        return lerp(v0, v1, (y - y0) / (y1 - y0 || 1));
      }
    }
    return table[table.length - 1][1];
  }

  function geometry(p) {
    const L = Fit.bodyLevels(p);
    const top = FLOOR - L.H * PX;
    const Y = (inch) => top + inch * PX;
    const W = (inch) => inch * PX;
    const male = p.chart === 'mens';
    const y = {
      top, chin: Y(L.chin), neck: Y(L.neck), shoulder: Y(L.shoulder), armpit: Y(L.armpit),
      chest: Y(L.chest), waist: Y(L.waist), hip: Y(L.hip), crotch: Y(L.crotch), knee: Y(L.knee),
      calf: Y(L.crotch + (L.H - L.crotch) * 0.68), ankle: FLOOR - W(3), floor: FLOOR,
    };
    const hw = {
      neck: W(male ? 2.4 : 2.0),
      chest: W((p.chest / Math.PI) * 0.6),
      waist: W((p.waist / Math.PI) * 0.585),
      hip: W((p.hips / Math.PI) * 0.61),
    };
    hw.shoulder = hw.chest * (male ? 1.27 : 1.14);
    const kneeR = W(1.9 + p.hips * 0.018);
    const leg = { cx: Math.max(hw.hip * 0.5, kneeR + W(0.45)), kneeR, calfR: kneeR * 1.02, ankleR: W(1.3) };

    // Arm as three cross-sections: shoulder, elbow, wrist.
    const armR = W(1.45 + p.chest * 0.018);
    const S = { x: CX + hw.shoulder - armR * 0.7, y: y.shoulder + W(1.6), r: armR };
    const E = { x: Math.max(S.x + W(0.6), CX + hw.waist + armR * 0.85 + W(0.9)), y: y.waist, r: armR * 0.82 };
    const Wr = { x: 0, y: y.crotch - W(1), r: W(1.05) };
    Wr.x = Math.max(E.x + W(0.8), CX + hw.hip + Wr.r + W(0.8));
    const seg1 = Math.hypot(E.x - S.x, E.y - S.y), seg2 = Math.hypot(Wr.x - E.x, Wr.y - E.y);

    function armAt(t) {
      // t = 0 at shoulder, 1 at wrist; beyond 1 continues over the hand.
      const d = t * (seg1 + seg2);
      if (d <= seg1) { const u = d / seg1; return { x: lerp(S.x, E.x, u), y: lerp(S.y, E.y, u), r: lerp(S.r, E.r, u) }; }
      const u = (d - seg1) / seg2;
      return { x: lerp(E.x, Wr.x, u), y: lerp(E.y, Wr.y, u), r: u <= 1 ? lerp(E.r, Wr.r, u) : Wr.r * 1.2 };
    }

    const widthTable = [
      [y.neck, hw.neck], [y.shoulder + W(1.2), hw.shoulder], [y.armpit, hw.chest], [y.chest, hw.chest],
      [y.waist, hw.waist], [y.hip, hw.hip], [y.crotch, hw.hip * 0.97],
      [y.knee, leg.cx + kneeR], [y.calf, leg.cx + leg.calfR], [y.ankle, leg.cx + leg.ankleR],
    ];
    return { L, y, hw, leg, S, E, Wr, armAt, W, male, bodyHW: (yy) => interp(widthTable, yy) };
  }

  /* ---------- body ---------- */

  function drawBody(g, skin) {
    const { y, hw, leg, W } = g;
    const R = [
      [CX + hw.neck, y.chin - W(0.6)], [CX + hw.neck, y.neck], [CX + hw.shoulder * 0.86, y.shoulder],
      [CX + hw.shoulder, y.shoulder + W(1.3)], [CX + hw.chest, y.armpit], [CX + hw.chest, y.chest],
      [CX + hw.waist, y.waist], [CX + hw.hip, y.hip], [CX + hw.hip * 0.97, y.crotch],
      [CX + leg.cx + leg.kneeR, y.knee], [CX + leg.cx + leg.calfR, y.calf], [CX + leg.cx + leg.ankleR, y.ankle],
    ];
    const foot = [[CX + leg.cx + leg.ankleR + W(0.3), FLOOR], [CX + leg.cx - leg.ankleR - W(0.5), FLOOR]];
    const inner = [
      [CX + leg.cx - leg.ankleR, y.ankle], [CX + leg.cx - leg.calfR * 0.82, y.calf],
      [CX + leg.cx - leg.kneeR * 0.9, y.knee], [CX + W(0.25), y.crotch],
    ];
    const d = curve(R) + ` L${pt(foot[0])} L${pt(foot[1])}` + curve(inner, false)
      + curve(inner.map(mirror).reverse(), false) + ` L${pt(mirror(foot[1]))} L${pt(mirror(foot[0]))}`
      + curve(R.map(mirror).reverse(), false) + ' Z';

    const arm = (flip) => {
      const f = flip ? mirror : (p) => p;
      const { S, E, Wr } = g;
      const pts = [
        [S.x - S.r * 0.3, y.shoulder + W(0.2)], [S.x + S.r, S.y + W(0.8)], [E.x + E.r, E.y], [Wr.x + Wr.r, Wr.y + W(0.6)],
        [Wr.x - Wr.r, Wr.y + W(0.6)], [E.x - E.r, E.y], [CX + hw.chest - W(0.6), y.armpit + W(0.6)],
      ].map(f);
      const hand = f([Wr.x + W(0.15), Wr.y + W(3.2)]);
      return `<path d="${curve(pts)} Z" fill="${skin}" />`
        + `<ellipse cx="${n(hand[0])}" cy="${n(hand[1])}" rx="${n(W(1.5))}" ry="${n(W(3.3))}" fill="${skin}" />`;
    };

    const head = `<ellipse cx="${CX}" cy="${n((y.top + y.chin) / 2 + W(0.2))}" rx="${n(W(g.L.H * 0.05))}" ry="${n((y.chin - y.top) / 2 + W(0.2))}" fill="${skin}" />`;
    const shadeSkin = ColorAdvisor.shade(skin, -0.25);
    return `<g class="body" stroke="${shadeSkin}" stroke-width="0.8">${arm(false)}${arm(true)}<path d="${d}" fill="${skin}" />${head}`
      + `<path d="${d}" fill="url(#shade)" stroke="none" /></g>`;
  }

  /* ---------- garments ---------- */

  function easeFactor(spec, profile, key) {
    if (spec[key] == null) return 1;
    return 1 + Math.max(0, spec[key] - profile[key]) / profile[key];
  }

  function chainEdge(chain) {
    const table = chain.map(([x, yy]) => [yy, x]).sort((a, b) => a[0] - b[0]);
    return (yy) => interp(table, yy);
  }

  // Torso shell shared by tops, dresses and jackets. Returns right-side chain.
  function torsoChain(g, item, spec, profile, hemY) {
    const { y, hw, W } = g;
    const gm = item.garment;
    const fc = easeFactor(spec, profile, 'chest');
    const fw = easeFactor(spec, profile, 'waist');
    const fh = easeFactor(spec, profile, 'hips');
    const drop = gm.style === 'sweater' ? W(1) : 0;
    const shoulderHW = hw.shoulder * (1 + (fc - 1) * 0.5) + drop;
    const levels = [
      [y.neck - W(0.3), hw.neck + W(0.5)],
      [y.shoulder + W(0.4), shoulderHW * 0.9],
      [y.shoulder + W(1.4) + drop * 0.5, shoulderHW],
      [y.armpit + (fc - 1) * W(4), hw.chest * fc],
      [y.chest, hw.chest * fc],
    ];
    const drape = gm.drape || 0.9;
    const isDress = gm.slot === 'dress';
    const down = [[y.waist, hw.waist * fw], [y.hip, hw.hip * fh]];
    if (isDress) down.push([y.crotch, hw.hip * fh * 1.05], [hemY, hw.hip * fh * 1.3]);
    else down.push([y.crotch, hw.hip * 0.97 * fh]);
    let prev = levels[levels.length - 1][1];
    for (const [yy, w] of down) {
      if (yy >= hemY) break;
      const width = Math.max(w, prev * drape);
      levels.push([yy, width]);
      prev = width;
    }
    const last = levels[levels.length - 1];
    const hemBody = g.bodyHW(Math.min(hemY, y.crotch)) * (isDress ? fh * 1.3 : fh);
    levels.push([hemY, Math.max(hemBody, last[1] * drape, isDress ? last[1] : 0)]);
    return levels.map(([yy, w]) => [CX + w, yy]);
  }

  function sleevePaths(g, item, spec, chainR, fill, stroke) {
    const gm = item.garment;
    if (!gm.sleeve || gm.sleeve === 'none') return { svg: '', endY: null };
    const armLen = g.L.armLen;
    let tEnd = gm.sleeve === 'cap' ? 0.16 : spec.sleeveLen / armLen;
    tEnd = Math.min(tEnd, 1.15);
    const ef = gm.style === 'sweater' ? 1.38 : gm.sleeve === 'short' ? 1.28 : 1.16;
    const ts = [];
    for (let t = 0.12; t < tEnd; t += 0.1) ts.push(t);
    ts.push(tEnd);
    const outer = ts.map((t) => { const a = g.armAt(t); return [a.x + a.r * ef, a.y]; });
    const inner = ts.slice().reverse().filter((t) => t > 0.22 || t === tEnd).map((t) => { const a = g.armAt(t); return [a.x - a.r * ef, a.y]; });
    const shoulderPt = chainR[2];
    const armpitPt = chainR[3];
    const pts = [chainR[1], shoulderPt, ...outer, ...inner, [armpitPt[0] - g.W(0.2), armpitPt[1]]];
    const d = curve(pts) + ' Z';
    const end = g.armAt(tEnd);
    let cuff = '';
    if (gm.sleeve === 'long') {
      const c1 = [end.x - end.r * ef, end.y], c2 = [end.x + end.r * ef, end.y];
      const up = g.W(1.6);
      cuff = `<path d="M${pt([c1[0], c1[1] - up])} L${pt([c2[0], c2[1] - up])}" stroke="${stroke}" stroke-width="1" fill="none" />`;
    }
    const one = `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="1" /><path d="${d}" fill="url(#shade)" stroke="none" />`;
    const both = one + cuff;
    return { svg: `<g>${both}</g><g transform="translate(${2 * CX},0) scale(-1,1)">${both}</g>`, endY: end.y };
  }

  function stressMarks(rows, edge, levelY, stroke) {
    let s = '';
    for (const r of rows) {
      const yy = levelY[r.key];
      if (yy == null) continue;
      const x = edge(yy) - CX;
      if (r.verdict === 'Too tight' || r.verdict === 'Snug') {
        for (const side of [1, -1]) {
          for (let i = 0; i < 3; i++) {
            const y0 = yy - 6 + i * 6;
            s += `<path d="M${n(CX + side * x * 0.96)},${n(y0 - 4)} Q${n(CX + side * x * 0.75)},${n(y0)} ${n(CX + side * x * 0.5)},${n(y0 + 3)}" stroke="${stroke}" stroke-width="${r.verdict === 'Too tight' ? 1.4 : 0.9}" fill="none" opacity="0.7" />`;
          }
        }
      } else if (r.verdict === 'Roomy' || r.verdict === 'Too loose') {
        for (const side of [1, -1]) {
          s += `<path d="M${n(CX + side * x * 0.82)},${n(yy - 18)} q${n(side * 3)},18 0,36" stroke="${stroke}" stroke-width="0.9" fill="none" opacity="0.55" />`;
        }
      }
    }
    return s;
  }

  function drawTopLike(g, item, profile, fit, under) {
    const { y, hw, W } = g;
    const gm = item.garment;
    const spec = fit.spec;
    const fill = item.color;
    const stroke = ColorAdvisor.shade(fill, -0.35);
    const hemY = gm.slot === 'dress' ? y.waist + (spec.length * PX - (y.waist - y.shoulder)) : y.shoulder + spec.length * PX;
    const hem = Math.min(hemY, FLOOR - 2);
    const chain = torsoChain(g, item, spec, profile, hem);
    const left = chain.map(mirror).reverse();
    const neckW = hw.neck + W(0.5);
    let neck;
    if (gm.style === 'vtee' || gm.style === 'dress') neck = ` L${pt([CX, y.chest - W(gm.style === 'dress' ? 0 : 2)])} L${pt([CX + neckW, y.neck - W(0.3)])}`;
    else if (gm.style === 'blazer') neck = ` L${pt([CX + neckW, y.neck - W(0.3)])}`;
    else neck = ` Q${pt([CX, y.neck + W(2.4)])} ${pt([CX + neckW, y.neck - W(0.3)])}`;
    const hemCurve = ` Q${pt([CX, hem + (gm.style === 'shirt' ? W(1.5) : W(0.6))])} ${pt(left[0])}`;
    const d = `M${pt([CX - neckW, y.neck - W(0.3)])}${neck}` + curve(chain, false) + hemCurve + curve(left, false) + ' Z';

    const sleeves = sleevePaths(g, item, spec, chain, fill, stroke);
    let details = '';
    if (gm.style === 'shirt') {
      details += `<path d="M${CX},${n(y.neck + W(1.2))} L${CX},${n(hem + W(1.2))}" stroke="${stroke}" stroke-width="1" />`;
      for (let yy = y.neck + W(3); yy < hem - W(1); yy += W(3.4)) details += `<circle cx="${CX + 3}" cy="${n(yy)}" r="1.4" fill="${stroke}" />`;
      details += `<path d="M${pt([CX - neckW, y.neck - W(0.4)])} L${pt([CX - W(0.3), y.neck + W(1.6)])} L${pt([CX - neckW - W(0.6), y.neck + W(2)])} Z M${pt([CX + neckW, y.neck - W(0.4)])} L${pt([CX + W(0.3), y.neck + W(1.6)])} L${pt([CX + neckW + W(0.6), y.neck + W(2)])} Z" fill="${ColorAdvisor.shade(fill, 0.08)}" stroke="${stroke}" stroke-width="1" />`;
    } else if (gm.style === 'sweater') {
      details += `<path d="M${pt([chain[chain.length - 1][0] - 1, hem - W(1.4)])} L${pt([mirror(chain[chain.length - 1])[0] + 1, hem - W(1.4)])}" stroke="${stroke}" stroke-width="1" />`;
      details += `<path d="M${pt([CX - neckW, y.neck - W(0.3)])} Q${pt([CX, y.neck + W(2.4)])} ${pt([CX + neckW, y.neck - W(0.3)])}" stroke="${stroke}" stroke-width="3" fill="none" opacity="0.5" />`;
    } else if (gm.style === 'dress') {
      details += `<path d="M${pt([CX - W(0.5), y.chest - W(0.5)])} Q${pt([CX + W(2), y.waist - W(1)])} ${pt([CX + hw.waist * 0.9, y.waist + W(0.4)])} L${pt([CX + hw.hip * 0.5, hem])}" stroke="${stroke}" stroke-width="1.1" fill="none" />`;
      details += `<path d="M${pt([CX - hw.waist, y.waist])} L${pt([CX + hw.waist * 1.05, y.waist])}" stroke="${stroke}" stroke-width="2.2" />`;
      details += `<path d="M${pt([CX + hw.waist, y.waist])} l6,16 M${pt([CX + hw.waist, y.waist])} l-2,18" stroke="${stroke}" stroke-width="2" />`;
    } else if (gm.style === 'blazer') {
      const vBottom = y.waist - W(1);
      const underFill = under || ColorAdvisor.shade('#dcd6cd', 0);
      details += `<path d="M${pt([CX - neckW + W(0.3), y.neck])} L${pt([CX, vBottom])} L${pt([CX + neckW - W(0.3), y.neck])} Z" fill="${underFill}" stroke="${stroke}" stroke-width="0.8" />`;
      details += `<path d="M${pt([CX - neckW, y.neck - W(0.3)])} L${pt([CX - hw.chest * 0.55, y.chest])} L${pt([CX - W(0.6), vBottom])} Z M${pt([CX + neckW, y.neck - W(0.3)])} L${pt([CX + hw.chest * 0.55, y.chest])} L${pt([CX + W(0.6), vBottom])} Z" fill="${ColorAdvisor.shade(fill, -0.12)}" stroke="${stroke}" stroke-width="1" />`;
      details += `<path d="M${CX},${n(vBottom)} L${CX},${n(hem)}" stroke="${stroke}" stroke-width="1" />`;
      details += `<circle cx="${CX + 4}" cy="${n(y.waist + W(1))}" r="2.2" fill="${stroke}" />`;
      details += `<path d="M${pt([CX + hw.waist * 0.4, y.hip - W(1)])} l${n(W(3.5))},0 M${pt([CX - hw.waist * 0.4, y.hip - W(1)])} l${n(-W(3.5))},0" stroke="${stroke}" stroke-width="1.2" />`;
    }

    const edge = chainEdge(chain);
    const levelY = { chest: y.chest, waist: y.waist, hips: Math.min(y.hip, hem - 4), length: hem, sleeveLen: sleeves.endY };
    const stress = stressMarks(fit.rows, edge, levelY, stroke);
    const svg = `<g class="garment">${sleeves.svg}<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="1" /><path d="${d}" fill="url(#shade)" stroke="none" />${details}${stress}</g>`;
    return { svg, edge, levelY };
  }

  function drawBottom(g, item, profile, fit) {
    const { y, hw, leg, W } = g;
    const gm = item.garment;
    const spec = fit.spec;
    const fill = item.color;
    const stroke = ColorAdvisor.shade(fill, -0.35);
    const fw = easeFactor(spec, profile, 'waist');
    const fh = easeFactor(spec, profile, 'hips');
    const wbY = y.waist + (y.hip - y.waist) * (gm.rise || 0);
    const wbHW = g.bodyHW(wbY) * fw;
    let d, details = '', hemY;

    if (gm.style === 'skirt') {
      hemY = Math.min(y.waist + spec.length * PX, FLOOR - 2);
      const R = [[CX + wbHW, wbY], [CX + hw.hip * fh, y.hip], [CX + hw.hip * fh * 1.38, hemY]];
      const Lf = R.map(mirror).reverse();
      d = `M${pt(Lf[Lf.length - 1])} L${pt(R[0])}` + curve(R, false) + ` Q${pt([CX, hemY + W(0.8)])} ${pt(Lf[0])}` + curve(Lf, false) + ' Z';
      for (const k of [-0.5, 0, 0.5]) details += `<path d="M${n(CX + k * wbHW)},${n(wbY + W(1.5))} L${n(CX + k * hw.hip * fh * 1.3)},${n(hemY)}" stroke="${stroke}" stroke-width="0.8" opacity="0.6" />`;
      details += `<path d="M${pt([CX - wbHW, wbY + W(1.3)])} L${pt([CX + wbHW, wbY + W(1.3)])}" stroke="${stroke}" stroke-width="1" />`;
    } else {
      const inseam = item.inseam != null ? item.inseam : profile.inseam;
      hemY = y.crotch + inseam * PX;
      const bunch = hemY > FLOOR;
      hemY = Math.min(hemY, FLOOR + 1);
      const shape = { slim: [1.12, 0.85], straight: [1.28, 1.12], wide: [1.75, 1.85], short: [1.1, 1.1] }[gm.leg] || [1.2, 1];
      const thighOuter = Math.max(hw.hip * 0.97 * fh, leg.cx + leg.kneeR * 1.3);
      const kneeR = leg.kneeR * shape[0] * Math.sqrt(fh);
      const hemR = Math.max(leg.kneeR * shape[1], leg.ankleR * 1.2);
      const legAt = (yy) => (yy <= y.knee ? lerp(thighOuter - leg.cx, kneeR, (yy - y.crotch) / (y.knee - y.crotch)) : lerp(kneeR, hemR, (yy - y.knee) / (FLOOR - y.knee)));
      const outer = [[CX + wbHW, wbY], [CX + hw.hip * fh, y.hip], [CX + thighOuter, y.crotch + W(1)]];
      if (hemY > y.knee + 2) outer.push([CX + leg.cx + kneeR, y.knee]);
      const hemRadius = legAt(hemY);
      outer.push([CX + leg.cx + hemRadius, hemY]);
      const inner = [[CX + leg.cx - hemRadius, hemY]];
      if (hemY > y.knee + 2) inner.push([CX + leg.cx - kneeR, y.knee]);
      inner.push([CX + W(0.35), y.crotch + W(1.3)]);
      for (const p of inner) p[0] = Math.max(p[0], CX + W(0.2));
      d = `M${pt(mirror(outer[0]))} L${pt(outer[0])}` + curve(outer, false) + curve(inner, false)
        + curve(inner.map(mirror).reverse(), false) + curve(outer.map(mirror).reverse(), false) + ' Z';
      details += `<path d="M${pt([CX - wbHW, wbY + W(1.4)])} L${pt([CX + wbHW, wbY + W(1.4)])}" stroke="${stroke}" stroke-width="1" />`;
      if (gm.style === 'jeans') {
        details += `<path d="M${n(CX + 2)},${n(wbY + W(1.4))} L${n(CX + 2)},${n(y.crotch - W(0.5))} Q${n(CX + 2)},${n(y.crotch + W(0.6))} ${n(CX - 3)},${n(y.crotch + W(1))}" stroke="#d9a441" stroke-width="0.9" fill="none" />`;
        for (const s of [1, -1]) details += `<path d="M${n(CX + s * wbHW * 0.92)},${n(wbY + W(1.4))} Q${n(CX + s * wbHW * 0.55)},${n(wbY + W(2.2))} ${n(CX + s * wbHW * 0.45)},${n(wbY + W(1.4))}" stroke="#d9a441" stroke-width="0.9" fill="none" />`;
      } else if (gm.style !== 'base') {
        details += `<path d="M${CX},${n(wbY + W(1.4))} L${CX},${n(y.crotch)}" stroke="${stroke}" stroke-width="0.8" />`;
        for (const s of [1, -1]) details += `<path d="M${n(CX + s * leg.cx)},${n(y.crotch + W(3))} L${n(CX + s * leg.cx)},${n(hemY - 2)}" stroke="${stroke}" stroke-width="0.7" opacity="0.5" />`;
      }
      if (bunch) {
        for (const s of [1, -1]) for (let i = 0; i < 3; i++) {
          const yy = FLOOR - W(1.2) - i * W(1.3);
          details += `<path d="M${n(CX + s * (leg.cx - hemRadius))},${n(yy)} q${n(s * hemRadius)},4 ${n(s * hemRadius * 2)},0" stroke="${stroke}" stroke-width="0.9" fill="none" />`;
        }
      }
    }
    const edge = (yy) => CX + (yy < y.hip ? lerp(wbHW, hw.hip * fh, (yy - wbY) / (y.hip - wbY)) : g.bodyHW(Math.min(yy, y.crotch)) * fh);
    const levelY = { waist: wbY + 3, hips: y.hip, length: hemY, inseam: hemY };
    const stress = stressMarks(fit.rows, edge, levelY, stroke);
    return { svg: `<g class="garment"><path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="1" /><path d="${d}" fill="url(#shade)" stroke="none" />${details}${stress}</g>`, edge, levelY };
  }

  const LEVEL_COLORS = { good: ['#e3f4ea', '#1e7a46'], warn: ['#fff2d6', '#9a6400'], bad: ['#fde3e1', '#b3261e'] };

  function callouts(drawn, rows) {
    const items = rows.filter((r) => drawn.levelY[r.key] != null)
      .map((r) => ({ r, y: drawn.levelY[r.key] }))
      .sort((a, b) => a.y - b.y);
    let lastY = -100;
    let s = '';
    const labelX = 352;
    for (const it of items) {
      const ly = Math.max(it.y, lastY + 26);
      lastY = ly;
      const [bg, fg] = LEVEL_COLORS[it.r.level];
      const ex = drawn.edge(it.y);
      s += `<path d="M${n(ex + 2)},${n(it.y)} L${labelX - 14},${n(it.y)} L${labelX - 4},${n(ly)}" stroke="${fg}" stroke-width="1" fill="none" stroke-dasharray="2 2" />`;
      s += `<circle cx="${n(ex + 2)}" cy="${n(it.y)}" r="2.5" fill="${fg}" />`;
      s += `<rect x="${labelX - 4}" y="${n(ly - 10)}" width="146" height="20" rx="10" fill="${bg}" stroke="${fg}" stroke-width="0.8" />`;
      s += `<text x="${labelX + 6}" y="${n(ly + 4)}" font-size="11" fill="${fg}"><tspan font-weight="600">${it.r.label}</tspan> · ${it.r.verdict}</text>`;
    }
    return `<g class="callouts">${s}</g>`;
  }

  function heightRuler(g, profile, unit) {
    const { y } = g;
    let s = `<line x1="40" y1="${n(y.top)}" x2="40" y2="${FLOOR}" stroke="#141414" stroke-width="1" />`;
    s += `<line x1="34" y1="${n(y.top)}" x2="${CX - 30}" y2="${n(y.top)}" stroke="#141414" stroke-width="0.8" stroke-dasharray="3 3" />`;
    for (let i = 0; i <= profile.height; i += 12) {
      s += `<line x1="36" y1="${n(FLOOR - i * PX)}" x2="44" y2="${n(FLOOR - i * PX)}" stroke="#141414" />`;
    }
    const label = unit === 'cm' ? `${Math.round(profile.height * 2.54)} cm` : `${Math.floor(profile.height / 12)}′${Math.round(profile.height % 12)}″`;
    s += `<text x="48" y="${n(y.top + 4)}" font-size="12" fill="#141414" font-weight="700">${label}</text>`;
    return s;
  }

  function render(svg, profile, outfit, activeSlot, opts = {}) {
    const g = geometry(profile);
    let s = `<defs><linearGradient id="shade" x1="0" x2="1" y1="0" y2="0">
      <stop offset="0" stop-color="#000" stop-opacity="0.2"/><stop offset="0.28" stop-color="#000" stop-opacity="0"/>
      <stop offset="0.72" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.24"/></linearGradient></defs>`;
    s += `<ellipse cx="${CX}" cy="${FLOOR + 3}" rx="70" ry="6" fill="#000" opacity="0.08" />`;
    s += heightRuler(g, profile, opts.unit);
    s += drawBody(g, profile.skin);

    const drawn = {};
    const fits = {};
    for (const slot of ['bottom', 'top', 'dress', 'outer']) {
      const item = outfit[slot];
      if (item) fits[slot] = Fit.evaluate(item.garment, item.size, profile, item.inseam);
    }

    const BASE = '#d8d2c8';
    if (!outfit.bottom && !outfit.dress) {
      const base = { garment: { slot: 'bottom', style: 'base', ease: { waist: 0.5, hips: 0.5 }, rise: 0.55, leg: 'short' }, color: BASE, inseam: 2.5 };
      s += drawBottom(g, base, profile, { spec: { waist: profile.waist + 0.5, hips: profile.hips + 0.5 }, rows: [] }).svg;
    }
    if (!outfit.top && !outfit.dress) {
      const tank = { garment: { slot: 'top', style: 'tank', drape: 0.85, sleeve: 'none', ease: {} }, color: BASE };
      const spec = { chest: profile.chest + 1, waist: profile.waist + 1, hips: profile.hips + 1, length: (g.y.hip - g.y.shoulder) / PX };
      s += drawTopLike(g, tank, profile, { spec, rows: [] }).svg;
    }
    if (outfit.bottom) drawn.bottom = drawBottom(g, outfit.bottom, profile, fits.bottom);
    if (outfit.top) drawn.top = drawTopLike(g, outfit.top, profile, fits.top);
    if (outfit.dress) drawn.dress = drawTopLike(g, outfit.dress, profile, fits.dress);
    // Skirts and tucked looks: bottoms over a short top read better, otherwise top over bottom.
    if (drawn.bottom) s += drawn.bottom.svg;
    if (drawn.top) s += drawn.top.svg;
    if (drawn.dress) s += drawn.dress.svg;
    if (outfit.outer) {
      const under = outfit.top ? outfit.top.color : outfit.dress ? outfit.dress.color : BASE;
      drawn.outer = drawTopLike(g, outfit.outer, profile, fits.outer, under);
      s += drawn.outer.svg;
    }
    if (opts.showFit && activeSlot && drawn[activeSlot]) s += callouts(drawn[activeSlot], fits[activeSlot].rows);
    svg.setAttribute('viewBox', `0 0 ${VIEW_W} ${VIEW_H}`);
    svg.innerHTML = s;
    return fits;
  }

  root.Renderer = { render };
})(window);
