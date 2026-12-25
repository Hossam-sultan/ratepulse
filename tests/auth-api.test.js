'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startShop, makeClient, addProduct } = require('./helpers');

test('health answers without a session', async function (t) {
  const shop = await startShop();
  t.after(function () { return shop.close(); });
  const response = await shop.client.get('/api/health');
  assert.equal(response.status, 200);
  assert.equal(response.body.ok, true);
});

test('login rejects a wrong password and accepts the right one', async function (t) {
  const shop = await startShop();
  t.after(function () { return shop.close(); });

  const bad = await shop.login('owner@test.local', 'wrong-password');
  assert.equal(bad.status, 401);
  assert.equal(bad.body.error.code, 'bad_credentials');

  const good = await shop.login('owner@test.local', 'ownerpass123');
  assert.equal(good.status, 200);
  assert.equal(good.body.user.email, 'owner@test.local');
  assert.equal(good.body.user.role, 'owner');
  assert.ok(good.body.user.permissions.includes('write'));
  assert.equal(good.body.user.password_hash, undefined);
});

test('an unknown email costs the same answer as a wrong password', async function (t) {
  const shop = await startShop();
  t.after(function () { return shop.close(); });
  const response = await shop.login('nobody@test.local', 'whatever-password');
  assert.equal(response.status, 401);
  assert.equal(response.body.error.code, 'bad_credentials');
});

test('every shop route needs a session', async function (t) {
  const shop = await startShop();
  t.after(function () { return shop.close(); });
  for (const path of ['/api/products', '/api/watches', '/api/dashboard', '/api/alerts', '/api/competitors']) {
    const response = await shop.client.get(path);
    assert.equal(response.status, 401, path + ' should need a session');
  }
});

test('a product is created, listed, priced in piastres and patched', async function (t) {
  const shop = await startShop();
  t.after(function () { return shop.close(); });
  await shop.login('owner@test.local', 'ownerpass123');

  const created = await addProduct(shop.client, { sku: 'BP-24', name: 'Commuter Backpack', name_ar: 'شنطة', cost: '620.00', price: '899.00' });
  assert.equal(created.status, 201);
  assert.equal(created.body.product.cost, 620);
  assert.equal(created.body.product.price, 899);
  assert.equal(created.body.product.margin, 279);

  const listed = await shop.client.get('/api/products');
  assert.equal(listed.body.products.length, 1);

  const patched = await shop.client.patch('/api/products/' + created.body.product.id, { price: '949.50' });
  assert.equal(patched.status, 200);
  assert.equal(patched.body.product.price, 949.5);
  assert.equal(patched.body.product.margin, 329.5);
});

test('a product with a duplicate sku in the same shop is refused', async function (t) {
  const shop = await startShop();
  t.after(function () { return shop.close(); });
  await shop.login('owner@test.local', 'ownerpass123');
  await addProduct(shop.client, { sku: 'DUP' });
  const again = await addProduct(shop.client, { sku: 'DUP' });
  assert.equal(again.status, 409);
  assert.equal(again.body.error.code, 'sku_taken');
});

test('bad money is refused with a field, not stored', async function (t) {
  const shop = await startShop();
  t.after(function () { return shop.close(); });
  await shop.login('owner@test.local', 'ownerpass123');
  const response = await addProduct(shop.client, { sku: 'BAD', cost: '12.345' });
  assert.equal(response.status, 400);
  assert.equal(response.body.error.code, 'cost_invalid');
  assert.equal(response.body.error.params.field, 'cost');
  const listed = await shop.client.get('/api/products');
  assert.equal(listed.body.products.length, 0);
});

test('a viewer can read but cannot write', async function (t) {
  const shop = await startShop();
  t.after(function () { return shop.close(); });
  shop.db.prepare('INSERT INTO users (business_id, name, email, password_hash, role) VALUES (?,?,?,?,?)')
    .run(shop.businessId, 'Viewer', 'viewer@test.local', require('../src/auth').hashPassword('viewerpass123'), 'viewer');

  const viewer = makeClient(shop.base);
  const login = await viewer.post('/api/auth/login', { email: 'viewer@test.local', password: 'viewerpass123' });
  assert.equal(login.status, 200);

  const read = await viewer.get('/api/products');
  assert.equal(read.status, 200);

  const write = await viewer.post('/api/products', { sku: 'X', name: 'X', cost: '1.00', price: '2.00' });
  assert.equal(write.status, 403);
  assert.equal(write.body.error.code, 'forbidden');
  assert.equal(write.body.error.params.permission, 'write');
});

test('one shop never sees another shop, even with a valid id', async function (t) {
  const shop = await startShop({ withSecondShop: true });
  t.after(function () { return shop.close(); });

  await shop.login('owner@test.local', 'ownerpass123');
  const mine = await addProduct(shop.client, { sku: 'MINE', name: 'Mine' });

  const other = makeClient(shop.base);
  await other.post('/api/auth/login', { email: 'other@test.local', password: 'otherpass123' });

  const theirList = await other.get('/api/products');
  assert.equal(theirList.body.products.length, 0);

  const theirPatch = await other.patch('/api/products/' + mine.body.product.id, { price: '1.00' });
  assert.equal(theirPatch.status, 404);
  assert.equal(theirPatch.body.error.code, 'product_not_found');
});

test('logging out ends the session for real', async function (t) {
  const shop = await startShop();
  t.after(function () { return shop.close(); });
  await shop.login('owner@test.local', 'ownerpass123');
  const before = await shop.client.get('/api/auth/me');
  assert.equal(before.status, 200);

  const out = await shop.client.post('/api/auth/logout');
  assert.equal(out.status, 200);

  const after = await shop.client.get('/api/auth/me');
  assert.equal(after.status, 401);
});

test('eight failed logins lock the account', async function (t) {
  const shop = await startShop();
  t.after(function () { return shop.close(); });
  for (let attempt = 0; attempt < 8; attempt += 1) {
    await shop.login('owner@test.local', 'wrong-' + attempt);
  }
  const locked = await shop.login('owner@test.local', 'ownerpass123');
  assert.equal(locked.status, 423);
  assert.equal(locked.body.error.code, 'account_locked');
});
