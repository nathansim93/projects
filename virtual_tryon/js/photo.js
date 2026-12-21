/* Photo try-on page: upload a photo, collect garments from links, ask the server for a try-on image. */

{
  const STORE = 'fitroom.closet.v1';
  const MAX_PICK = 3;
  const KINDS = ['auto', 'top', 'bottom', 'dress', 'outerwear', 'shoes', 'accessory'];
  const $ = (id) => document.getElementById(id);

  const state = { person: null, closet: [], results: [], shown: null, view: 'after', busy: false, ready: false };

  try { state.closet = (JSON.parse(localStorage.getItem(STORE)) || []).filter((g) => g && Array.isArray(g.images)); } catch (e) { /* start empty */ }
  const BODY_STORE = 'fitroom.body.v1';
  let body = { sex: 'mens', unit: 'us', heightCm: null, weightKg: null, chest: null, waist: null, hips: null };
  try { body = { ...body, ...(JSON.parse(localStorage.getItem(BODY_STORE)) || {}) }; } catch (e) { /* start empty */ }

  // Measurements in inches: tape values where given, otherwise estimated from height and weight.
  function bodyNow() {
    if (!body.heightCm || !body.weightKg) return null;
    const est = Sizing.estimateBody(body.sex, body.heightCm, body.weightKg);
    const taped = ['chest', 'waist', 'hips'].filter((k) => body[k] > 0);
    return { sex: body.sex, heightCm: body.heightCm, weightKg: body.weightKg, inseam: est.inseam,
      chest: body.chest || est.chest, waist: body.waist || est.waist, hips: body.hips || est.hips, estimated: taped.length < 3 };
  }

  const saveCloset = () => {
    // Uploaded garments hold large image data; only linked ones are remembered.
    try { localStorage.setItem(STORE, JSON.stringify(state.closet.filter((g) => !g.upload).map((g) => ({ ...g, busy: false, brandError: '', guideError: '' })))); } catch (e) { /* storage unavailable */ }
  };

  /* ---------- images ---------- */

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('That image could not be opened.'));
      img.src = src;
    });
  }

  // Downscale and re-encode so uploads stay small and every source format becomes JPEG.
  async function toJpeg(src, max = 1536) {
    const img = await loadImage(src);
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.9);
  }

  async function fileToJpeg(file, max) {
    if (!file || !/^image\//.test(file.type)) throw new Error('Choose a PNG, JPEG or WebP image.');
    const url = URL.createObjectURL(file);
    try { return await toJpeg(url, max); } finally { URL.revokeObjectURL(url); }
  }

  const garmentSrc = (g) => (g.upload ? g.images[0] : `/api/image?url=${encodeURIComponent(g.images[g.idx || 0])}`);

  /* ---------- rendering ---------- */

  function showError(el, msg) { el.textContent = msg || ''; el.hidden = !msg; }

  function renderCloset() {
    const list = $('closet');
    list.textContent = '';
    if (!state.closet.length) {
      const li = document.createElement('li');
      li.className = 'empty';
      li.textContent = 'Nothing added yet. Paste a link or upload a photo above.';
      list.append(li);
    }
    state.closet.forEach((g, i) => {
      const li = document.createElement('li');
      li.className = 'tile' + (g.picked ? ' on' : '');
      const pick = document.createElement('button');
      pick.type = 'button'; pick.className = 'tile-pick'; pick.setAttribute('aria-pressed', Boolean(g.picked));
      const img = document.createElement('img');
      img.src = garmentSrc(g); img.alt = ''; img.loading = 'lazy';
      const name = document.createElement('span'); name.className = 'tile-name'; name.textContent = g.description || g.title;
      const src = document.createElement('span'); src.className = 'tile-src'; src.textContent = g.picked ? 'Selected' : g.source;
      if ((g.kind || 'auto') === 'auto') li.classList.add('needs-kind');
      pick.append(img, name, src);
      pick.addEventListener('click', () => {
        if (!g.picked && state.closet.filter((x) => x.picked).length >= MAX_PICK) return showError($('link-error'), `You can try on up to ${MAX_PICK} garments at once.`);
        showError($('link-error'), '');
        g.picked = !g.picked; renderCloset(); saveCloset();
      });
      li.append(pick);
      const kind = document.createElement('select');
      kind.className = 'tile-kind'; kind.setAttribute('aria-label', `Type of item: ${g.title}`);
      for (const k of KINDS) { const o = document.createElement('option'); o.value = k; o.textContent = k === 'auto' ? 'Choose type' : k[0].toUpperCase() + k.slice(1); kind.append(o); }
      kind.value = g.kind || 'auto';
      kind.addEventListener('change', () => { g.kind = kind.value; g.description = ''; saveCloset(); renderCloset(); });
      li.append(kind);
      const tools = document.createElement('div'); tools.className = 'tile-tools';
      if (g.images.length > 1) {
        const next = document.createElement('button');
        next.type = 'button'; next.textContent = `Photo ${(g.idx || 0) + 1}/${g.images.length}`; next.title = 'Show another product photo';
        next.addEventListener('click', () => { g.idx = ((g.idx || 0) + 1) % g.images.length; g.description = ''; renderCloset(); saveCloset(); });
        tools.append(next);
      }
      const rm = document.createElement('button');
      rm.type = 'button'; rm.textContent = 'Remove'; rm.setAttribute('aria-label', `Remove ${g.title}`);
      rm.addEventListener('click', () => { state.closet.splice(i, 1); renderCloset(); saveCloset(); });
      tools.append(rm);
      li.append(tools);
      list.append(li);
    });
    updateGo();
    renderSizes();
  }

  /* ---------- size advice ---------- */

  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const SIZABLE = ['top', 'bottom', 'dress', 'outerwear'];

  // One block of size advice: the size, where it came from, and the numbers behind it.
  function adviceBlock(r, from) {
    const box = el('div', 'advice');
    const line = el('p', 'size-line');
    line.append(el('span', 'size-badge guide', r.readable ? r.size : '?'), el('span', null, r.readable ? ` ${from} (${r.confidence} confidence)` : ' No readable size guide was found.'));
    box.append(line, el('p', 'size-summary', r.summary));
    if (r.readable && r.alternative) box.append(el('p', 'hint', `Also consider: ${r.alternative}`));
    if (r.readable && r.rows && r.rows.length) {
      const table = el('table', 'size-table');
      for (const x of r.rows) { const tr = el('tr'); tr.append(el('th', null, x.measure), el('td', null, `You: ${x.yours}`), el('td', null, `Size ${r.size}: ${x.chart}`), el('td', null, x.verdict)); table.append(tr); }
      box.append(table);
    }
    return box;
  }

  // The brand's chart as it was looked up, so the shopper can check it against the shop's page.
  function chartDetails(guide) {
    const d = el('details', 'chart');
    d.append(el('summary', null, `See the ${guide.brand} chart used (${guide.unit}, ${guide.basis} measurements)`));
    const cols = ['chest', 'waist', 'hips', 'inseam', 'height', 'weight'].filter((k) => guide.sizes.some((r) => r[k]));
    const table = el('table', 'size-table');
    const head = el('tr'); head.append(el('th', null, 'Size'), ...cols.map((k) => el('th', null, k[0].toUpperCase() + k.slice(1)))); table.append(head);
    for (const r of guide.sizes) { const tr = el('tr'); tr.append(el('th', null, r.size), ...cols.map((k) => el('td', null, r[k] || ''))); table.append(tr); }
    d.append(table);
    if (guide.fit_note) d.append(el('p', 'hint', guide.fit_note));
    if (guide.source) d.append(el('p', 'hint', `Source given: ${guide.source}`));
    for (const w of guide.web || []) { if (!/^https:\/\//.test(w.url)) continue; const a = el('a', 'link', w.title || w.url); a.href = w.url; a.target = '_blank'; a.rel = 'noopener'; d.append(a, el('br')); }
    d.append(el('p', 'hint', 'This chart was looked up by an AI model and can be wrong or out of date. Check it against the size chart on the product page before you order.'));
    return d;
  }

  function renderSizes() {
    const list = $('sizes');
    list.textContent = '';
    const picked = state.closet.filter((g) => g.picked);
    const me = bodyNow();
    if (!picked.length) { list.append(el('li', 'empty', 'Pick an item to see which size to get.')); return; }
    for (const g of picked) {
      const li = el('li', 'size-card');
      li.append(el('strong', 'size-name', g.description || g.title));
      const kind = g.kind || 'auto';
      if (kind === 'auto') li.append(el('p', 'hint', 'Choose the item type on the garment to check its size.'));
      else if (!SIZABLE.includes(kind)) li.append(el('p', 'hint', 'Size advice covers tops, bottoms, dresses and outerwear.'));
      else if (!me) li.append(el('p', 'hint', 'Enter your height and weight in step 1.'));
      else {
        // 1. The brand's own guide, looked up by name.
        const form = el('form', 'brand-form');
        const input = el('input'); input.type = 'text'; input.value = g.brand || ''; input.placeholder = 'Brand, for example Uniqlo'; input.setAttribute('list', 'brand-list'); input.setAttribute('aria-label', 'Brand'); input.maxLength = 60;
        const btn = el('button', null, g.busy === 'brand' ? 'Looking up the size guide…' : g.brandGuide ? 'Look up again' : 'Find my size');
        btn.type = 'submit'; btn.disabled = Boolean(g.busy);
        input.addEventListener('change', () => { g.brand = input.value.trim(); saveCloset(); });
        form.addEventListener('submit', (e) => { e.preventDefault(); g.brand = input.value.trim(); if (g.brand) findBrandSize(g); });
        form.append(input, btn);
        li.append(form);
        if (g.busy === 'brand') li.append(el('p', 'hint', 'The first lookup for a brand takes about a minute. After that it is saved.'));
        if (g.brandGuide) {
          li.append(adviceBlock(g.brandGuide, `from the ${g.brandGuide.guide.brand} size guide`));
          if (g.brandGuide.readable && g.brandGuide.guide.sizes.length) li.append(chartDetails(g.brandGuide.guide));
        }
        if (g.brandError) li.append(el('p', 'form-error', g.brandError));

        // 2. A screenshot of the chart on the product page: the exact answer for this item.
        if (g.guide) li.append(adviceBlock(g.guide, "from the size chart you uploaded"));
        const label = el('label', 'link size-upload', g.busy === 'shot' ? 'Reading the size chart…' : g.guide ? 'Upload a different size chart' : "Or upload a screenshot of the product's size chart");
        const file = el('input'); file.type = 'file'; file.accept = 'image/png,image/jpeg,image/webp'; file.hidden = true; file.disabled = Boolean(g.busy);
        file.addEventListener('change', () => file.files[0] && checkGuide(g, file.files[0]));
        label.append(file);
        li.append(label);
        if (g.guideError) li.append(el('p', 'form-error', g.guideError));

        // 3. A typical chart, as a rough fallback when no brand guide is available.
        const t = Sizing.typicalSize(kind, me, me.sex);
        const row = el('p', 'size-line typical');
        row.append(el('span', 'size-badge', t.size), el('span', null, ` on a typical US ${me.sex === 'womens' ? "women's" : "men's"} chart (rough guide; brands differ)`));
        li.append(row);
        if (t.outside) li.append(el('p', 'hint', t.outside === 'above' ? 'Your measurements are above the typical chart; look for extended sizes.' : 'Your measurements are below the typical chart; look for petite or smaller sizes.'));
      }
      list.append(li);
    }
  }

  async function findBrandSize(g) {
    g.busy = 'brand'; g.brandError = ''; renderSizes();
    try {
      const res = await fetch('/api/sizeguide', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ brand: g.brand, body: bodyNow(), kind: g.kind, description: g.description || g.title }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'The size guide lookup failed.');
      g.brandGuide = data;
      saveCloset();
    } catch (e) { g.brandError = e instanceof TypeError ? 'The FitRoom server is not reachable.' : e.message; }
    g.busy = false; renderSizes();
  }

  async function checkGuide(g, file) {
    g.busy = 'shot'; g.guideError = ''; renderSizes();
    try {
      const chart = await fileToJpeg(file, 1800);
      const res = await fetch('/api/size', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chart, body: bodyNow(), kind: g.kind, description: g.description || g.title }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'The size check failed.');
      g.guide = data;
      saveCloset();
    } catch (e) { g.guideError = e instanceof TypeError ? 'The FitRoom server is not reachable.' : e.message; }
    g.busy = false; renderSizes();
  }

  function syncBodyForm() {
    const us = body.unit === 'us';
    $('b-sex').value = body.sex; $('b-unit').value = body.unit;
    $('b-ft-wrap').hidden = !us; $('b-cm-wrap').hidden = us;
    $('b-weight').placeholder = us ? 'lb' : 'kg';
    $('b-tape-unit').textContent = us ? 'inches' : 'centimeters';
    const totalIn = body.heightCm ? body.heightCm / 2.54 : null;
    $('b-ft').value = totalIn ? Math.floor(totalIn / 12) : '';
    $('b-in').value = totalIn ? Math.round((totalIn % 12) * 2) / 2 : '';
    $('b-cm').value = body.heightCm ? Math.round(body.heightCm) : '';
    $('b-weight').value = body.weightKg ? Math.round(us ? body.weightKg * 2.2046 : body.weightKg) : '';
    for (const k of ['chest', 'waist', 'hips']) $(`b-${k}`).value = body[k] ? Math.round((us ? body[k] : body[k] * 2.54) * 2) / 2 : '';
    describeBody();
  }

  function describeBody() {
    const me = bodyNow();
    const us = body.unit === 'us';
    const f = (v) => (us ? `${v}″` : `${Math.round(v * 2.54)} cm`);
    $('body-summary').textContent = me
      ? `${me.estimated ? 'Estimated from your height and weight' : 'Using your tape measurements'}: chest ${f(me.chest)}, waist ${f(me.waist)}, hips ${f(me.hips)}.${me.estimated ? ' Add tape measurements for a more accurate size.' : ''}`
      : 'Enter your height and weight to get a size for each item.';
  }

  function readBodyForm() {
    const us = $('b-unit').value === 'us';
    const num = (id) => { const v = parseFloat($(id).value); return v > 0 ? v : null; };
    body.sex = $('b-sex').value;
    if (us) { const ft = num('b-ft'), inch = parseFloat($('b-in').value) || 0; body.heightCm = ft ? (ft * 12 + inch) * 2.54 : null; }
    else body.heightCm = num('b-cm');
    const w = num('b-weight');
    body.weightKg = w ? (us ? w / 2.2046 : w) : null;
    for (const k of ['chest', 'waist', 'hips']) { const v = num(`b-${k}`); body[k] = v ? (us ? v : v / 2.54) : null; }
    try { localStorage.setItem(BODY_STORE, JSON.stringify(body)); } catch (e) { /* storage unavailable */ }
    describeBody();
    renderSizes();
  }

  function updateGo() {
    const picked = state.closet.filter((g) => g.picked).length;
    $('go').disabled = state.busy || !state.ready || !state.person || !picked;
    $('go').textContent = state.busy ? 'Working…' : picked > 1 ? `Try on ${picked} items` : 'Try it on';
    $('go-hint').textContent = !state.person ? 'Add your photo first.' : !picked ? `Pick up to ${MAX_PICK} garments from your clothes.` : 'Each try-on takes about 10 to 30 seconds.';
  }

  function renderMirror() {
    const img = $('mirror-img');
    const r = state.shown;
    const src = r && state.view === 'after' ? r.image : state.person;
    img.hidden = !src;
    if (src) { img.src = src; img.alt = r && state.view === 'after' ? `You wearing ${r.names}` : 'Your original photo'; }
    $('mirror-empty').hidden = Boolean(src);
    $('view-toggle').hidden = !r;
    for (const b of $('view-toggle').children) b.classList.toggle('on', b.dataset.view === state.view);
    $('result-caption').textContent = r ? (state.view === 'after' ? `Wearing: ${r.names}` : 'Your original photo') : '';
    const dl = $('download');
    dl.hidden = !(r && state.view === 'after');
    if (r) dl.href = r.image;
    $('history-h').hidden = state.results.length < 2;
    const hist = $('history');
    hist.textContent = '';
    if (state.results.length > 1) {
      state.results.forEach((res) => {
        const li = document.createElement('li');
        const b = document.createElement('button');
        b.type = 'button'; b.className = res === r ? 'on' : ''; b.title = res.names;
        const im = document.createElement('img'); im.src = res.image; im.alt = `Result: ${res.names}`;
        b.append(im);
        b.addEventListener('click', () => { state.shown = res; state.view = 'after'; renderMirror(); });
        li.append(b); hist.append(li);
      });
    }
  }

  /* ---------- actions ---------- */

  const PHOTO_STORE = 'fitroom.photo.v1';

  async function showPerson(dataUrl) {
    state.person = dataUrl;
    const dims = await loadImage(dataUrl);
    state.personSize = [dims.naturalWidth, dims.naturalHeight];
    $('person-thumb').src = dataUrl; $('person-thumb').hidden = false;
    $('person-prompt').innerHTML = '<strong>Change photo</strong>';
    $('person-remove').hidden = false;
    state.shown = null; state.results = [];
    renderMirror(); updateGo();
  }

  async function setPerson(file) {
    try {
      await showPerson(await fileToJpeg(file, 1536));
      showError($('go-error'), '');
      // Kept in this browser only, so the photo is still here next visit.
      try { localStorage.setItem(PHOTO_STORE, state.person); } catch (e) { /* too large or storage unavailable */ }
    } catch (e) { showError($('go-error'), e.message); }
  }

  function removePerson() {
    state.person = null; state.personSize = null; state.shown = null; state.results = [];
    try { localStorage.removeItem(PHOTO_STORE); } catch (e) { /* ignore */ }
    $('person-thumb').hidden = true; $('person-thumb').removeAttribute('src');
    $('person-prompt').innerHTML = '<strong>Choose a photo</strong> or drop one here';
    $('person-remove').hidden = true; $('person-file').value = '';
    renderMirror(); updateGo();
  }

  async function addLink(link) {
    const btn = $('link-add');
    btn.disabled = true; btn.textContent = 'Adding…';
    showError($('link-error'), '');
    try {
      const res = await fetch('/api/garment', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: link }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'That link could not be read.');
      const picked = state.closet.filter((g) => g.picked).length < MAX_PICK;
      state.closet.unshift({ title: data.title, source: data.source, link: data.link, images: data.images, idx: 0, picked, kind: data.kind || 'auto', description: data.description || '', brand: data.brand || '' });
      $('link-input').value = '';
      renderCloset(); saveCloset();
    } catch (e) {
      showError($('link-error'), e instanceof TypeError ? 'The FitRoom server is not reachable.' : e.message);
    } finally { btn.disabled = false; btn.textContent = 'Add'; }
  }

  async function addUpload(file) {
    try {
      const data = await fileToJpeg(file, 1280);
      const picked = state.closet.filter((g) => g.picked).length < MAX_PICK;
      state.closet.unshift({ title: file.name.replace(/\.[^.]+$/, '') || 'Uploaded garment', source: 'Uploaded', images: [data], upload: true, picked });
      showError($('link-error'), '');
      renderCloset();
      // Ask the server which item the photo shows, so the try-on copies the right thing.
      const item = state.closet[0];
      fetch('/api/describe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image: data }) })
        .then((r) => (r.ok ? r.json() : null))
        .then((about) => { if (about && about.kind !== 'auto' && (item.kind || 'auto') === 'auto') { item.kind = about.kind; item.description = about.description; renderCloset(); } })
        .catch(() => {});
    } catch (e) { showError($('link-error'), e.message); }
  }

  async function tryOn() {
    const picked = state.closet.filter((g) => g.picked);
    if (!state.person || !picked.length || state.busy) return;
    state.busy = true; updateGo();
    showError($('go-error'), '');
    const started = Date.now();
    $('working').hidden = false;
    const tick = setInterval(() => { $('working-text').textContent = `Fitting the garment… ${Math.round((Date.now() - started) / 1000)}s`; }, 1000);
    try {
      const garments = await Promise.all(picked.map((g) => toJpeg(garmentSrc(g), 1280).catch(() => { throw new Error(`The photo for "${g.title}" could not be loaded. Try another photo of it.`); })));
      const res = await fetch('/api/tryon', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ person: state.person, garments, kinds: picked.map((g) => g.kind || 'auto'), details: picked.map((g) => g.description || ''), size: state.personSize, note: $('note').value }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'The try-on failed. Try again.');
      // Keep what the server worked out about each garment, so the next try-on and the size card can use it.
      picked.forEach((g, i) => {
        if (!g.description && data.details && data.details[i]) g.description = data.details[i];
        if ((g.kind || 'auto') === 'auto' && data.kinds && data.kinds[i]) g.kind = data.kinds[i];
      });
      saveCloset(); renderCloset();
      const result = { image: data.image, names: picked.map((g) => g.description || g.title).join(' + '), unsure: data.applied === false };
      if (result.unsure) showError($('go-error'), 'The image model may not have changed the clothing this time. Press "Try it on" again, or pick another photo of the item.');
      state.results.unshift(result); state.results.length = Math.min(state.results.length, 8);
      state.shown = result; state.view = 'after';
      renderMirror();
    } catch (e) {
      showError($('go-error'), e instanceof TypeError ? 'The FitRoom server is not reachable.' : e.message);
    } finally {
      clearInterval(tick);
      $('working').hidden = true; $('working-text').textContent = 'Fitting the garment…';
      state.busy = false; updateGo();
    }
  }

  /* ---------- wiring ---------- */

  $('person-file').addEventListener('change', (e) => e.target.files[0] && setPerson(e.target.files[0]));
  const drop = $('person-drop');
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); if (e.dataTransfer.files[0]) setPerson(e.dataTransfer.files[0]); });
  $('link-form').addEventListener('submit', (e) => { e.preventDefault(); const v = $('link-input').value.trim(); if (v) addLink(v); });
  const addFiles = async (files) => { for (const f of [...files].slice(0, 6)) await addUpload(f); };
  $('garment-file').addEventListener('change', (e) => { addFiles(e.target.files); e.target.value = ''; });
  const gdrop = $('garment-drop');
  gdrop.addEventListener('dragover', (e) => { e.preventDefault(); gdrop.classList.add('over'); });
  gdrop.addEventListener('dragleave', () => gdrop.classList.remove('over'));
  gdrop.addEventListener('drop', (e) => { e.preventDefault(); gdrop.classList.remove('over'); addFiles(e.dataTransfer.files); });
  const setMode = (mode) => {
    $('add-link').hidden = mode !== 'link'; $('add-photo').hidden = mode !== 'photo';
    for (const b of $('add-mode').children) b.classList.toggle('on', b.dataset.mode === mode);
    showError($('link-error'), '');
  };
  $('add-mode').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setMode(b.dataset.mode); });
  // A copied image or product link can be pasted anywhere on the page.
  document.addEventListener('paste', (e) => {
    const images = [...(e.clipboardData ? e.clipboardData.files : [])].filter((f) => /^image\//.test(f.type));
    if (images.length) { e.preventDefault(); setMode('photo'); addFiles(images); return; }
    if (e.target.closest && e.target.closest('input, textarea')) return;
    const text = e.clipboardData ? e.clipboardData.getData('text').trim() : '';
    if (/^https:\/\/\S+$/.test(text)) { setMode('link'); addLink(text); }
  });
  $('go').addEventListener('click', tryOn);
  $('person-remove').addEventListener('click', removePerson);
  for (const name of Brands.BRAND_NAMES) { const o = document.createElement('option'); o.value = name; $('brand-list').append(o); }
  try { const saved = localStorage.getItem(PHOTO_STORE); if (saved && saved.startsWith('data:image/')) showPerson(saved).catch(() => {}); } catch (e) { /* ignore */ }
  for (const id of ['b-sex', 'b-ft', 'b-in', 'b-cm', 'b-weight', 'b-chest', 'b-waist', 'b-hips']) $(id).addEventListener('input', readBodyForm);
  // Switching units keeps the same body and just shows it in the other units.
  $('b-unit').addEventListener('change', () => { body.unit = $('b-unit').value; try { localStorage.setItem(BODY_STORE, JSON.stringify(body)); } catch (e) { /* ignore */ } syncBodyForm(); renderSizes(); });
  syncBodyForm();
  $('view-toggle').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { state.view = b.dataset.view; renderMirror(); } });

  function checkServer() {
    return fetch('/api/health').then((r) => (r.ok ? r.json() : Promise.reject())).then((h) => {
      $('lock').hidden = !h.locked;
      state.ready = h.tryOn && !h.locked;
      const msg = h.locked ? '' : h.mock ? 'Demo mode: the server returns your photo unchanged. Set GEMINI_API_KEY to generate real try-ons.'
        : !h.tryOn ? 'Photo try-on is switched off because the server has no API key. Start it with GEMINI_API_KEY set.' : '';
      $('notice').textContent = msg; $('notice').hidden = !msg;
      updateGo();
      if (!h.locked) renderCloset(); // garment photos load only once unlocked
    }).catch(() => {
      $('notice').textContent = 'Photo try-on needs the FitRoom server, which is not running here. Download the project and run "node server.js", then open http://localhost:3000.';
      $('notice').hidden = false;
    });
  }

  $('lock').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('lock-error').textContent = '';
    try {
      const res = await fetch('/api/unlock', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ passcode: $('passcode').value }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not unlock.');
      $('passcode').value = '';
      await checkServer();
    } catch (err) { $('lock-error').textContent = err.message; }
  });

  checkServer();
  renderCloset();
  renderMirror();
}
