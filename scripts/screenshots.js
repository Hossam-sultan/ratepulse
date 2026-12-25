'use strict';
// Renders the real screens against a freshly seeded shop and saves them as PNGs, so what is checked
// is exactly what the seeded demo shows.
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { chromium } = require('playwright');
const { open } = require('../src/db');
const { createApp } = require('../src/app');
const { seed } = require('./seed');

const OUT = process.env.SHOTS_DIR || path.join(os.tmpdir(), 'ratepulse-shots');

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(os.tmpdir(), 'ratepulse-shots-' + Date.now() + '.db');
  const db = open(file);
  seed(db);
  const app = createApp({ db: db });
  const server = app.listen(0);
  await new Promise(function (resolve) { server.once('listening', resolve); });
  const base = 'http://127.0.0.1:' + server.address().port;
  // The checker resolves the sample pages against this port, so the seeded watch URLs work here too.
  process.env.PORT = String(server.address().port);

  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on('pageerror', function (error) { errors.push(error.message); });
  page.on('console', function (message) { if (message.type() === 'error') errors.push(message.text()); });

  await page.goto(base, { waitUntil: 'networkidle' });
  await page.fill('input[name="email"]', 'owner@ratepulse.local');
  await page.fill('input[name="password"]', 'demo12345');
  await page.click('button[type="submit"]');
  await page.waitForSelector('text=وسيط السوق', { timeout: 10000 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT, '01-dashboard-ar.png'), fullPage: true });

  await page.click('a[href="#/products"]');
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT, '02-products-ar.png'), fullPage: true });

  await page.click('a[href="#/watches"]');
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT, '03-watches-ar.png'), fullPage: true });

  await page.click('#check-now');
  await page.waitForTimeout(2500);
  await page.screenshot({ path: path.join(OUT, '09-after-check-ar.png'), fullPage: true });
  await page.click('a[href="#/dashboard"]');
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(OUT, '10-dashboard-after-check-ar.png'), fullPage: true });

  await page.click('a[href="#/alerts"]');
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT, '04-alerts-ar.png'), fullPage: true });

  await page.click('a[href="#/settings"]');
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, '07-settings-ar.png'), fullPage: true });

  await page.click('a[href="#/watches"]');
  await page.waitForTimeout(400);
  await page.click('[data-history]');
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(OUT, '08-history-ar.png'), fullPage: true });

  await page.click('#lang-toggle');
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, '05-alerts-en.png'), fullPage: true });
  await page.click('a[href="#/dashboard"]');
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT, '06-dashboard-en.png'), fullPage: true });

  await browser.close();
  await new Promise(function (resolve) { server.close(resolve); });
  db.close();
  fs.rmSync(file, { force: true });
  console.log(JSON.stringify({ out: OUT, errors: errors }, null, 2));
}

main().catch(function (error) {
  console.error(error);
  process.exit(1);
});
