const test = require('node:test');
const assert = require('node:assert/strict');
const { estimateBody, typicalSize } = require('../js/sizing.js');

test('average builds land on medium', () => {
  assert.equal(typicalSize('top', estimateBody('mens', 175, 75), 'mens').size, 'M');
  assert.equal(typicalSize('bottom', estimateBody('womens', 163, 62), 'womens').size, 'M');
});

test('heavier people get larger sizes, taller people at the same weight get smaller waists', () => {
  const order = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL'];
  const light = typicalSize('top', estimateBody('mens', 175, 65), 'mens').size;
  const heavy = typicalSize('top', estimateBody('mens', 175, 110), 'mens').size;
  assert.ok(order.indexOf(heavy) > order.indexOf(light), `${light} -> ${heavy}`);
  assert.ok(estimateBody('mens', 190, 85).waist < estimateBody('mens', 170, 85).waist);
});

test('tops follow the chest and bottoms follow the waist and hips', () => {
  const body = { chest: 39, waist: 39, hips: 45.5 };
  assert.equal(typicalSize('top', body, 'mens').size, 'M');
  assert.equal(typicalSize('bottom', body, 'mens').size, 'XL');
});

test('shoes get no size, and bodies past the chart are flagged', () => {
  assert.equal(typicalSize('shoes', { chest: 40, waist: 34, hips: 40 }, 'mens'), null);
  assert.equal(typicalSize('top', { chest: 58, waist: 54, hips: 56 }, 'mens').outside, 'above');
});
