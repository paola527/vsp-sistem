'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { getStoreCatalog, storeCatalogHandler } = require('./store-catalog');

test('ESPN M34: frozen proposal amounts and quotas are exact, with no checkout', () => {
  const data = getStoreCatalog();
  assert.equal(data.currency, 'MXN');
  assert.equal(data.interval, 'month');
  assert.equal(data.pricingStatus, 'proposal');
  assert.equal(data.checkoutAvailable, false);
  assert.equal(data.checkoutReason, 'STRIPE_TEST_NOT_VALIDATED');
  assert.deepEqual(data.plans, [
    { id: 'vsp-199', priceMinor: 19900, flyers: 30, animations: 10 },
    { id: 'vsp-399', priceMinor: 39900, flyers: 60, animations: 30 }
  ]);
});

test('ESPN M34: callers cannot mutate the source catalog', () => {
  const first = getStoreCatalog();
  first.plans[0].priceMinor = 1;
  first.plans.pop();
  assert.equal(getStoreCatalog().plans.length, 2);
  assert.equal(getStoreCatalog().plans[0].priceMinor, 19900);
});

test('ESPN M34: route emits no-store, ignores input and returns only catalog', () => {
  const res = {
    headers: {},
    set(key, value) { this.headers[key] = value; return this; },
    json(body) { this.body = body; return this; }
  };
  storeCatalogHandler({ body: { priceMinor: 1, tenantId: 'other' } }, res);
  assert.equal(res.headers['Cache-Control'], 'no-store');
  assert.deepEqual(res.body, getStoreCatalog());
});
