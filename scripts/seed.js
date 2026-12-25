'use strict';
// Seeds a synthetic shop so the app has something to show. Every figure here is made up sample data,
// never a real shop's numbers.
const path = require('node:path');
const { open } = require('../src/db');
const { hashPassword } = require('../src/auth');

const PRODUCTS = [
  { sku: 'BP-24', name: 'Commuter Backpack 24L', nameAr: 'شنطة ظهر 24 لتر', cost: 62000, price: 89900 },
  { sku: 'BUD-01', name: 'Wireless Earbuds', nameAr: 'سماعات بلوتوث', cost: 41000, price: 64900 },
  { sku: 'MAT-06', name: 'Yoga Mat Pro', nameAr: 'سجادة رياضة', cost: 18000, price: 29500 },
  { sku: 'MUG-02', name: 'Thermal Mug 350ml', nameAr: 'كوب حراري', cost: 9500, price: 17900 },
  { sku: 'LMP-03', name: 'Desk Lamp', nameAr: 'لمبة مكتب', cost: 24000, price: 39900 },
  { sku: 'CHR-08', name: 'Laptop Stand', nameAr: 'حامل لابتوب', cost: 15500, price: 24900 },
];

const COMPETITORS = [
  { name: 'Pack Supply', site: 'packsupply.example' },
  { name: 'Trail Goods', site: 'trailgoods.example' },
  { name: 'City Packs', site: 'citypacks.example' },
  { name: 'Cairo Market', site: 'cairomarket.example' },
];

function seed(db) {
  return db.transaction(function () {
    const business = db.prepare('INSERT INTO businesses (name, currency, lang) VALUES (?,?,?)')
      .run('متجر العينة', 'EGP', 'ar').lastInsertRowid;
    db.prepare('INSERT INTO users (business_id, name, email, password_hash, role) VALUES (?,?,?,?,?)')
      .run(business, 'صاحب المتجر', 'owner@ratepulse.local', hashPassword('demo12345'), 'owner');
    db.prepare('INSERT INTO users (business_id, name, email, password_hash, role) VALUES (?,?,?,?,?)')
      .run(business, 'مشرف', 'manager@ratepulse.local', hashPassword('demo12345'), 'manager');

    const productIds = PRODUCTS.map(function (product) {
      return db.prepare('INSERT INTO products (business_id, sku, name, name_ar, cost, price) VALUES (?,?,?,?,?,?)')
        .run(business, product.sku, product.name, product.nameAr, product.cost, product.price).lastInsertRowid;
    });
    const competitorIds = COMPETITORS.map(function (competitor) {
      return db.prepare('INSERT INTO competitors (business_id, name, site) VALUES (?,?,?)')
        .run(business, competitor.name, competitor.site).lastInsertRowid;
    });

    // A deterministic walk so the sample data is the same every time it is seeded.
    let counter = 7;
    function next(step) {
      counter = (counter * 31 + 17) % 101;
      return Math.round((counter - 50) * step);
    }

    productIds.forEach(function (productId, productIndex) {
      const product = PRODUCTS[productIndex];
      competitorIds.forEach(function (competitorId, competitorIndex) {
        if ((productIndex + competitorIndex) % 5 === 4) return;
        // The sample competitor pages are served by this app, so "check now" really fetches a page.
        const watch = db.prepare('INSERT INTO watches (business_id, product_id, competitor_id, url) VALUES (?,?,?,?)')
          .run(business, productId, competitorId, '/demo/' + COMPETITORS[competitorIndex].site + '/' + product.sku)
          .lastInsertRowid;
        // Rivals sit inside a believable band around our own price: never more than 20% either way,
        // and a move never jumps more than 2% in a day.
        const floor = Math.round(product.price * 0.8);
        const ceiling = Math.round(product.price * 1.2);
        let price = Math.min(ceiling, Math.max(floor, product.price + next(Math.round(product.price * 0.08))));
        for (let day = 30; day >= 0; day -= 1) {
          if (day % 6 === 0) {
            const step = next(Math.round(product.price * 0.02));
            price = Math.min(ceiling, Math.max(floor, price + step));
          }
          const capturedAt = new Date(Date.now() - day * 86400000).toISOString();
          db.prepare('INSERT INTO price_history (business_id, watch_id, price, source, captured_at) VALUES (?,?,?,?,?)')
            .run(business, watch, price, 'seed', capturedAt);
          if (day === 0) {
            db.prepare('UPDATE watches SET last_price = ?, last_seen_at = ?, last_status = ? WHERE id = ?')
              .run(price, capturedAt, 'ok', watch);
          }
        }
      });
    });

    // Two changes in the last day so the alert centre is not empty.
    const firstWatch = db.prepare('SELECT * FROM watches ORDER BY id LIMIT 1').get();
    db.prepare('INSERT INTO alerts (business_id, kind, severity, watch_id, params) VALUES (?,?,?,?,?)')
      .run(business, 'price_change', 'urgent', firstWatch.id, JSON.stringify({ from: firstWatch.last_price + 2000, to: firstWatch.last_price, delta: -2000 }));
    const secondWatch = db.prepare('SELECT * FROM watches ORDER BY id LIMIT 1 OFFSET 3').get();
    db.prepare('INSERT INTO alerts (business_id, kind, severity, watch_id, params) VALUES (?,?,?,?,?)')
      .run(business, 'price_change', 'info', secondWatch.id, JSON.stringify({ from: secondWatch.last_price - 1500, to: secondWatch.last_price, delta: 1500 }));

    return business;
  })();
}

if (require.main === module) {
  const file = process.env.RATEPULSE_DB || path.join(__dirname, '..', 'data', 'ratepulse.db');
  const db = open(file);
  const business = seed(db);
  const counts = {
    products: db.prepare('SELECT COUNT(*) AS c FROM products WHERE business_id = ?').get(business).c,
    competitors: db.prepare('SELECT COUNT(*) AS c FROM competitors WHERE business_id = ?').get(business).c,
    watches: db.prepare('SELECT COUNT(*) AS c FROM watches WHERE business_id = ?').get(business).c,
    prices: db.prepare('SELECT COUNT(*) AS c FROM price_history WHERE business_id = ?').get(business).c,
  };
  console.log('seeded business', business, counts);
}

module.exports = { seed, PRODUCTS, COMPETITORS };
