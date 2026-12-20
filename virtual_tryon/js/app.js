/* UI wiring and state. */

(function () {
  const STORE = 'fitroom.v1';
  const FIELDS = [
    { key: 'height', label: 'Height', min: 54, max: 80, step: 0.5 },
    { key: 'chest', label: 'Chest / bust', min: 28, max: 56, step: 0.5 },
    { key: 'waist', label: 'Waist', min: 22, max: 52, step: 0.5 },
    { key: 'hips', label: 'Hips', min: 30, max: 58, step: 0.5 },
    { key: 'inseam', label: 'Inseam', min: 24, max: 38, step: 0.5 },
  ];
  const DEFAULT = {
    profile: { chart: 'womens', height: 65, chest: 36, waist: 29, hips: 39, inseam: 30, skin: SKIN_TONES[2].hex, undertone: 'neutral' },
    unit: 'in', outfit: {}, active: null, showFit: true, looks: [], filter: 'all',
  };

  let state = load();
  const byId = Object.fromEntries(CATALOG.map((g) => [g.id, g]));
  const $ = (sel) => document.querySelector(sel);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE));
      if (saved && saved.profile) return { ...DEFAULT, ...saved, profile: { ...DEFAULT.profile, ...saved.profile } };
    } catch (e) { /* ignore corrupt storage */ }
    return structuredClone(DEFAULT);
  }
  function save() {
    try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (e) { /* storage unavailable: keep working in memory */ }
  }

  const toUnit = (inches) => (state.unit === 'cm' ? inches * 2.54 : inches);
  const fromUnit = (v) => (state.unit === 'cm' ? v / 2.54 : v);
  const fmt = (inches, signed = false) => {
    const v = toUnit(inches);
    const s = state.unit === 'cm' ? `${v.toFixed(0)} cm` : `${v.toFixed(1)}″`;
    return signed && inches > 0 ? `+${s}` : s;
  };

  /* ---------- outfit helpers ---------- */

  function resolved(slot) {
    const it = state.outfit[slot];
    if (!it || !byId[it.id]) return null;
    return { ...it, garment: byId[it.id] };
  }
  function resolvedOutfit() {
    const o = {};
    for (const slot of ['top', 'bottom', 'dress', 'outer']) { const r = resolved(slot); if (r) o[slot] = r; }
    return o;
  }

  function wear(g) {
    const p = state.profile;
    const existing = state.outfit[g.slot];
    if (existing && existing.id === g.id) { state.active = g.slot; return refresh(); }
    if (g.slot === 'dress') { delete state.outfit.top; delete state.outfit.bottom; }
    if (g.slot === 'top' || g.slot === 'bottom') delete state.outfit.dress;
    const item = { id: g.id, size: Fit.recommendSize(g, p), color: g.colors[0] };
    if (g.slot === 'bottom' && g.leg) item.inseam = Fit.recommendInseam(p);
    state.outfit[g.slot] = item;
    state.active = g.slot;
    refresh();
  }

  function takeOff(slot) {
    delete state.outfit[slot];
    if (state.active === slot) state.active = Object.keys(state.outfit)[0] || null;
    refresh();
  }

  /* ---------- profile panel ---------- */

  function renderProfile() {
    const p = state.profile;
    $('#chart-toggle').innerHTML = ['womens', 'mens'].map((c) =>
      `<button type="button" data-chart="${c}" class="${p.chart === c ? 'on' : ''}">${c === 'womens' ? "Women's sizing" : "Men's sizing"}</button>`).join('');
    $('#unit-toggle').innerHTML = ['in', 'cm'].map((u) =>
      `<button type="button" data-unit="${u}" class="${state.unit === u ? 'on' : ''}">${u}</button>`).join('');
    $('#presets').innerHTML = Object.keys(PRESETS[p.chart]).map((name) =>
      `<button type="button" class="chip" data-preset="${esc(name)}">${esc(name)}</button>`).join('');
    $('#measurements').innerHTML = FIELDS.map((f) => {
      const v = toUnit(p[f.key]);
      const min = toUnit(f.min), max = toUnit(f.max), step = state.unit === 'cm' ? 1 : f.step;
      return `<label class="measure"><span>${f.label}</span>
        <input type="range" data-key="${f.key}" min="${min}" max="${max}" step="${step}" value="${v}" aria-label="${f.label}" />
        <input type="number" data-key="${f.key}" min="${min.toFixed(0)}" max="${max.toFixed(0)}" step="${step}" value="${state.unit === 'cm' ? v.toFixed(0) : v}" aria-label="${f.label} (${state.unit})" />
      </label>`;
    }).join('');
    $('#skin-swatches').innerHTML = SKIN_TONES.map((t) =>
      `<button type="button" class="swatch ${p.skin === t.hex ? 'on' : ''}" style="--c:${t.hex}" data-skin="${t.hex}" data-undertone="${t.undertone}" aria-label="Skin tone ${t.hex}"></button>`).join('')
      + `<label class="swatch custom" title="Custom skin tone"><input type="color" id="skin-custom" value="${p.skin}" aria-label="Custom skin tone" /></label>`;
    $('#undertone').innerHTML = ['cool', 'neutral', 'warm'].map((u) =>
      `<button type="button" data-undertone-set="${u}" class="${p.undertone === u ? 'on' : ''}">${u[0].toUpperCase() + u.slice(1)}</button>`).join('');
  }

  function setMeasure(key, inches) {
    const f = FIELDS.find((x) => x.key === key);
    state.profile[key] = Math.min(f.max, Math.max(f.min, Math.round(inches * 10) / 10));
    refitAll();
    refresh({ keepProfile: true });
  }

  // Re-fit everything already being worn to the current body, unless the user picked a size by hand.
  function refitAll(force = false) {
    for (const it of Object.values(state.outfit)) {
      if (force || it.autoSize !== false) it.size = Fit.recommendSize(byId[it.id], state.profile);
      if (force && it.inseam != null) it.inseam = Fit.recommendInseam(state.profile);
    }
  }

  /* ---------- catalog ---------- */

  function renderCatalog() {
    const p = state.profile;
    const filters = [['all', 'All'], ['top', 'Tops'], ['bottom', 'Bottoms'], ['dress', 'Dresses'], ['outer', 'Outerwear']];
    $('#filters').innerHTML = filters.map(([k, l]) => `<button type="button" data-filter="${k}" class="${state.filter === k ? 'on' : ''}">${l}</button>`).join('');
    $('#catalog').innerHTML = CATALOG.filter((g) => state.filter === 'all' || g.slot === state.filter).map((g) => {
      const size = Fit.recommendSize(g, p);
      const ev = Fit.evaluate(g, size, p, g.leg ? Fit.recommendInseam(p) : null);
      const wearing = state.outfit[g.slot] && state.outfit[g.slot].id === g.id;
      const best = g.colors.map((c) => ({ c, s: ColorAdvisor.scoreColor(c, p.skin, p.undertone).score })).sort((a, b) => b.s - a.s)[0];
      return `<article class="card ${wearing ? 'wearing' : ''}" data-wear="${g.id}" tabindex="0" role="button" aria-pressed="${wearing}">
        <div class="card-top"><h3>${esc(g.name)}</h3><span class="price">$${g.price}</span></div>
        <div class="dots">${g.colors.map((c) => `<span style="background:${c}" class="${best && c === best.c ? 'best' : ''}"></span>`).join('')}</div>
        <div class="card-meta"><span class="badge ${ev.overall}">Your size: ${size}${g.leg ? ` · ${Fit.recommendInseam(p)}″ L` : ''}</span>
        <span class="wear-label">${wearing ? 'Wearing' : 'Try on'}</span></div>
      </article>`;
    }).join('');
  }

  /* ---------- active item editor, fit and color ---------- */

  function renderEditor() {
    const slots = Object.keys(state.outfit);
    $('#outfit-list').innerHTML = slots.length
      ? slots.map((slot) => {
        const it = resolved(slot);
        return `<li class="${state.active === slot ? 'on' : ''}"><button type="button" class="pick" data-active="${slot}"><span class="dot" style="background:${it.color}"></span>${esc(it.garment.name)} <small>${it.size}</small></button><button type="button" class="x" data-remove="${slot}" aria-label="Remove ${esc(it.garment.name)}">×</button></li>`;
      }).join('')
      : '<li class="empty">Pick something from the rack to try it on.</li>';

    const it = state.active && resolved(state.active);
    const editor = $('#editor');
    if (!it) { editor.hidden = true; $('#fit-report').innerHTML = ''; renderColor(null); return; }
    editor.hidden = false;
    const p = state.profile;
    const g = it.garment;
    const rec = Fit.recommendSize(g, p);
    $('#editor-title').textContent = g.name;
    $('#sizes').innerHTML = SIZES.map((s) => `<button type="button" data-size="${s}" class="${it.size === s ? 'on' : ''}">${s}${s === rec ? '<i title="Recommended">★</i>' : ''}</button>`).join('');
    const inseamRow = $('#inseam-row');
    if (g.leg) {
      inseamRow.hidden = false;
      const recI = Fit.recommendInseam(p);
      $('#inseams').innerHTML = INSEAMS[p.chart].map((v) => `<button type="button" data-inseam="${v}" class="${it.inseam === v ? 'on' : ''}">${state.unit === 'cm' ? Math.round(v * 2.54) : v}${v === recI ? '<i>★</i>' : ''}</button>`).join('');
    } else inseamRow.hidden = true;
    $('#colors').innerHTML = g.colors.map((c) => `<button type="button" class="swatch ${it.color === c ? 'on' : ''}" style="--c:${c}" data-color="${c}" aria-label="Color ${c}"></button>`).join('')
      + `<label class="swatch custom" title="Any color"><input type="color" id="color-custom" value="${it.color}" aria-label="Custom garment color" /></label>`;

    renderFit(it, rec);
    renderColor(it);
  }

  function renderFit(it, rec) {
    const p = state.profile;
    const ev = Fit.evaluate(it.garment, it.size, p, it.inseam);
    const headline = {
      good: `Size ${it.size} fits you well.`,
      warn: `Size ${it.size} will work, with a few trade-offs.`,
      bad: `Size ${it.size} isn't a good fit for you.`,
    }[ev.overall];
    let suggestion = '';
    if (rec !== it.size) suggestion = `<button type="button" class="link" data-size="${rec}">Switch to ${rec}, your best size →</button>`;
    const rows = ev.rows.map((r) => {
      const isLen = r.key === 'length' || r.key === 'sleeveLen' || r.key === 'inseam';
      const detail = isLen
        ? `${fmt(r.garment)} vs ${r.key === 'inseam' ? 'your' : 'ideal'} ${fmt(r.body)}`
        : `${fmt(r.garment)} garment on ${fmt(r.body)} body`;
      const diff = isLen ? fmt(r.ease, true) : `${fmt(r.ease, true)} ease`;
      return `<tr><th>${r.label}</th><td>${detail}</td><td class="num">${diff}</td><td><span class="pill ${r.level}">${r.verdict}</span></td></tr>`;
    }).join('');
    $('#fit-report').innerHTML = `<p class="headline ${ev.overall}">${headline}</p>${suggestion}<table>${rows}</table>
      <p class="fine">Ease is the room between the garment and your body. Each style has its own target ease: a slim tee is cut closer than a relaxed sweater.</p>`;
  }

  function renderColor(it) {
    const p = state.profile;
    const season = ColorAdvisor.seasonOf(p.skin, p.undertone);
    const pal = ColorAdvisor.palette(p.skin, p.undertone);
    const best = pal.slice(0, 12), worst = pal.slice(-5).reverse();
    let current = '';
    if (it) {
      const sc = ColorAdvisor.scoreColor(it.color, p.skin, p.undertone);
      const lvl = sc.score >= 60 ? 'good' : sc.score >= 45 ? 'warn' : 'bad';
      current = `<div class="color-score"><span class="big-swatch" style="background:${it.color}"></span>
        <div><div class="meter"><span class="${lvl}" style="width:${sc.score}%"></span></div>
        <strong>${sc.score}/100 · ${sc.verdict}</strong>
        <ul>${sc.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul></div></div>`;
    }
    const chips = (list) => list.map((c) => `<button type="button" class="swatch labeled" style="--c:${c.hex}" data-color="${c.hex}" ${it ? '' : 'disabled'} title="${esc(c.name)} · ${c.score}/100"><span>${esc(c.name)}</span></button>`).join('');
    $('#color-report').innerHTML = `${current}
      <p class="season">Your palette: <strong>${season}</strong> <small>(${ColorAdvisor.depthOf(p.skin)} skin, ${p.undertone} undertone)</small></p>
      <h4>Colors that flatter you${it ? ' <small>tap to apply</small>' : ''}</h4><div class="palette">${chips(best)}</div>
      <h4>Use with care</h4><div class="palette muted">${chips(worst)}</div>`;
  }

  /* ---------- looks ---------- */

  function renderLooks() {
    $('#looks').innerHTML = state.looks.length
      ? state.looks.map((l, i) => `<li><button type="button" class="pick" data-look="${i}">${Object.values(l.outfit).map((o) => `<span class="dot" style="background:${o.color}"></span>`).join('')}${esc(l.name)}</button><button type="button" class="x" data-del-look="${i}" aria-label="Delete look ${esc(l.name)}">×</button></li>`).join('')
      : '<li class="empty">No saved looks yet.</li>';
  }

  /* ---------- stage ---------- */

  function renderStage() {
    Renderer.render($('#stage'), state.profile, resolvedOutfit(), state.active, { showFit: state.showFit, unit: state.unit });
    $('#fit-toggle').setAttribute('aria-pressed', state.showFit);
    const total = Object.values(resolvedOutfit()).reduce((s, it) => s + it.garment.price, 0);
    $('#total').textContent = total ? `Outfit total: $${total}` : '';
  }

  function refresh(opts = {}) {
    if (!opts.keepProfile) renderProfile();
    else syncMeasureInputs();
    renderCatalog();
    renderEditor();
    renderLooks();
    renderStage();
    save();
  }

  function syncMeasureInputs() {
    for (const el of document.querySelectorAll('#measurements input')) {
      const v = toUnit(state.profile[el.dataset.key]);
      if (document.activeElement !== el) el.value = el.type === 'number' && state.unit === 'cm' ? v.toFixed(0) : v;
    }
  }

  /* ---------- events ---------- */

  document.addEventListener('click', (e) => {
    const t = e.target.closest('button, [data-wear]');
    if (!t) return;
    const d = t.dataset;
    if (d.chart) {
      state.profile.chart = d.chart;
      refitAll(true);
      refresh();
    } else if (d.unit) { state.unit = d.unit; refresh(); }
    else if (d.preset) { Object.assign(state.profile, PRESETS[state.profile.chart][d.preset]); refitAll(); refresh(); }
    else if (d.skin) { state.profile.skin = d.skin; state.profile.undertone = d.undertone; refresh(); }
    else if (d.undertoneSet) { state.profile.undertone = d.undertoneSet; refresh(); }
    else if (d.filter) { state.filter = d.filter; renderCatalog(); save(); }
    else if (d.wear) wear(byId[d.wear]);
    else if (d.active) { state.active = d.active; refresh(); }
    else if (d.remove) takeOff(d.remove);
    else if (d.size && state.active) { const it = state.outfit[state.active]; it.size = d.size; it.autoSize = d.size === Fit.recommendSize(byId[it.id], state.profile); refresh(); }
    else if (d.inseam && state.active) { state.outfit[state.active].inseam = Number(d.inseam); refresh(); }
    else if (d.color && state.active) { state.outfit[state.active].color = d.color; refresh(); }
    else if (d.look) { const l = state.looks[Number(d.look)]; state.outfit = structuredClone(l.outfit); state.active = Object.keys(l.outfit)[0] || null; refresh(); }
    else if (d.delLook) { state.looks.splice(Number(d.delLook), 1); refresh(); }
    else if (t.id === 'fit-toggle') { state.showFit = !state.showFit; renderStage(); save(); }
    else if (t.id === 'clear-outfit') { state.outfit = {}; state.active = null; refresh(); }
  });

  document.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset && e.target.dataset.wear) { e.preventDefault(); wear(byId[e.target.dataset.wear]); }
  });

  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.key) {
      const v = parseFloat(t.value);
      if (!Number.isNaN(v)) setMeasure(t.dataset.key, fromUnit(v));
    } else if (t.id === 'skin-custom') { state.profile.skin = t.value; refresh({ keepProfile: true }); }
    else if (t.id === 'color-custom' && state.active) { state.outfit[state.active].color = t.value; renderStage(); renderColor(resolved(state.active)); save(); }
  });

  document.addEventListener('change', (e) => {
    if (e.target.id === 'color-custom' || e.target.id === 'skin-custom') refresh();
  });

  $('#save-look').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!Object.keys(state.outfit).length) return;
    const input = $('#look-name');
    const name = input.value.trim() || `Look ${state.looks.length + 1}`;
    state.looks.push({ name, outfit: structuredClone(state.outfit) });
    input.value = '';
    refresh();
  });

  refresh();
})();
