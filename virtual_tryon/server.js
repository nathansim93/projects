/*
 * FitRoom server. No dependencies; needs Node 20+.
 *
 *   GEMINI_API_KEY=your-key node server.js
 *
 * When hosting it publicly, also set APP_PASSWORD (visitors must enter it) and optionally
 * TRYON_DAILY_LIMIT (default 100 generated images a day).
 *
 * It serves the app and adds three endpoints the browser cannot do on its own:
 *   GET  /api/health            is photo try-on configured?
 *   POST /api/garment {url}     read a product page and return its photos and which item is for sale
 *   POST /api/describe {image}  work out which item an uploaded garment photo shows
 *   POST /api/size              read a screenshot of a shop's size guide and recommend a size
 *   POST /api/sizeguide         look up a brand's published size guide and recommend a size
 *   GET  /api/image?url=        fetch a product photo (retailer sites block cross-site reads)
 *   POST /api/tryon             person photo + garment photos -> generated try-on image
 */

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const dns = require('node:dns').promises;
const os = require('node:os');
const { brandFromHost } = require('./js/brands.js');
const net = require('node:net');
const crypto = require('node:crypto');

const PORT = Number(process.env.PORT) || 3000;
const API_KEY = process.env.GEMINI_API_KEY || '';
const MODEL = process.env.TRYON_MODEL || 'gemini-3.1-flash-image';
const DESCRIBE_MODEL = process.env.DESCRIBE_MODEL || 'gemini-flash-latest';
const LOOKUP_MODEL = process.env.LOOKUP_MODEL || DESCRIBE_MODEL;
const MOCK = process.env.TRYON_MOCK === '1'; // returns the person photo unchanged, for UI work without a key
// When the app is on the public internet, a passcode keeps strangers from spending the API credit.
const PASSCODE = process.env.APP_PASSWORD || '';
const PASS_TOKEN = crypto.createHash('sha256').update(`fitroom:${PASSCODE}`).digest('hex');
const DAILY_LIMIT = Number(process.env.TRYON_DAILY_LIMIT) || 100; // generated images per day, across all visitors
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
  // Comparing color variants shows which garment is the product: it is the one whose color changes.
  const about = await describeFromUrls(images.slice(0, 3));
  return { title: about.description || `Uniqlo item ${guess.id}`, source: 'uniqlo.com', brand: 'Uniqlo', link, images, ...about };
}

async function resolveGarment(link) {
  const uniqlo = uniqloImages(link);
  if (uniqlo) return resolveUniqlo(link, uniqlo);
  const got = await fetchPublic(link, 'text/html,application/xhtml+xml,image/*;q=0.9', MAX_IMAGE);
  const host = new URL(got.url).hostname.replace(/^www\d?\./, '');
  if (got.type.startsWith('image/')) return { title: 'Garment photo', source: host, brand: brandFromHost(host), link: got.url, images: [got.url], ...(await describeFromUrls([got.url])) };
  if (got.body.length > MAX_PAGE) throw new HttpError(413, 'That page is too large to read.');
  const product = parseProduct(got.body.toString('utf8'), got.url);
  if (!product.images.length) throw new HttpError(422, `No product photo found on ${host}. Paste the photo's own address or upload it instead.`);
  return { title: product.title || host, source: host, brand: brandFromHost(host), link: got.url, images: product.images, ...(await describeFromUrls(product.images.slice(0, 1), product.title)) };
}

/* ---------- working out which item in a product photo is for sale ---------- */

const KINDS = new Set(['top', 'bottom', 'dress', 'outerwear', 'shoes', 'accessory']);

// Shop photos often show a whole outfit. Ask a fast vision model which item is the product, so the
// try-on step can be told exactly what to copy. Returns { kind: 'auto' } when it cannot tell.
async function describeGarment(images, title, hint) {
  const unknown = { kind: 'auto', description: '' };
  if (MOCK || !API_KEY || !images.length) return unknown;
  const several = images.length > 1;
  const text = `These ${several ? `${images.length} photos are` : 'photo is'} from a clothing shop's product page.${several ? ' They show the SAME product in different colors, each styled with other clothes. The product is the item that appears in every photo with the same cut while its color changes between photos; garments that differ in cut, or stay the same color, are only styling.' : ' The photo may show a model wearing other clothes as styling.'}${title ? ` The page title is "${title}".` : ''}
${KINDS.has(hint) ? `The shopper says the item for sale is the ${NOUNS[hint]}. Describe that item and report its kind as "${hint}".` : 'Identify the single item that is for sale.'} Give its kind, and a description of it as it appears in the FIRST photo: color, cut and material in at most 12 words, for example "black wide-leg cotton trousers".`;
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(DESCRIBE_MODEL)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': API_KEY },
      body: JSON.stringify({
        contents: [{ parts: [{ text }, ...images.map((inline_data) => ({ inline_data }))] }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: { type: 'OBJECT', properties: { kind: { type: 'STRING', enum: [...KINDS] }, description: { type: 'STRING' } }, required: ['kind', 'description'] },
        },
      }),
      signal: AbortSignal.timeout(30000),
    });
    const json = await res.json();
    if (!res.ok) { console.error('describe error:', res.status, json.error && json.error.message); return unknown; }
    const out = JSON.parse(json.candidates[0].content.parts.map((p) => p.text || '').join(''));
    return KINDS.has(out.kind) ? { kind: out.kind, description: String(out.description || '').slice(0, 120) } : unknown;
  } catch (e) {
    console.error('describe failed:', e.message);
    return unknown;
  }
}

async function describeFromUrls(urls, title) {
  const got = await Promise.all(urls.map((u) => fetchPublic(u, 'image/jpeg,image/png,image/webp', MAX_IMAGE).catch(() => null)));
  const images = got.filter((g) => g && /^image\/(png|jpeg|webp)$/.test(g.type)).map((g) => ({ mime_type: g.type, data: g.body.toString('base64') }));
  return describeGarment(images, title);
}

/* ---------- size advice from a shop's own size guide ---------- */

const inches = (v) => (Number(v) > 0 ? `${Number(v).toFixed(1)} in (${(Number(v) * 2.54).toFixed(0)} cm)` : 'unknown');

// Reads a screenshot of a size guide and compares it with the shopper's measurements.
async function adviseSize(chart, body, item) {
  const fromText = typeof chart === 'object';
  if (MOCK) return { readable: true, size: 'M', alternative: '', confidence: 'low', chart_type: 'body', summary: 'Demo mode: this is a placeholder answer.', rows: [] };
  if (!API_KEY) throw new HttpError(503, 'Size advice from a size guide needs GEMINI_API_KEY.');
  const b = body || {};
  const text = `${fromText ? `Below is ${chart.brand}'s size guide as JSON:\n${chart.text}\n` : "The image is a screenshot of an online shop's size guide."} The shopper wants to buy: ${[item.kind, item.description].filter(Boolean).join(': ') || 'a clothing item'}.

The shopper (${b.sex === 'womens' ? "women's" : "men's"} sizing):
- Height: ${b.heightCm ? `${Number(b.heightCm).toFixed(0)} cm (${(b.heightCm / 2.54).toFixed(0)} in)` : 'unknown'}
- Weight: ${b.weightKg ? `${Number(b.weightKg).toFixed(0)} kg (${(b.weightKg * 2.2046).toFixed(0)} lb)` : 'unknown'}
- Chest or bust: ${inches(b.chest)}
- Waist: ${inches(b.waist)}
- Hips: ${inches(b.hips)}
- Inseam: ${inches(b.inseam)}
${b.estimated ? 'The chest, waist, hips and inseam are ESTIMATES from height and weight, not tape measurements, so they may be off by an inch or two.' : 'These are tape measurements.'}

Do this:
1. Read the chart exactly. Note its unit, and whether it lists BODY measurements or GARMENT measurements. A flat garment width (for example "body width" or "chest width") must be doubled to compare with a body circumference, and a garment needs to be larger than the body: about 2 to 6 in at the chest for tops, and at least equal at the waist for bottoms.
2. Recommend the single size that fits this shopper best for this kind of item. Chest matters most for tops and jackets; waist and hips for trousers, shorts and skirts. If the chart uses height or weight, use those. If the shopper falls between two sizes, recommend the larger and name the other as the alternative.
3. In rows, list each measurement you used: the shopper's value, the chart's range for the recommended size (with unit), and a short verdict.
4. If the shopper is outside every size on the chart, recommend the nearest size and say so plainly in the summary.
If there is no readable size guide, set readable to false and explain in the summary. The summary is one or two plain sentences for the shopper.`;
  let res;
  try {
    res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(DESCRIBE_MODEL)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': API_KEY },
      body: JSON.stringify({
        contents: [{ parts: fromText ? [{ text }] : [{ text }, { inline_data: splitDataUrl(chart) }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'OBJECT',
            properties: {
              readable: { type: 'BOOLEAN' }, size: { type: 'STRING' }, alternative: { type: 'STRING' },
              confidence: { type: 'STRING', enum: ['high', 'medium', 'low'] }, chart_type: { type: 'STRING', enum: ['body', 'garment', 'unknown'] },
              summary: { type: 'STRING' },
              rows: { type: 'ARRAY', items: { type: 'OBJECT', properties: { measure: { type: 'STRING' }, yours: { type: 'STRING' }, chart: { type: 'STRING' }, verdict: { type: 'STRING' } }, required: ['measure', 'yours', 'chart', 'verdict'] } },
            },
            required: ['readable', 'size', 'confidence', 'chart_type', 'summary', 'rows'],
          },
        },
      }),
      signal: AbortSignal.timeout(60000),
    });
  } catch (e) { throw new HttpError(502, 'The size check did not respond. Try again.'); }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) { console.error('size error:', res.status, json.error && json.error.message); throw new HttpError(502, 'The size check failed. Try again.'); }
  try { return JSON.parse(json.candidates[0].content.parts.map((p) => p.text || '').join('')); } catch { throw new HttpError(502, 'The size check gave an unreadable answer. Try again.'); }
}

/* ---------- looking up a brand's own size guide ---------- */

const GUIDE_CACHE_FILE = path.join(os.tmpdir(), 'fitroom-size-guides.json');
let guideCache = {};
try { guideCache = JSON.parse(fs.readFileSync(GUIDE_CACHE_FILE, 'utf8')); } catch { /* no cache yet */ }
const GUIDE_TTL = 30 * 24 * 3600 * 1000;
const CATEGORY = { top: 'tops (shirts, T-shirts, sweaters)', outerwear: 'jackets and coats', bottom: 'bottoms (trousers, jeans, shorts)', dress: 'dresses' };

// Asks a model with web search for the brand's published size chart. The answer is cached per brand,
// sizing and category, because charts rarely change and every lookup costs a little.
async function lookupSizeGuide(brand, sex, kind) {
  const key = `${brand.toLowerCase()}|${sex}|${kind}`;
  const hit = guideCache[key];
  if (hit && Date.now() - hit.at < GUIDE_TTL) return hit.guide;
  const who = sex === 'womens' ? "women's" : "men's";
  const text = `Find the official ${brand} size guide for ${who} ${CATEGORY[kind]}, as published by ${brand} for the United States (use the international chart if there is no US one). Search the web for it.

Report BODY measurements for every size the brand offers in that category, from the smallest to the largest, including extended sizes. If the brand only publishes garment measurements, report those and set basis to "garment". Copy the brand's numbers exactly; never invent or interpolate values. If you cannot find this brand's own chart, set found to false.

Reply with only a JSON object in a \`\`\`json block:
{"found": boolean, "brand": string, "category": string, "unit": "in" or "cm", "basis": "body" or "garment", "sizes": [{"size": string, "chest": string, "waist": string, "hips": string, "inseam": string, "height": string, "weight": string}], "fit_note": string, "source": string}
Use "" for a measurement the chart does not list. fit_note is one sentence on how this brand's sizing tends to run, or "". source is the name or address of the page the chart came from, or "".`;
  let res;
  try {
    res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(LOOKUP_MODEL)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': API_KEY },
      body: JSON.stringify({ contents: [{ parts: [{ text }] }], tools: [{ google_search: {} }] }),
      signal: AbortSignal.timeout(120000),
    });
  } catch (e) { throw new HttpError(502, 'The size guide lookup did not respond. Try again.'); }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) { console.error('size guide lookup error:', res.status, json.error && json.error.message); throw new HttpError(502, 'The size guide lookup failed. Try again, or upload a screenshot of the size chart.'); }
  const cand = (json.candidates || [])[0] || {};
  const out = ((cand.content || {}).parts || []).map((p) => p.text || '').join('');
  const block = /```json\s*([\s\S]*?)```/.exec(out) || /(\{[\s\S]*\})/.exec(out);
  let guide;
  try { guide = JSON.parse(block[1]); } catch { throw new HttpError(502, 'The size guide lookup gave an unreadable answer. Try again, or upload a screenshot of the size chart.'); }
  if (!guide.found || !Array.isArray(guide.sizes) || guide.sizes.length < 2) throw new HttpError(404, `No published size guide was found for ${brand}. Upload a screenshot of the size chart from the product page instead.`);
  // Web pages the search actually used, when the service reports them.
  const web = ((cand.groundingMetadata || {}).groundingChunks || []).map((c) => c.web).filter(Boolean).slice(0, 4).map((w) => ({ title: String(w.title || ''), url: String(w.uri || '') }));
  guide = { brand: String(guide.brand || brand), category: String(guide.category || ''), unit: guide.unit === 'cm' ? 'cm' : 'in', basis: guide.basis === 'garment' ? 'garment' : 'body',
    sizes: guide.sizes.slice(0, 30).map((r) => Object.fromEntries(['size', 'chest', 'waist', 'hips', 'inseam', 'height', 'weight'].map((k) => [k, String(r[k] || '').slice(0, 40)]))),
    fit_note: String(guide.fit_note || '').slice(0, 300), source: String(guide.source || '').slice(0, 200), web };
  guideCache[key] = { at: Date.now(), guide };
  try { fs.writeFileSync(GUIDE_CACHE_FILE, JSON.stringify(guideCache)); } catch { /* cache is optional */ }
  return guide;
}

async function sizeFromBrandGuide(brand, body, item) {
  if (MOCK) return { readable: true, size: 'M', alternative: '', confidence: 'low', chart_type: 'body', summary: 'Demo mode: this is a placeholder answer.', rows: [], guide: { brand, unit: 'in', basis: 'body', sizes: [], fit_note: '', source: '', web: [] } };
  if (!API_KEY) throw new HttpError(503, 'Looking up a size guide needs GEMINI_API_KEY.');
  const guide = await lookupSizeGuide(brand, (body || {}).sex === 'womens' ? 'womens' : 'mens', item.kind);
  const advice = await adviseSize({ brand: guide.brand, text: JSON.stringify({ unit: guide.unit, basis: guide.basis, sizes: guide.sizes }) }, body, item);
  return { ...advice, guide };
}

/* ---------- try-on generation ---------- */

function splitDataUrl(dataUrl) {
  const m = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl || '');
  if (!m) throw new HttpError(400, 'Images must be PNG, JPEG or WebP.');
  return { mime_type: m[1], data: m[2] };
}

// How each kind of product goes onto the person.
const ACTIONS = {
  top: (d, n) => `Replace the top the person is wearing with the ${d} from product image ${n}.`,
  bottom: (d, n) => `Replace the trousers, shorts or skirt the person is wearing with the ${d} from product image ${n}. Leave the person's top untouched: same length, same hem, and if it hangs over the waistband in the first image it still hangs over the new waistband. Do not tuck it in or shorten it.`,
  dress: (d, n) => `Replace the person's top and bottoms with the ${d} from product image ${n}.`,
  outerwear: (d, n) => `Put the ${d} from product image ${n} on the person as an outer layer over their top.`,
  shoes: (d, n) => `Replace the person's shoes with the ${d} from product image ${n}.`,
  accessory: (d, n) => `Add the ${d} from product image ${n} to the person.`,
};
const NOUNS = { top: 'top', bottom: 'bottoms', dress: 'dress', outerwear: 'jacket or coat', shoes: 'shoes', accessory: 'accessory' };

function PROMPT(items, note) {
  const edits = items.map((it, i) => {
    const known = KINDS.has(it.kind);
    const desc = it.description || (known ? NOUNS[it.kind] : 'main clothing item');
    return `${i + 1}. ${known ? ACTIONS[it.kind](desc, i + 1) : `Dress the person in the ${desc} from product image ${i + 1}, replacing the garment of the same kind they are wearing.`}`;
  }).join('\n');
  return `Edit the first image, a photo of a person, as a virtual clothing try-on. The ${items.length === 1 ? 'second image is a shop product photo' : `other ${items.length} images are shop product photos, numbered in order`}.

Make ${items.length === 1 ? 'this change' : 'these changes'}:
${edits}

The edit must be clearly visible: the person ends up wearing the product, in the product's own color, cut and fabric, draped realistically on this person's body with natural folds and shadows. The old garment it replaces is gone, not layered underneath. Where the product covers less than the old garment, show the person's own skin.

A product photo may show a model in a whole outfit. Use only the item named above and ignore the model and everything else they wear.

Everything else stays as it is in the first image: the person's face, hair, glasses, body shape and size, pose, hands and what they hold, their other clothes, the background, the lighting and the framing. Clothes that are not being replaced keep their shape and how they sit, for example a shirt worn untucked stays untucked. Do not slim or reshape the body, and do not zoom or crop. Never copy captions, size labels or any other text from a product photo, and add no text or borders.${note ? `\nExtra instruction from the wearer: ${note}` : ''}`;
}

const RATIOS = { '1:1': 1, '2:3': 2 / 3, '3:2': 3 / 2, '3:4': 3 / 4, '4:3': 4 / 3, '4:5': 4 / 5, '5:4': 5 / 4, '9:16': 9 / 16, '16:9': 16 / 9 };

// The closest output shape the image model offers for a photo of this size.
function nearestRatio(size) {
  const [w, h] = Array.isArray(size) ? size.map(Number) : [];
  if (!(w > 0 && h > 0)) return null;
  return Object.keys(RATIOS).reduce((best, k) => (Math.abs(Math.log(RATIOS[k] / (w / h))) < Math.abs(Math.log(RATIOS[best] / (w / h))) ? k : best));
}

// One call to the image model. `nudge` is added when a first attempt left the clothing unchanged.
async function generateOnce(person, garments, note, items, size, nudge) {
  const parts = [{ text: PROMPT(items, note) + (nudge ? '\n\nA previous attempt returned the photo with the clothing unchanged. That is wrong: the named product must visibly replace what the person is wearing, in the product\'s own color.' : '') }, { inline_data: splitDataUrl(person) }, ...garments.map((g) => ({ inline_data: splitDataUrl(g) }))];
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

// Asks a fast vision model whether the result really shows the products on the person.
// Returns true or false, or null when the check itself could not run.
async function looksApplied(person, result, items) {
  const list = items.map((it, i) => `${i + 1}. ${[it.kind, it.description].filter(Boolean).join(': ')}`).join('\n');
  const text = `Image A is a person's original photo. Image B is meant to be the same photo after a virtual try-on of:\n${list}\nCompare the clothing in A and B. Is the person in image B clearly wearing every listed item, in that item's color, in place of what they wore in A? Answer false if the clothing in B looks the same as in A.`;
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(DESCRIBE_MODEL)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': API_KEY },
      body: JSON.stringify({
        contents: [{ parts: [{ text }, { inline_data: splitDataUrl(person) }, { inline_data: splitDataUrl(result) }] }],
        generationConfig: { responseMimeType: 'application/json', responseSchema: { type: 'OBJECT', properties: { applied: { type: 'BOOLEAN' } }, required: ['applied'] } },
      }),
      signal: AbortSignal.timeout(30000),
    });
    const json = await res.json();
    if (!res.ok) return null;
    return JSON.parse(json.candidates[0].content.parts.map((p) => p.text || '').join('')).applied === true;
  } catch { return null; }
}

async function generateTryOn(person, garments, note, items, size) {
  if (MOCK) return { image: person, items, applied: null };
  if (!API_KEY) throw new HttpError(503, 'Photo try-on is not set up yet: start the server with GEMINI_API_KEY set.');
  // The image model needs to be told exactly which item to copy. Describe any garment that arrives without a description.
  items = await Promise.all(items.map(async (it, i) => {
    if (it.description) return it;
    const about = await describeGarment([splitDataUrl(garments[i])], '', it.kind);
    return { kind: KINDS.has(it.kind) ? it.kind : about.kind, description: about.description };
  }));
  spendOne();
  let image = await generateOnce(person, garments, note, items, size, false);
  let applied = await looksApplied(person, image, items);
  if (applied === false) {
    spendOne();
    image = await generateOnce(person, garments, note, items, size, true);
    applied = await looksApplied(person, image, items);
  }
  return { image, items, applied };
}

/* ---------- access control and spending limit ---------- */

const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

function authed(req) {
  if (!PASSCODE) return true;
  const m = /(?:^|;\s*)fitroom=([a-f0-9]{64})/.exec(req.headers.cookie || '');
  return Boolean(m) && same(m[1], PASS_TOKEN);
}

const attempts = new Map(); // address -> { count, resetAt }
function allowAttempt(req) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const now = Date.now();
  const a = attempts.get(ip);
  if (!a || a.resetAt < now) { attempts.set(ip, { count: 1, resetAt: now + 10 * 60 * 1000 }); return true; }
  a.count += 1;
  return a.count <= 10;
}

const usage = { day: '', count: 0 };
function spendOne() {
  const day = new Date().toISOString().slice(0, 10);
  if (usage.day !== day) { usage.day = day; usage.count = 0; }
  if (usage.count >= DAILY_LIMIT) throw new HttpError(429, `Today's limit of ${DAILY_LIMIT} try-ons has been reached. It resets at midnight UTC.`);
  usage.count += 1;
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
  if (url.pathname === '/api/health') return send(res, 200, { tryOn: MOCK || Boolean(API_KEY), mock: MOCK, locked: !authed(req) });
  if (url.pathname === '/api/unlock' && req.method === 'POST') {
    if (!allowAttempt(req)) throw new HttpError(429, 'Too many attempts. Wait ten minutes and try again.');
    const { passcode } = await readJson(req);
    const given = crypto.createHash('sha256').update(`fitroom:${String(passcode || '')}`).digest('hex');
    if (!PASSCODE || !same(given, PASS_TOKEN)) throw new HttpError(401, 'That passcode is not right.');
    const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
    return send(res, 200, { ok: true }, undefined, { 'Set-Cookie': `fitroom=${PASS_TOKEN}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000${secure}` });
  }
  if (!authed(req)) throw new HttpError(401, 'Enter the passcode to use FitRoom.');
  if (url.pathname === '/api/garment' && req.method === 'POST') {
    const { url: link } = await readJson(req);
    return send(res, 200, await resolveGarment(String(link || '').trim()));
  }
  if (url.pathname === '/api/describe' && req.method === 'POST') {
    const { image } = await readJson(req);
    return send(res, 200, await describeGarment([splitDataUrl(image)]));
  }
  if (url.pathname === '/api/sizeguide' && req.method === 'POST') {
    const { brand, body, kind, description } = await readJson(req);
    const name = String(brand || '').replace(/[^\p{L}\p{N} &'.+-]/gu, '').trim().slice(0, 60);
    if (!name) throw new HttpError(400, 'Enter the brand first.');
    if (!CATEGORY[kind]) throw new HttpError(400, 'Size guides cover tops, bottoms, dresses and outerwear.');
    return send(res, 200, await sizeFromBrandGuide(name, body, { kind, description: String(description || '').slice(0, 120) }));
  }
  if (url.pathname === '/api/size' && req.method === 'POST') {
    const { chart, body, kind, description } = await readJson(req);
    return send(res, 200, await adviseSize(chart, body, { kind: KINDS.has(kind) ? kind : '', description: String(description || '').slice(0, 120) }));
  }
  if (url.pathname === '/api/image' && req.method === 'GET') {
    const got = await fetchPublic(url.searchParams.get('url') || '', 'image/avif,image/webp,image/*', MAX_IMAGE);
    if (!/^image\/(png|jpeg|webp|avif|gif)$/.test(got.type)) throw new HttpError(415, 'That link is not an image.');
    return send(res, 200, got.body, got.type, { 'Cache-Control': 'private, max-age=3600' });
  }
  if (url.pathname === '/api/tryon' && req.method === 'POST') {
    const { person, garments, note, kinds, details, size } = await readJson(req);
    if (!person || !Array.isArray(garments) || !garments.length || garments.length > 3) throw new HttpError(400, 'Send one photo of yourself and one to three garments.');
    const image = await generateTryOn(person, garments, String(note || '').slice(0, 300), garments.map((_, i) => ({ kind: String((kinds || [])[i] || ''), description: String((details || [])[i] || '').slice(0, 120) })), size);
    return send(res, 200, { image: image.image, details: image.items.map((it) => it.description || ''), kinds: image.items.map((it) => it.kind || 'auto'), applied: image.applied });
  }
  throw new HttpError(404, 'Not found.');
}

function serveStatic(res, pathname) {
  const rel = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).replace(/^\/+/, '');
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
    console.log(PASSCODE ? 'Passcode protection is on.' : 'No APP_PASSWORD set: anyone who can reach this address can use it.');
    console.log(MOCK ? 'Mock mode: try-on returns your photo unchanged.' : API_KEY ? `Photo try-on ready (model ${MODEL}).` : 'GEMINI_API_KEY is not set: try-on and size lookups are off.');
  });
}

module.exports = { parseProduct, isPrivateAddress, uniqloImages, nearestRatio, authed, spendOne, server };
