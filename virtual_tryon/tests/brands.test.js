const test = require('node:test');
const assert = require('node:assert/strict');
const { brandFromHost, BRAND_NAMES } = require('../js/brands.js');

test('shop addresses map to their brand', () => {
  assert.equal(brandFromHost('www.uniqlo.com'), 'Uniqlo');
  assert.equal(brandFromHost('www2.hm.com'), 'H&M');
  assert.equal(brandFromHost('oldnavy.gap.com'), 'Old Navy');
  assert.equal(brandFromHost('www.gap.com'), 'Gap');
  assert.equal(brandFromHost('www.ae.com'), 'American Eagle');
});

test('look-alike addresses and multi-brand shops get no brand', () => {
  assert.equal(brandFromHost('www.mae.com'), '');
  assert.equal(brandFromHost('www.leesa.com'), '');
  assert.equal(brandFromHost('www.amazon.com'), '');
  assert.ok(BRAND_NAMES.length >= 70);
});
