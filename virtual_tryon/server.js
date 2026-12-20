/*
 * FitRoom server. No dependencies; needs Node 20+.
 *
 *   GEMINI_API_KEY=your-key node server.js
 *
 * It serves the app and adds three endpoints the browser cannot do on its own:
 *   GET  /api/health            is photo try-on configured?
 *   POST /api/garment {url}     read a product page and return its photos
 *   GET  /api/image?url=        fetch a product photo (retailer sites block cross-site reads)
 *   POST /api/tryon             person photo + garment photos -> generated try-on image
 */

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const dns = require('node:dns').promises;
const net = require('node:net');

const PORT = Number(process.env.PORT) || 3000;
const API_KEY = process.env.GEMINI_API_KEY || '';
const MODEL = process.env.TRYON_MODEL || 'gemini-2.5-flash-image';
const MOCK = process.env.TRYON_MOCK === '1'; // returns the person photo unchanged, for UI work without a key
const ROOT = __dirname;
const MAX_BODY = 30 * 1024 * 1024;
const MAX_IMAGE = 12 * 1024 * 1024;
const MAX_PAGE = 4 * 1024 * 1024;
const UA = 'Mozilla/5.0 (compatible; FitRoom/0.1 product link preview)';

const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/* ---------- safe outbound fetching ---------- */

function isPrivateAddress(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
      || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80') || v.startsWith('::ffff:');
}

// Only public https URLs: this endpoint fetches whatever a visitor pastes, so it must not reach internal hosts.
async function assertPublicUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { throw new HttpError(400, 'That does not look like a web link.'); }
  if (u.protocol !== 'https:') throw new HttpError(400, 'Only https links are supported.');
  if (net.isIP(u.hostname.replace(/^\[|\]$/g, ''))) throw new HttpError(400, 'Links to raw IP addresses are not supported.');
  if (!process.env.HTTPS_PROXY) {
    // Behind an outbound proxy the proxy resolves names; otherwise check what the name resolves to.
    let addrs;
    try { addrs = await dns.lookup(u.hostname, { all: true }); } catch { throw new HttpError(400, `Could not find the site ${u.hostname}.`); }
    if (addrs.some((a) => isPrivateAddress(a.address))) throw new HttpError(400, 'That link points to a private network.');
  }
  return u;
}

async function fetchPublic(raw, accept, maxBytes) {
  let url = raw;
  for (let hop = 0; hop < 4; hop++) {
    const u = await assertPublicUrl(url);
    let res;
    try {
      res = await fetch(u, { redirect: 'manual', headers: { 'User-Agent': UA, Accept: accept, 'Accept-Language': 'en' }, signal: AbortSignal.timeout(15000) });
    } catch (e) {
      throw new HttpError(502, `Could not reach ${u.hostname}.`);
    }
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      url = new URL(res.headers.get('location'), u).href;
      continue;
    }
    if (!res.ok) throw new HttpError(502, `${u.hostname} refused the request (status ${res.status}). Some shops block automated visits: paste the product photo's own address or upload the photo instead.`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > maxBytes) throw new HttpError(413, 'That file is too large.');
    return { url: u.href, type: (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase(), body: buf };
  }
  throw new HttpError(502, 'Too many redirects.');
}

/* ---------- product page parsing ---------- */

const decode = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

function metaContent(html, key) {
  const out = [];
  const re = /<meta\b[^>]*>/gi;
  let m;
  while ((m = re.exec(html))) {
    const tag = m[0];
    const name = /(?:property|name)\s*=\s*["']([^"']+)["']/i.exec(tag);
    const content = /content\s*=\s*["']([^"']*)["']/i.exec(tag);
    if (name && content && name[1].toLowerCase() === key) out.push(decode(content[1]));
  }
  return out;
}

function jsonLdProducts(html) {
  const found = [];
  const re = /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach(visit);
    const type = [].concat(node['@type'] || []);
    if (type.includes('Product')) found.push(node);
    if (node['@graph']) visit(node['@graph']);
  };
  while ((m = re.exec(html))) {
    try { visit(JSON.parse(m[1])); } catch { /* malformed block: skip */ }
  }
  return found;
}

function imagesOf(value) {
  if (!value) return [];
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(imagesOf);
  if (typeof value === 'object') return imagesOf(value.url || value.contentUrl);
  return [];
}

function parseProduct(html, pageUrl) {
  const products = jsonLdProducts(html);
  const images = [
    ...products.flatMap((p) => imagesOf(p.image)),
    ...metaContent(html, 'og:image'), ...metaContent(html, 'og:image:secure_url'), ...metaContent(html, 'twitter:image'),
  ];
  const seen = new Set();
  const clean = [];
  for (const src of images) {
    let abs;
    try { abs = new URL(src, pageUrl); } catch { continue; }
    if (abs.protocol === 'http:') abs.protocol = 'https:';
    if (abs.protocol !== 'https:' || seen.has(abs.href)) continue;
    seen.add(abs.href);
    clean.push(abs.href);
  }
  const titleTag = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = (products[0] && products[0].name) || metaContent(html, 'og:title')[0] || (titleTag ? decode(titleTag[1].trim()) : '');
  return { title: String(title).slice(0, 140), images: clean.slice(0, 8) };
}

// Uniqlo product pages refuse automated visits, but photo addresses follow from the product link itself.
const UNIQLO_COLORS = ['00', '01', '03', '05', '08', '09', '11', '15', '30', '32', '34', '56', '57', '64', '67', '69'];

function uniqloImages(link) {
  let u;
  try { u = new URL(link); } catch { return null; }
  const m = /^\/([a-z]{2})\/[a-z]{2}\/products\/E(\d{6})-\d{3}/i.exec(u.pathname);
  if (!/(^|\.)uniqlo\.com$/i.test(u.hostname) || !m) return null;
  const region = m[1].toLowerCase(), id = m[2];
  const chosen = (u.searchParams.get('colorDisplayCode') || '').replace(/\D/g, '').slice(0, 2);
  const codes = chosen ? [chosen, ...UNIQLO_COLORS.filter((c) => c !== chosen)] : UNIQLO_COLORS;
  return { id, urls: codes.map((c) => `https://image.uniqlo.com/UQ/ST3/${region}/imagesgoods/${id}/item/${region}goods_${c}_${id}_3x4.jpg`) };
}

async function resolveUniqlo(link, guess) {
  const checks = await Promise.all(guess.urls.map(async (url) => {
    try {
      const res = await fetch(url, { method: 'HEAD', headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000) });
      return res.ok ? url : null;
    } catch { return null; }
  }));
  const images = checks.filter(Boolean).slice(0, 8);
  if (!images.length) throw new HttpError(422, 'No photos found for that Uniqlo product. Paste the product photo\'s own address or upload it instead.');
  return { title: `Uniqlo item ${guess.id}`, source: 'uniqlo.com', link, images };
}

async function resolveGarment(link) {
  const uniqlo = uniqloImages(link);
  if (uniqlo) return resolveUniqlo(link, uniqlo);
  const got = await fetchPublic(link, 'text/html,application/xhtml+xml,image/*;q=0.9', MAX_IMAGE);
  const host = new URL(got.url).hostname.replace(/^www\d?\./, '');
  if (got.type.startsWith('image/')) return { title: 'Garment photo', source: host, link: got.url, images: [got.url] };
  if (got.body.length > MAX_PAGE) throw new HttpError(413, 'That page is too large to read.');
  const product = parseProduct(got.body.toString('utf8'), got.url);
  if (!product.images.length) throw new HttpError(422, `No product photo found on ${host}. Paste the photo's own address or upload it instead.`);
  return { title: product.title || host, source: host, link: got.url, images: product.images };
}

/* ---------- try-on generation ---------- */

function splitDataUrl(dataUrl) {
  const m = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl || '');
  if (!m) throw new HttpError(400, 'Images must be PNG, JPEG or WebP.');
  return { mime_type: m[1], data: m[2] };
}

const KINDS = new Set(['top', 'bottom', 'dress', 'outerwear', 'shoes', 'accessory']);

const PROMPT = (count, note, kinds = []) => `The first image is a photo of a real person. The next ${count === 1 ? 'image shows a clothing product' : `${count} images show clothing products`}.
Create one photorealistic photo of the same person wearing ${count === 1 ? 'that garment' : 'all of those garments together'}, as a virtual try-on.

Rules:
- Keep the person exactly as they are: face, hair, skin tone, body shape and size, pose, hands, background and lighting. Do not slim, enlarge or otherwise reshape the body.
- Do not zoom, crop or move the camera. The person stays the same size and in the same place in the frame, and the background stays the same.
- Each new garment replaces the garment of the same kind the person is wearing now: a new top replaces the current top, new trousers replace the current trousers, a dress replaces both. Remove the old garment completely. Never layer the new garment over the old one.
- Where the new garment covers less than the old one, show the person's own skin, for example bare forearms below short sleeves.
- Reproduce each garment faithfully: color, pattern, print, logos, fabric weight and texture, neckline, sleeve length, hem and overall length. A thin T-shirt must stay a thin T-shirt.
- If a product image shows a model, use only the garment and ignore that model.
- Clothing that the new garments do not replace stays unchanged.
- Show how the garment would really drape and fit on this person's body, with natural folds and shadows.
- No text, borders or collage.${kinds.some((k) => KINDS.has(k)) ? `\nThe product images are, in order: ${kinds.map((k) => (KINDS.has(k) ? k : 'clothing item')).join(', ')}.` : ''}${note ? `\nExtra instruction from the wearer: ${note}` : ''}`;

const RATIOS = { '1:1': 1, '2:3': 2 / 3, '3:2': 3 / 2, '3:4': 3 / 4, '4:3': 4 / 3, '4:5': 4 / 5, '5:4': 5 / 4, '9:16': 9 / 16, '16:9': 16 / 9 };

// The closest output shape the image model offers for a photo of this size.
function nearestRatio(size) {
  const [w, h] = Array.isArray(size) ? size.map(Number) : [];
  if (!(w > 0 && h > 0)) return null;
  return Object.keys(RATIOS).reduce((best, k) => (Math.abs(Math.log(RATIOS[k] / (w / h))) < Math.abs(Math.log(RATIOS[best] / (w / h))) ? k : best));
}

async function generateTryOn(person, garments, note, kinds, size) {
  if (MOCK) return person;
  if (!API_KEY) throw new HttpError(503, 'Photo try-on is not set up yet: start the server with GEMINI_API_KEY set.');
  const parts = [{ text: PROMPT(garments.length, note, kinds) }, { inline_data: splitDataUrl(person) }, ...garments.map((g) => ({ inline_data: splitDataUrl(g) }))];
  let res;
  try {
    res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(MODEL)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': API_KEY },
      body: JSON.stringify({ contents: [{ parts }], generationConfig: { responseModalities: ['IMAGE'], ...(nearestRatio(size) ? { imageConfig: { aspectRatio: nearestRatio(size) } } : {}) } }),
      signal: AbortSignal.timeout(120000),
    });
  } catch (e) {
    throw new HttpError(502, 'The image service did not respond. Try again.');
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = (json.error && json.error.message) || `status ${res.status}`;
    console.error('try-on API error:', res.status, msg);
    if (res.status === 429 && /free tier/i.test(JSON.stringify(json))) throw new HttpError(402, "This Gemini API key is on Google's free plan, which does not include image generation. Turn on billing for the key's project in Google AI Studio, then try again.");
    if (res.status === 429) throw new HttpError(429, 'The image service is busy or out of quota. Try again in a minute.');
    if (res.status === 401 || res.status === 403 || /api key/i.test(msg)) throw new HttpError(503, 'The image service rejected the API key.');
    throw new HttpError(502, `The image service returned an error: ${msg}`);
  }
  const cand = json.candidates && json.candidates[0];
  const img = cand && cand.content && (cand.content.parts || []).map((p) => p.inlineData || p.inline_data).find(Boolean);
  if (!img) {
    const why = (cand && cand.finishReason) || (json.promptFeedback && json.promptFeedback.blockReason) || 'no image returned';
    throw new HttpError(422, `The image service declined this request (${why}). Try a different photo.`);
  }
  return `data:${img.mimeType || img.mime_type || 'image/png'};base64,${img.data}`;
}

/* ---------- http plumbing ---------- */

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new HttpError(413, 'Those images are too large.')); req.destroy(); } else chunks.push(c);
    });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { reject(new HttpError(400, 'Bad request.')); } });
    req.on('error', reject);
  });
}

function send(res, status, body, type = 'application/json; charset=utf-8', extra = {}) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  res.writeHead(status, { 'Content-Type': type, 'Content-Length': buf.length, 'X-Content-Type-Options': 'nosniff', ...extra });
  res.end(buf);
}

async function api(req, res, url) {
  if (url.pathname === '/api/health') return send(res, 200, { tryOn: MOCK || Boolean(API_KEY), mock: MOCK });
  if (url.pathname === '/api/garment' && req.method === 'POST') {
    const { url: link } = await readJson(req);
    return send(res, 200, await resolveGarment(String(link || '').trim()));
  }
  if (url.pathname === '/api/image' && req.method === 'GET') {
    const got = await fetchPublic(url.searchParams.get('url') || '', 'image/avif,image/webp,image/*', MAX_IMAGE);
    if (!/^image\/(png|jpeg|webp|avif|gif)$/.test(got.type)) throw new HttpError(415, 'That link is not an image.');
    return send(res, 200, got.body, got.type, { 'Cache-Control': 'private, max-age=3600' });
  }
  if (url.pathname === '/api/tryon' && req.method === 'POST') {
    const { person, garments, note, kinds, size } = await readJson(req);
    if (!person || !Array.isArray(garments) || !garments.length || garments.length > 3) throw new HttpError(400, 'Send one photo of yourself and one to three garments.');
    const image = await generateTryOn(person, garments, String(note || '').slice(0, 300), Array.isArray(kinds) ? kinds.slice(0, 3).map(String) : [], size);
    return send(res, 200, { image });
  }
  throw new HttpError(404, 'Not found.');
}

function serveStatic(res, pathname) {
  const rel = pathname === '/' ? 'photo.html' : decodeURIComponent(pathname).replace(/^\/+/, '');
  const file = path.resolve(ROOT, rel);
  const ext = path.extname(file);
  const inside = file.startsWith(ROOT + path.sep);
  const hidden = rel.split('/').some((s) => s.startsWith('.')) || rel.startsWith('tests/') || rel.startsWith('node_modules/') || rel === 'server.js';
  if (!inside || hidden || !TYPES[ext] || !fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, 'Not found', 'text/plain');
  send(res, 200, fs.readFileSync(file), TYPES[ext]);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) await api(req, res, url);
    else if (req.method === 'GET' || req.method === 'HEAD') serveStatic(res, url.pathname);
    else send(res, 405, 'Method not allowed', 'text/plain');
  } catch (e) {
    if (!(e instanceof HttpError)) console.error(e);
    if (!res.headersSent) send(res, e.status || 500, { error: e instanceof HttpError ? e.message : 'Something went wrong on the server.' });
  }
});

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`FitRoom running at http://localhost:${PORT}`);
    console.log(MOCK ? 'Mock mode: try-on returns your photo unchanged.' : API_KEY ? `Photo try-on ready (model ${MODEL}).` : 'GEMINI_API_KEY is not set: photo try-on is off, fit and color tools still work.');
  });
}

module.exports = { parseProduct, isPrivateAddress, uniqloImages, nearestRatio, server };
