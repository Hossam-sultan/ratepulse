'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startShop, addProduct } = require('./helpers');

async function shopWithWatch(t) {
  const shop = await startShop();
  t.after(function () { return shop.close(); });
  await shop.login('owner@test.local', 'ownerpass123');
  const product = await addProduct(shop.client, { sku: 'BP-24', name: 'Commuter Backpack', cost: '620.00', price: '899.00' });
  const competitor = await shop.client.post('/api/competitors', { name: 'Pack Supply', site: 'packsupply.example' });
  const watch = await shop.client.post('/api/watches', {
    product_id: product.body.product.id,
    competitor_id: competitor.body.competitor.id,
    url: 'https://packsupply.example/p/bp-24',
  });
  return { shop: shop, productId: product.body.product.id, competitorId: competitor.body.competitor.id, watchId: watch.body.watch.id };
}

test('a watch needs a real product and a real competitor from this shop', async function (t) {
  const shop = await startShop();
  t.after(function () { return shop.close(); });
  await shop.login('owner@test.local', 'ownerpass123');
  const competitor = await shop.client.post('/api/competitors', { name: 'Pack Supply' });

  const noProduct = await shop.client.post('/api/watches', { product_id: 999, competitor_id: competitor.body.competitor.id });
  assert.equal(noProduct.status, 404);
  assert.equal(noProduct.body.error.code, 'product_not_found');

  const product = await addProduct(shop.client, { sku: 'A' });
  const noCompetitor = await shop.client.post('/api/watches', { product_id: product.body.product.id, competitor_id: 999 });
  assert.equal(noCompetitor.status, 404);
  assert.equal(noCompetitor.body.error.code, 'competitor_not_found');
});

test('the same product and competitor cannot be watched twice', async function (t) {
  const context = await shopWithWatch(t);
  const again = await context.shop.client.post('/api/watches', {
    product_id: context.productId,
    competitor_id: context.competitorId,
  });
  assert.equal(again.status, 409);
  assert.equal(again.body.error.code, 'watch_exists');
});

test('a first capture stores history and raises no alert', async function (t) {
  const context = await shopWithWatch(t);
  const capture = await context.shop.client.post('/api/watches/' + context.watchId + '/capture', { price: '845.00' });
  assert.equal(capture.status, 200);
  assert.equal(capture.body.captured.price, 845);
  assert.equal(capture.body.alert, null);

  const history = await context.shop.client.get('/api/watches/' + context.watchId + '/history');
  assert.equal(history.body.history.length, 1);
  assert.equal(history.body.history[0].price, 845);
});

test('a lower price raises an urgent alert carrying both prices and the size of the move', async function (t) {
  const context = await shopWithWatch(t);
  await context.shop.client.post('/api/watches/' + context.watchId + '/capture', { price: '845.00' });
  const second = await context.shop.client.post('/api/watches/' + context.watchId + '/capture', { price: '799.00' });

  assert.equal(second.status, 200);
  assert.equal(second.body.alert.kind, 'price_change');
  assert.equal(second.body.alert.from, 84500);
  assert.equal(second.body.alert.to, 79900);

  const alerts = await context.shop.client.get('/api/alerts');
  assert.equal(alerts.body.alerts.length, 1);
  assert.equal(alerts.body.alerts[0].severity, 'urgent');
  assert.equal(alerts.body.alerts[0].params.delta, -4600);
  assert.equal(alerts.body.alerts[0].product, 'Commuter Backpack');
  assert.equal(alerts.body.alerts[0].competitor, 'Pack Supply');
});

test('the same price again raises nothing', async function (t) {
  const context = await shopWithWatch(t);
  await context.shop.client.post('/api/watches/' + context.watchId + '/capture', { price: '845.00' });
  const again = await context.shop.client.post('/api/watches/' + context.watchId + '/capture', { price: '845.00' });
  assert.equal(again.body.alert, null);
  const alerts = await context.shop.client.get('/api/alerts');
  assert.equal(alerts.body.alerts.length, 0);
});

test('running out of stock raises one alert, not one per check', async function (t) {
  const context = await shopWithWatch(t);
  await context.shop.client.post('/api/watches/' + context.watchId + '/capture', { price: '845.00' });
  const first = await context.shop.client.post('/api/watches/' + context.watchId + '/capture', { status: 'out_of_stock' });
  assert.equal(first.status, 200);
  const second = await context.shop.client.post('/api/watches/' + context.watchId + '/capture', { status: 'out_of_stock' });
  assert.equal(second.status, 200);

  const alerts = await context.shop.client.get('/api/alerts');
  assert.equal(alerts.body.alerts.length, 1);
  assert.equal(alerts.body.alerts[0].kind, 'out_of_stock');
});

test('a capture with neither a price nor an out-of-stock status is refused', async function (t) {
  const context = await shopWithWatch(t);
  const response = await context.shop.client.post('/api/watches/' + context.watchId + '/capture', {});
  assert.equal(response.status, 400);
  assert.equal(response.body.error.code, 'price_invalid');
});

test('the dashboard compares our price to the median of the rivals and keeps the arithmetic', async function (t) {
  const shop = await startShop();
  t.after(function () { return shop.close(); });
  await shop.login('owner@test.local', 'ownerpass123');

  const product = await addProduct(shop.client, { sku: 'BP-24', name: 'Commuter Backpack', cost: '620.00', price: '899.00' });
  const rivals = [
    { name: 'Pack Supply', price: '845.00' },
    { name: 'Trail Goods', price: '870.00' },
    { name: 'City Packs', price: '910.00' },
  ];
  for (const rival of rivals) {
    const competitor = await shop.client.post('/api/competitors', { name: rival.name });
    const watch = await shop.client.post('/api/watches', {
      product_id: product.body.product.id,
      competitor_id: competitor.body.competitor.id,
    });
    await shop.client.post('/api/watches/' + watch.body.watch.id + '/capture', { price: rival.price });
  }

  const dashboard = await shop.client.get('/api/dashboard');
  assert.equal(dashboard.status, 200);
  assert.equal(dashboard.body.summary.products, 1);
  assert.equal(dashboard.body.summary.watches, 3);
  // Our 899 sits above the 870 median, so this shop is the dearer one here.
  assert.equal(dashboard.body.summary.cheaperThanMarket, 0);
  assert.equal(dashboard.body.summary.dearerThanMarket, 1);

  const position = dashboard.body.positions[0];
  assert.equal(position.product, 'Commuter Backpack');
  assert.equal(position.marketMedian, 870);
  assert.equal(position.ourPrice, 899);
  assert.equal(position.difference, 29);
  assert.equal(position.margin, 279);
  assert.equal(position.marginPercent, 31);
});

test('marking an alert read takes it off the dashboard count but keeps it in the list', async function (t) {
  const context = await shopWithWatch(t);
  await context.shop.client.post('/api/watches/' + context.watchId + '/capture', { price: '845.00' });
  await context.shop.client.post('/api/watches/' + context.watchId + '/capture', { price: '799.00' });

  const before = await context.shop.client.get('/api/dashboard');
  assert.equal(before.body.summary.unreadAlerts, 1);

  const alertId = before.body.alerts[0].id;
  const marked = await context.shop.client.post('/api/alerts/' + alertId + '/read');
  assert.equal(marked.status, 200);

  const after = await context.shop.client.get('/api/dashboard');
  assert.equal(after.body.summary.unreadAlerts, 0);
  const list = await context.shop.client.get('/api/alerts');
  assert.equal(list.body.alerts.length, 1);
  assert.equal(list.body.alerts[0].read, true);
});

test('one shop cannot capture against another shop watch', async function (t) {
  const context = await shopWithWatch(t);
  const other = require('./helpers').makeClient(context.shop.base);
  await other.post('/api/auth/login', { email: 'owner@test.local', password: 'ownerpass123' });
  await context.shop.db.prepare('INSERT INTO businesses (name) VALUES (?)').run('متجر تاني');
  const otherBusiness = context.shop.db.prepare('SELECT id FROM businesses ORDER BY id DESC LIMIT 1').get().id;
  context.shop.db.prepare('INSERT INTO users (business_id, name, email, password_hash, role) VALUES (?,?,?,?,?)')
    .run(otherBusiness, 'Other', 'other2@test.local', require('../src/auth').hashPassword('otherpass123'), 'owner');

  const second = require('./helpers').makeClient(context.shop.base);
  await second.post('/api/auth/login', { email: 'other2@test.local', password: 'otherpass123' });
  const response = await second.post('/api/watches/' + context.watchId + '/capture', { price: '1.00' });
  assert.equal(response.status, 404);
  assert.equal(response.body.error.code, 'watch_not_found');
});
