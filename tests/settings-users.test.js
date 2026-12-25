'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startShop, makeClient } = require('./helpers');
const { hashPassword } = require('../src/auth');

async function asOwner(t) {
  const shop = await startShop();
  t.after(function () { return shop.close(); });
  await shop.login('owner@test.local', 'ownerpass123');
  return shop;
}

test('settings can be changed by an owner and are stored', async function (t) {
  const shop = await asOwner(t);
  const response = await shop.client.patch('/api/settings', { name: 'متجر جديد', lang: 'en', check_hours: 6 });
  assert.equal(response.status, 200);
  assert.equal(response.body.settings.name, 'متجر جديد');
  assert.equal(response.body.settings.lang, 'en');
  assert.equal(response.body.settings.checkHours, 6);

  const row = shop.db.prepare('SELECT name, lang, check_hours FROM businesses WHERE id = ?').get(shop.businessId);
  assert.equal(row.name, 'متجر جديد');
  assert.equal(row.check_hours, 6);
});

test('a nonsense check interval and an unknown language are refused', async function (t) {
  const shop = await asOwner(t);
  const hours = await shop.client.patch('/api/settings', { check_hours: 0 });
  assert.equal(hours.status, 400);
  assert.equal(hours.body.error.code, 'check_hours_invalid');
  const lang = await shop.client.patch('/api/settings', { lang: 'fr' });
  assert.equal(lang.status, 400);
  assert.equal(lang.body.error.code, 'lang_invalid');
});

test('a manager cannot reach settings or the user list', async function (t) {
  const shop = await asOwner(t);
  shop.db.prepare('INSERT INTO users (business_id, name, email, password_hash, role) VALUES (?,?,?,?,?)')
    .run(shop.businessId, 'Manager', 'manager@test.local', hashPassword('managerpass123'), 'manager');
  const manager = makeClient(shop.base);
  await manager.post('/api/auth/login', { email: 'manager@test.local', password: 'managerpass123' });

  const settings = await manager.patch('/api/settings', { name: 'x' });
  assert.equal(settings.status, 403);
  const users = await manager.get('/api/users');
  assert.equal(users.status, 403);
});

test('an owner adds a user who can then sign in with the role given', async function (t) {
  const shop = await asOwner(t);
  const created = await shop.client.post('/api/users', { name: 'Buyer', email: 'buyer@test.local', password: 'buyerpass123', role: 'viewer' });
  assert.equal(created.status, 201);

  const buyer = makeClient(shop.base);
  const login = await buyer.post('/api/auth/login', { email: 'buyer@test.local', password: 'buyerpass123' });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.role, 'viewer');

  const write = await buyer.post('/api/products', { sku: 'X', name: 'X', cost: '1.00', price: '2.00' });
  assert.equal(write.status, 403);
});

test('the same email cannot be added twice', async function (t) {
  const shop = await asOwner(t);
  await shop.client.post('/api/users', { name: 'Buyer', email: 'buyer@test.local', password: 'buyerpass123', role: 'viewer' });
  const again = await shop.client.post('/api/users', { name: 'Buyer 2', email: 'buyer@test.local', password: 'buyerpass123', role: 'viewer' });
  assert.equal(again.status, 409);
  assert.equal(again.body.error.code, 'email_taken');
});

test('a role can be changed, and the last owner cannot be demoted or disabled', async function (t) {
  const shop = await asOwner(t);
  const added = await shop.client.post('/api/users', { name: 'Second', email: 'second@test.local', password: 'secondpass123', role: 'viewer' });
  const userId = added.body.user.id;

  const promoted = await shop.client.patch('/api/users/' + userId, { role: 'manager' });
  assert.equal(promoted.status, 200);
  assert.equal(promoted.body.user.role, 'manager');

  const demoteSelf = await shop.client.patch('/api/users/' + shop.ownerId, { role: 'viewer' });
  assert.equal(demoteSelf.status, 409);
  assert.equal(demoteSelf.body.error.code, 'last_owner');

  const disableSelf = await shop.client.patch('/api/users/' + shop.ownerId, { active: false });
  assert.equal(disableSelf.status, 409);
  assert.equal(disableSelf.body.error.code, 'last_owner');
});

test('one shop cannot change another shop user', async function (t) {
  const shop = await startShop({ withSecondShop: true });
  t.after(function () { return shop.close(); });
  await shop.login('owner@test.local', 'ownerpass123');
  const response = await shop.client.patch('/api/users/' + shop.other.userId, { role: 'viewer' });
  assert.equal(response.status, 404);
  assert.equal(response.body.error.code, 'user_not_found');
});

test('the history endpoint answers with the stored captures newest first', async function (t) {
  const shop = await asOwner(t);
  const product = await shop.client.post('/api/products', { sku: 'H-1', name: 'History', cost: '10.00', price: '20.00' });
  const competitor = await shop.client.post('/api/competitors', { name: 'Rival' });
  const watch = await shop.client.post('/api/watches', { product_id: product.body.product.id, competitor_id: competitor.body.competitor.id });
  await shop.client.post('/api/watches/' + watch.body.watch.id + '/capture', { price: '19.00' });
  await shop.client.post('/api/watches/' + watch.body.watch.id + '/capture', { price: '18.00' });

  const history = await shop.client.get('/api/watches/' + watch.body.watch.id + '/history');
  assert.equal(history.status, 200);
  assert.equal(history.body.history.length, 2);
  assert.equal(history.body.history[0].price, 18);
  assert.equal(history.body.history[1].price, 19);
});
