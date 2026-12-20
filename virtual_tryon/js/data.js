/* Catalog, size charts and reference data. All measurements are in inches. */

const SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];

// Body measurements each size is cut for (typical US ready-to-wear charts).
const SIZE_CHARTS = {
  womens: {
    XS: { chest: 32.5, waist: 25.5, hips: 35.5 },
    S: { chest: 34.5, waist: 27.5, hips: 37.5 },
    M: { chest: 36.5, waist: 29.5, hips: 39.5 },
    L: { chest: 39, waist: 32, hips: 42 },
    XL: { chest: 42, waist: 35, hips: 45 },
    XXL: { chest: 45, waist: 38.5, hips: 48 },
  },
  mens: {
    XS: { chest: 33, waist: 27, hips: 33.5 },
    S: { chest: 36, waist: 30, hips: 36.5 },
    M: { chest: 39, waist: 33, hips: 39.5 },
    L: { chest: 42, waist: 36, hips: 42.5 },
    XL: { chest: 45, waist: 39, hips: 45.5 },
    XXL: { chest: 48, waist: 42.5, hips: 48.5 },
  },
};

const INSEAMS = { womens: [28, 30, 32, 34], mens: [30, 32, 34, 36] };

/*
 * Garment fields:
 *  slot      top | bottom | dress | outer
 *  ease      designed ease (garment minus body) per measurement, in inches
 *  length    size-M length: tops/dresses/outer from shoulder, skirts from waist
 *  sleeve    none | cap | short | long ; sleeveLen = shoulder-to-cuff for size M
 *  drape     how much the fabric follows the body inward (1 = hangs straight)
 *  leg       for pants: slim | straight | wide
 */
const CATALOG = [
  {
    id: 'tee', name: 'Classic Crew Tee', slot: 'top', price: 24, style: 'tee',
    ease: { chest: 4, waist: 5, hips: 4 }, length: 26, sleeve: 'short', sleeveLen: 8, drape: 0.94,
    colors: ['#f5f3ee', '#1d1d1f', '#2f4a7a', '#c0392b', '#6b8f71', '#e8b04a'],
  },
  {
    id: 'slimtee', name: 'Fitted V-Neck Tee', slot: 'top', price: 28, style: 'vtee',
    ease: { chest: 1.5, waist: 2, hips: 2 }, length: 25, sleeve: 'short', sleeveLen: 7, drape: 0.84,
    colors: ['#ffffff', '#3b3b3b', '#8e4b6e', '#5c7fa3', '#d97b66', '#55705a'],
  },
  {
    id: 'oxford', name: 'Oxford Button-Down', slot: 'top', price: 58, style: 'shirt',
    ease: { chest: 5, waist: 6, hips: 5 }, length: 29, sleeve: 'long', sleeveLen: 24.5, drape: 0.93,
    colors: ['#ffffff', '#a9c4e6', '#f2d9d9', '#e9e3d0', '#25324d', '#7a8f6a'],
  },
  {
    id: 'sweater', name: 'Relaxed Knit Sweater', slot: 'top', price: 72, style: 'sweater',
    ease: { chest: 9, waist: 10, hips: 8 }, length: 26, sleeve: 'long', sleeveLen: 25, drape: 0.99,
    colors: ['#d8c3a5', '#7d2e2e', '#3e5641', '#2b2d42', '#e07a5f', '#9a8c98'],
  },
  {
    id: 'jeans', name: 'Straight-Leg Jeans', slot: 'bottom', price: 79, style: 'jeans',
    ease: { waist: 0.5, hips: 2 }, rise: 0.35, leg: 'straight',
    colors: ['#3b5b8a', '#1f2d44', '#7da0c4', '#2a2a2a', '#efece4'],
  },
  {
    id: 'chinos', name: 'Slim Chinos', slot: 'bottom', price: 64, style: 'chinos',
    ease: { waist: 1, hips: 1.5 }, rise: 0.4, leg: 'slim',
    colors: ['#c8b28a', '#2e3b4e', '#556b4f', '#8a8a86', '#7a4b3a'],
  },
  {
    id: 'wideleg', name: 'Wide-Leg Trousers', slot: 'bottom', price: 88, style: 'trousers',
    ease: { waist: 1, hips: 4 }, rise: 0.1, leg: 'wide',
    colors: ['#1c1c1c', '#e8e2d6', '#6e5b4b', '#41506b', '#a3423c'],
  },
  {
    id: 'skirt', name: 'A-Line Midi Skirt', slot: 'bottom', price: 54, style: 'skirt',
    ease: { waist: 1, hips: 4 }, length: 27, rise: 0,
    colors: ['#1c1c1c', '#b5651d', '#2f5d62', '#d4a5a5', '#3c3c6e', '#f0e6d2'],
  },
  {
    id: 'wrapdress', name: 'Wrap Midi Dress', slot: 'dress', price: 98, style: 'dress',
    ease: { chest: 2.5, waist: 2, hips: 5 }, length: 42, sleeve: 'short', sleeveLen: 7, drape: 0.8,
    colors: ['#a4161a', '#264653', '#e9c46a', '#5e548e', '#1b1b1b', '#e5989b'],
  },
  {
    id: 'blazer', name: 'Tailored Blazer', slot: 'outer', price: 149, style: 'blazer',
    ease: { chest: 5.5, waist: 6, hips: 5 }, length: 29, sleeve: 'long', sleeveLen: 24.5, drape: 0.9,
    colors: ['#1f2a44', '#2b2b2b', '#8b7d6b', '#6b2737', '#4a5d4f', '#c9b79c'],
  },
];

// Skin tone swatches: hex, plus a default undertone the user can override.
const SKIN_TONES = [
  { hex: '#f6dcc8', undertone: 'cool' },
  { hex: '#f0cfa9', undertone: 'warm' },
  { hex: '#e2b48d', undertone: 'neutral' },
  { hex: '#c98e64', undertone: 'warm' },
  { hex: '#a8734f', undertone: 'neutral' },
  { hex: '#8a5a3c', undertone: 'warm' },
  { hex: '#6b4430', undertone: 'cool' },
  { hex: '#4a2f22', undertone: 'neutral' },
];

// Named colors used to build each person's recommended palette.
const NAMED_COLORS = [
  ['Ivory', '#f4efe1'], ['Optic white', '#ffffff'], ['Black', '#111111'], ['Charcoal', '#3a3a3c'],
  ['Navy', '#1f2a44'], ['Camel', '#c19a6b'], ['Chocolate', '#5b3a29'], ['Taupe', '#8b7d6b'],
  ['Coral', '#ff7f61'], ['Peach', '#f6b98d'], ['Tomato red', '#d63a2f'], ['True red', '#c8102e'],
  ['Burgundy', '#6d1a36'], ['Raspberry', '#b3245f'], ['Hot pink', '#e2368b'], ['Blush', '#f1c6c6'],
  ['Mustard', '#d4a017'], ['Golden yellow', '#f2b705'], ['Lemon', '#f7ea6e'], ['Rust', '#b7472a'],
  ['Terracotta', '#c96a4a'], ['Olive', '#6b7a3a'], ['Moss', '#7a8450'], ['Emerald', '#0b8457'],
  ['Kelly green', '#2e9e4f'], ['Mint', '#a8e6cf'], ['Teal', '#127a7a'], ['Turquoise', '#30c5c0'],
  ['Cobalt', '#1f4fd1'], ['Royal blue', '#2b46a8'], ['Sky blue', '#8ec5ea'], ['Powder blue', '#b9d3ee'],
  ['Lavender', '#b9a6e0'], ['Plum', '#6c3461'], ['Purple', '#6a2fa0'], ['Icy gray', '#d9dde3'],
  ['Warm gray', '#9e958a'], ['Khaki', '#bfae83'], ['Sage', '#9caf88'], ['Denim', '#4a6fa5'],
];

const PRESETS = {
  womens: {
    Hourglass: { chest: 37, waist: 28, hips: 39 },
    Pear: { chest: 34, waist: 29, hips: 42 },
    Apple: { chest: 40, waist: 37, hips: 40 },
    Rectangle: { chest: 35, waist: 31, hips: 36 },
    'Inverted triangle': { chest: 40, waist: 31, hips: 36 },
  },
  mens: {
    Slim: { chest: 36, waist: 29, hips: 35.5 },
    Athletic: { chest: 42, waist: 32, hips: 39 },
    Average: { chest: 40, waist: 35, hips: 40 },
    Broad: { chest: 46, waist: 41, hips: 45 },
  },
};

if (typeof module !== 'undefined') {
  module.exports = { SIZES, SIZE_CHARTS, INSEAMS, CATALOG, SKIN_TONES, NAMED_COLORS, PRESETS };
}
