const test = require('node:test');
const assert = require('node:assert/strict');
const { parseProduct, isPrivateAddress, uniqloImages, nearestRatio } = require('../server.js');

test('reads product photos and name from JSON-LD and Open Graph tags', () => {
  const html = `<html><head><title>Shop</title>
    <meta property="og:image" content="//img.example.com/a.jpg?w=1&amp;h=2">
    <meta content="https://img.example.com/b.jpg" name="twitter:image">
    <script type="application/ld+json">{"@graph":[{"@type":"Product","name":"Linen Shirt","image":["https://img.example.com/c.jpg",{"url":"/d.jpg"}]}]}</script>
    <script type="application/ld+json">{broken</script></head></html>`;
  const p = parseProduct(html, 'https://shop.example.com/p/1');
  assert.equal(p.title, 'Linen Shirt');
  assert.deepEqual(p.images, [
    'https://img.example.com/c.jpg', 'https://shop.example.com/d.jpg',
    'https://img.example.com/a.jpg?w=1&h=2', 'https://img.example.com/b.jpg',
  ]);
});

test('a page with no product photo yields no images', () => {
  assert.deepEqual(parseProduct('<html><title>Nothing</title></html>', 'https://x.example').images, []);
});

test('private and loopback addresses are recognised', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.0.9', '172.20.0.1', '169.254.169.254', '::1', 'fd00::1']) assert.ok(isPrivateAddress(ip), ip);
  for (const ip of ['8.8.8.8', '151.101.1.1', '2606:4700::1']) assert.ok(!isPrivateAddress(ip), ip);
});

test('Uniqlo links map to photo addresses, chosen color first', () => {
  const g = uniqloImages('https://www.uniqlo.com/us/en/products/E455365-000/00?colorDisplayCode=69&sizeDisplayCode=004');
  assert.equal(g.id, '455365');
  assert.equal(g.urls[0], 'https://image.uniqlo.com/UQ/ST3/us/imagesgoods/455365/item/usgoods_69_455365_3x4.jpg');
  assert.equal(uniqloImages('https://www.uniqlo.com/us/en/women'), null);
  assert.equal(uniqloImages('https://notuniqlo.com/us/en/products/E455365-000'), null);
});

test('output shape follows the photo', () => {
  assert.equal(nearestRatio([1024, 1024]), '1:1');
  assert.equal(nearestRatio([1152, 1536]), '3:4');
  assert.equal(nearestRatio([1080, 1920]), '9:16');
  assert.equal(nearestRatio(undefined), null);
});
