const test = require('node:test');
const assert = require('node:assert/strict');
const { CATALOG } = require('../js/data.js');
const Fit = require('../js/fit.js');
const Color = require('../js/color.js');

const byId = Object.fromEntries(CATALOG.map((g) => [g.id, g]));
const average = { chart: 'womens', height: 65, chest: 36.5, waist: 29.5, hips: 39.5, inseam: 30 };

test('a body matching the M chart is recommended M', () => {
  for (const id of ['tee', 'oxford', 'jeans', 'skirt', 'wrapdress']) {
    assert.equal(Fit.recommendSize(byId[id], average), 'M', id);
  }
});

test('the recommended size fits well around the body', () => {
  const ev = Fit.evaluate(byId.tee, 'M', average);
  for (const r of ev.rows.filter((r) => ['chest', 'waist', 'hips'].includes(r.key))) {
    assert.equal(r.level, 'good', `${r.key}: ${r.verdict}`);
  }
});

test('a size too small is flagged as too tight', () => {
  const ev = Fit.evaluate(byId.slimtee, 'XS', { ...average, chest: 40 });
  assert.equal(ev.rows.find((r) => r.key === 'chest').verdict, 'Too tight');
  assert.equal(ev.overall, 'bad');
});

test('bigger bodies get bigger sizes, never a size that is too tight', () => {
  const big = { chart: 'mens', height: 70, chest: 47, waist: 41, hips: 46, inseam: 32 };
  const size = Fit.recommendSize(byId.oxford, big);
  assert.ok(['XL', 'XXL'].includes(size), size);
  const ev = Fit.evaluate(byId.oxford, size, big);
  assert.ok(ev.rows.every((r) => r.verdict !== 'Too tight'));
});

test('inseam and sleeve length respond to height', () => {
  const tall = { ...average, height: 75, inseam: 35 };
  const ev = Fit.evaluate(byId.jeans, 'M', tall, 30);
  assert.equal(ev.rows.find((r) => r.key === 'inseam').verdict, 'Too short');
  assert.equal(Fit.recommendInseam(tall), 34);
  const sleeves = Fit.evaluate(byId.oxford, 'M', tall).rows.find((r) => r.key === 'sleeveLen');
  assert.notEqual(sleeves.level, 'good');
});

test('color scoring follows undertone', () => {
  const skin = '#c98e64';
  const rust = Color.scoreColor('#b7472a', skin, 'warm').score;
  const rustCool = Color.scoreColor('#b7472a', skin, 'cool').score;
  const cobalt = Color.scoreColor('#1f4fd1', skin, 'cool').score;
  const cobaltWarm = Color.scoreColor('#1f4fd1', skin, 'warm').score;
  assert.ok(rust > rustCool, 'rust should suit warm better than cool');
  assert.ok(cobalt > cobaltWarm, 'cobalt should suit cool better than warm');
});

test('a color matching the skin is flagged as washing out', () => {
  const skin = '#e2b48d';
  const r = Color.scoreColor('#e0b28c', skin, 'neutral');
  assert.ok(r.reasons.some((x) => x.includes('wash you out')));
});

test('palettes are sorted best first and seasons resolve', () => {
  const pal = Color.palette('#f0cfa9', 'warm');
  assert.ok(pal[0].score >= pal[pal.length - 1].score);
  assert.equal(Color.seasonOf('#f6dcc8', 'warm'), 'Spring');
  assert.equal(Color.seasonOf('#4a2f22', 'cool'), 'Winter');
});
