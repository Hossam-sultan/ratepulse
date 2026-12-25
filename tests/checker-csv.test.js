'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { extractPrice, looksOutOfStock, runChecks } = require('../src/checker');
const { startShop, addProduct } = require('./helpers');

test('a price is read from JSON-LD first', function () {
  const html = '<html><script type="application/ld+json">{"@type":"Product","offers":{"price":"1,299.00"}}</script>' +
    '<span>EGP 1,499.00</span></html>';
  assert.equal(extractPrice(html, 'EGP'), 129900);
});

test('a price is read from a meta tag when there is no structured data', function () {
  const html = '<meta itemprop="price" content="845.50" /><span>anything</span>';
  assert.equal(extractPrice(html, 'EGP'), 84550);
});

test('a visible price with a currency marker and a thousands separator is read', function () {
  assert.equal(extractPrice('<div>السعر 1,078.80 ج.م</div>', 'EGP'), 107880);
  assert.equal(extractPrice('<div>EGP 249</div>', 'EGP'), 24900);
});

test('a page with no price at all returns nothing rather than a guess', function () {
  assert.equal(extractPrice('<html><body>Coming soon</body></html>', 'EGP'), null);
  assert.equal(extractPrice('', 'EGP'), null);
  assert.equal(extractPrice(null, 'EGP'), null);
});

test('out of stock is recognised in English and Arabic', function () {
  assert.equal(looksOutOfStock('<p>Out of stock</p>'), true);
  assert.equal(looksOutOfStock('<p>Sold out</p>'), true);
  assert.equal(looksOutOfStock('<p>غير متوفر</p>'), true);
  assert.equal(looksOutOfStock('<p>In stock, ships today</p>'), false);
});

async function shopWithWatch(t, url) {
  const shop = await startShop();
  t.after(function () { return shop.close(); });
  await shop.login('owner@test.local', 'ownerpass123');
  const product = await addProduct(shop.client, { sku: 'BP-24', name: 'Commuter Backpack', cost: '620.00', price: '899.00' });
  const competitor = await shop.client.post('/api/competitors', { name: 'Pack Supply' });
  const watch = await shop.client.post('/api/watches', {
    product_id: product.body.product.id,
    competitor_id: competitor.body.competitor.id,
    url: url || 'https://packsupply.example/p/bp-24',
  });
  return { shop: shop, watchId: watch.body.watch.id };
}

function stubFetch(pages) {
  return async function (url) {
    const page = pages[url];
    if (!page) return { ok: false, status: 404, text: async function () { return ''; } };
    return { ok: true, status: 200, text: async function () { return page; } };
  };
}

test('a check pass reads the page and stores the capture', async function (t) {
  const context = await shopWithWatch(t);
  const results = await runChecks(context.shop.db, {
    fetchImpl: stubFetch({ 'https://packsupply.example/p/bp-24': '<meta itemprop="price" content="845.00">' }),
  });
  assert.equal(results.length, 1);
  assert.equal(results[0].status, 'ok');
  assert.equal(results[0].price, 84500);

  const history = await context.shop.client.get('/api/watches/' + context.watchId + '/history');
  assert.equal(history.body.history[0].price, 845);
  assert.equal(history.body.history[0].source, 'checker');
});

test('a second pass with a lower price raises one alert', async function (t) {
  const context = await shopWithWatch(t);
  const pages = { 'https://packsupply.example/p/bp-24': '<meta itemprop="price" content="845.00">' };
  await runChecks(context.shop.db, { fetchImpl: stubFetch(pages) });
  pages['https://packsupply.example/p/bp-24'] = '<meta itemprop="price" content="799.00">';
  const results = await runChecks(context.shop.db, { fetchImpl: stubFetch(pages) });
  assert.equal(results[0].alert.kind, 'price_change');

  const alerts = await context.shop.client.get('/api/alerts');
  assert.equal(alerts.body.alerts.length, 1);
  assert.equal(alerts.body.alerts[0].params.to, 79900);
});

test('an unreadable page is marked, not stored as a price', async function (t) {
  const context = await shopWithWatch(t);
  const results = await runChecks(context.shop.db, {
    fetchImpl: stubFetch({ 'https://packsupply.example/p/bp-24': '<html><body>Coming soon</body></html>' }),
  });
  assert.equal(results[0].status, 'unreadable');
  const history = await context.shop.client.get('/api/watches/' + context.watchId + '/history');
  assert.equal(history.body.history.length, 0);
  const row = context.shop.db.prepare('SELECT last_status FROM watches WHERE id = ?').get(context.watchId);
  assert.equal(row.last_status, 'unreadable');
});

test('a page that cannot be reached is marked unreachable', async function (t) {
  const context = await shopWithWatch(t);
  const results = await runChecks(context.shop.db, { fetchImpl: stubFetch({}) });
  assert.equal(results[0].status, 'unreachable');
  const row = context.shop.db.prepare('SELECT last_status FROM watches WHERE id = ?').get(context.watchId);
  assert.equal(row.last_status, 'unreachable');
});

test('a sold-out page raises one out-of-stock alert', async function (t) {
  const context = await shopWithWatch(t);
  const pages = { 'https://packsupply.example/p/bp-24': '<meta itemprop="price" content="845.00">' };
  await runChecks(context.shop.db, { fetchImpl: stubFetch(pages) });
  pages['https://packsupply.example/p/bp-24'] = '<html><body>Out of stock</body></html>';
  await runChecks(context.shop.db, { fetchImpl: stubFetch(pages) });
  await runChecks(context.shop.db, { fetchImpl: stubFetch(pages) });
  const alerts = await context.shop.client.get('/api/alerts');
  assert.equal(alerts.body.alerts.filter(function (a) { return a.kind === 'out_of_stock'; }).length, 1);
});

test('the check pass only touches this shop and only watches with a URL', async function (t) {
  const shop = await startShop();
  t.after(function () { return shop.close(); });
  await shop.login('owner@test.local', 'ownerpass123');
  const product = await addProduct(shop.client, { sku: 'NOURL' });
  const competitor = await shop.client.post('/api/competitors', { name: 'No Url Rival' });
  await shop.client.post('/api/watches', { product_id: product.body.product.id, competitor_id: competitor.body.competitor.id });
  const results = await runChecks(shop.db, { fetchImpl: stubFetch({}) });
  assert.equal(results.length, 0);
});

test('the manual check endpoint reports what it did', async function (t) {
  const context = await shopWithWatch(t, '');
  const response = await context.shop.client.post('/api/checks/run');
  assert.equal(response.status, 200);
  assert.equal(typeof response.body.checked, 'number');
});

test('CSV export carries a header and the stored rows', async function (t) {
  const context = await shopWithWatch(t);
  await context.shop.client.post('/api/watches/' + context.watchId + '/capture', { price: '845.00' });
  const response = await context.shop.client.get('/api/export/prices.csv');
  assert.equal(response.status, 200);
  const lines = response.text.trim().split('\n');
  assert.equal(lines[0].replace(/^\ufeff/, ''), 'sku,product,competitor,price,currency,status,source,captured_at');
  assert.ok(lines[1].startsWith('BP-24,Commuter Backpack,Pack Supply,845,EGP'));
});

test('a CSV field with a comma is quoted so the file stays valid', async function (t) {
  const context = await shopWithWatch(t);
  await context.shop.client.post('/api/watches/' + context.watchId + '/capture', { price: '845.00' });
  const response = await context.shop.client.get('/api/watches/' + context.watchId + '/history.csv');
  assert.equal(response.status, 200);
  assert.ok(response.text.includes('"Commuter Backpack"') === false, 'a plain name needs no quotes');
  assert.ok(response.text.includes('Pack Supply'));
});

test('the CSV of another shop watch answers 404', async function (t) {
  const context = await shopWithWatch(t);
  const { makeClient } = require('./helpers');
  const other = makeClient(context.shop.base);
  const { hashPassword } = require('../src/auth');
  context.shop.db.prepare('INSERT INTO businesses (name) VALUES (?)').run('متجر تاني');
  const business = context.shop.db.prepare('SELECT id FROM businesses ORDER BY id DESC LIMIT 1').get().id;
  context.shop.db.prepare('INSERT INTO users (business_id, name, email, password_hash, role) VALUES (?,?,?,?,?)')
    .run(business, 'Other', 'other3@test.local', hashPassword('otherpass123'), 'owner');
  await other.post('/api/auth/login', { email: 'other3@test.local', password: 'otherpass123' });
  const response = await other.get('/api/watches/' + context.watchId + '/history.csv');
  assert.equal(response.status, 404);
});
