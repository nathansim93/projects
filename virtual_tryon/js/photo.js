/* Photo try-on page: upload a photo, collect garments from links, ask the server for a try-on image. */

{
  const STORE = 'fitroom.closet.v1';
  const MAX_PICK = 3;
  const KINDS = ['auto', 'top', 'bottom', 'dress', 'outerwear', 'shoes', 'accessory'];
  const $ = (id) => document.getElementById(id);

  const state = { person: null, closet: [], results: [], shown: null, view: 'after', busy: false, ready: false };

  try { state.closet = (JSON.parse(localStorage.getItem(STORE)) || []).filter((g) => g && Array.isArray(g.images)); } catch (e) { /* start empty */ }
  const saveCloset = () => {
    // Uploaded garments hold large image data; only linked ones are remembered.
    try { localStorage.setItem(STORE, JSON.stringify(state.closet.filter((g) => !g.upload))); } catch (e) { /* storage unavailable */ }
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
      const name = document.createElement('span'); name.className = 'tile-name'; name.textContent = g.title;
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
        next.addEventListener('click', () => { g.idx = ((g.idx || 0) + 1) % g.images.length; renderCloset(); saveCloset(); });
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

  async function setPerson(file) {
    try {
      state.person = await fileToJpeg(file, 1536);
      const dims = await loadImage(state.person);
      state.personSize = [dims.naturalWidth, dims.naturalHeight];
      $('person-thumb').src = state.person; $('person-thumb').hidden = false;
      $('person-prompt').innerHTML = '<strong>Change photo</strong>';
      state.shown = null; state.results = [];
      showError($('go-error'), '');
      renderMirror(); updateGo();
    } catch (e) { showError($('go-error'), e.message); }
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
      state.closet.unshift({ title: data.title, source: data.source, link: data.link, images: data.images, idx: 0, picked, kind: data.kind || 'auto', description: data.description || '' });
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
      const result = { image: data.image, names: picked.map((g) => g.description || g.title).join(' + ') };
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
      $('notice').textContent = 'Photo try-on needs the FitRoom server, which is not running here. Download the project and run "node server.js", then open http://localhost:3000. The Fit and color page works without it.';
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
