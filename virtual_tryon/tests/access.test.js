const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

process.env.APP_PASSWORD = 'open-sesame';
process.env.TRYON_DAILY_LIMIT = '2';
const { authed, spendOne } = require('../server.js');

test('requests need the passcode cookie when a passcode is set', () => {
  const token = crypto.createHash('sha256').update('fitroom:open-sesame').digest('hex');
  assert.equal(authed({ headers: {} }), false);
  assert.equal(authed({ headers: { cookie: `fitroom=${'0'.repeat(64)}` } }), false);
  assert.equal(authed({ headers: { cookie: `other=1; fitroom=${token}` } }), true);
});

test('the daily limit stops further try-ons', () => {
  spendOne();
  spendOne();
  assert.throws(() => spendOne(), /limit of 2/);
});
