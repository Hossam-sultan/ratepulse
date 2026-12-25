'use strict';
const express = require('express');
const path = require('node:path');
const { fail, str, isEmail, toPiastres, fromPiastres, median, percent } = require('./util');
const { can, verifyPassword, DUMMY_HASH, startSession, sessionUser, endSession, hashPassword } = require('./auth');
const { recordCapture } = require('./capture');
const { runChecks } = require('./checker');

const MAX_FAILS = 8;
const LOCK_MINUTES = 15;
const COOKIE = 'rp_session';

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  header.split(';').forEach(function (part) {
    const index = part.indexOf('=');
    if (index < 0) return;
    out[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim());
  });
  return out;
}

function createApp(ctx) {
  const db = ctx.db;
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(function (req, res, next) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    next();
  });
  app.use(express.json({ limit: '200kb' }));
  app.use(express.static(path.join(__dirname, '..', 'public')));

  app.use(function (req, res, next) {
    const cookies = parseCookies(req.headers.cookie);
    req.sessionToken = cookies[COOKIE] || null;
    req.user = sessionUser(db, req.sessionToken);
    next();
  });

  function requireAuth(req, res, next) {
    if (!req.user) return fail(res, 'unauthorized', {}, 401);
    next();
  }

  function requirePermission(permission) {
    return function (req, res, next) {
      if (!req.user) return fail(res, 'unauthorized', {}, 401);
      if (!can(req.user.role, permission)) return fail(res, 'forbidden', { permission: permission }, 403);
      next();
    };
  }

  function userPayload(user) {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      lang: user.lang,
      businessId: user.business_id,
      businessName: user.business_name,
      currency: user.currency,
      permissions: ['read', 'write', 'settings', 'users', 'admin'].filter(function (p) { return can(user.role, p); }),
    };
  }

  function setCookie(res, token, expires) {
    const parts = [
      COOKIE + '=' + encodeURIComponent(token),
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      'Expires=' + new Date(expires).toUTCString(),
    ];
    if (process.env.NODE_ENV === 'production') parts.push('Secure');
    res.setHeader('Set-Cookie', parts.join('; '));
  }

  function clearCookie(res) {
    res.setHeader('Set-Cookie', COOKIE + '=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
  }

  app.post('/api/auth/login', function (req, res) {
    const identifier = str(req.body && (req.body.email || req.body.identifier), 160).toLowerCase();
    const password = req.body && typeof req.body.password === 'string' ? req.body.password : '';
    if (!identifier || !password) return fail(res, 'credentials_required');
    const row = db.prepare(
      'SELECT u.*, b.name AS business_name, b.currency, b.tz ' +
      'FROM users u JOIN businesses b ON b.id = u.business_id WHERE lower(u.email) = ?'
    ).get(identifier);
    if (!row) {
      verifyPassword(password, DUMMY_HASH);
      return fail(res, 'bad_credentials', {}, 401);
    }
    if (!row.active) return fail(res, 'account_disabled', {}, 403);
    if (row.locked_until && Date.parse(row.locked_until) > Date.now()) {
      return fail(res, 'account_locked', { minutes: LOCK_MINUTES }, 423);
    }
    if (!verifyPassword(password, row.password_hash)) {
      const fails = row.failed_logins + 1;
      const locked = fails >= MAX_FAILS ? new Date(Date.now() + LOCK_MINUTES * 60000).toISOString() : null;
      db.prepare('UPDATE users SET failed_logins = ?, locked_until = ? WHERE id = ?')
        .run(locked ? 0 : fails, locked, row.id);
      return fail(res, 'bad_credentials', {}, 401);
    }
    db.prepare('UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ?').run(row.id);
    const session = startSession(db, row.id);
    setCookie(res, session.token, session.expires);
    res.json({ user: userPayload(row) });
  });

  app.post('/api/auth/logout', function (req, res) {
    endSession(db, req.sessionToken);
    clearCookie(res);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, function (req, res) {
    res.json({ user: userPayload(req.user) });
  });

  // Products -----------------------------------------------------------------
  app.get('/api/products', requireAuth, function (req, res) {
    const rows = db.prepare(
      'SELECT p.*, (SELECT COUNT(*) FROM watches w WHERE w.product_id = p.id AND w.active = 1) AS watch_count ' +
      'FROM products p WHERE p.business_id = ? ORDER BY p.name'
    ).all(req.user.business_id);
    res.json({ products: rows.map(shapeProduct) });
  });

  app.post('/api/products', requirePermission('write'), function (req, res) {
    const sku = str(req.body && req.body.sku, 60);
    const name = str(req.body && req.body.name, 160);
    const nameAr = str(req.body && req.body.name_ar, 160);
    const cost = toPiastres(req.body && req.body.cost);
    const price = toPiastres(req.body && req.body.price);
    if (!sku) return fail(res, 'sku_required', { field: 'sku' });
    if (!name) return fail(res, 'name_required', { field: 'name' });
    if (cost === null || cost < 0) return fail(res, 'cost_invalid', { field: 'cost' });
    if (price === null || price < 0) return fail(res, 'price_invalid', { field: 'price' });
    if (db.prepare('SELECT 1 FROM products WHERE business_id = ? AND sku = ?').get(req.user.business_id, sku)) {
      return fail(res, 'sku_taken', { field: 'sku' }, 409);
    }
    const info = db.prepare('INSERT INTO products (business_id, sku, name, name_ar, cost, price) VALUES (?,?,?,?,?,?)')
      .run(req.user.business_id, sku, name, nameAr, cost, price);
    const row = db.prepare('SELECT * FROM products WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json({ product: shapeProduct(row) });
  });

  app.patch('/api/products/:id', requirePermission('write'), function (req, res) {
    const row = db.prepare('SELECT * FROM products WHERE id = ? AND business_id = ?')
      .get(Number(req.params.id), req.user.business_id);
    if (!row) return fail(res, 'product_not_found', {}, 404);
    const name = req.body && req.body.name !== undefined ? str(req.body.name, 160) : row.name;
    const nameAr = req.body && req.body.name_ar !== undefined ? str(req.body.name_ar, 160) : row.name_ar;
    const cost = req.body && req.body.cost !== undefined ? toPiastres(req.body.cost) : row.cost;
    const price = req.body && req.body.price !== undefined ? toPiastres(req.body.price) : row.price;
    if (cost === null || cost < 0) return fail(res, 'cost_invalid', { field: 'cost' });
    if (price === null || price < 0) return fail(res, 'price_invalid', { field: 'price' });
    db.prepare('UPDATE products SET name = ?, name_ar = ?, cost = ?, price = ? WHERE id = ?')
      .run(name, nameAr, cost, price, row.id);
    res.json({ product: shapeProduct(db.prepare('SELECT * FROM products WHERE id = ?').get(row.id)) });
  });

  // Competitors --------------------------------------------------------------
  app.get('/api/competitors', requireAuth, function (req, res) {
    const rows = db.prepare('SELECT * FROM competitors WHERE business_id = ? ORDER BY name').all(req.user.business_id);
    res.json({ competitors: rows });
  });

  app.post('/api/competitors', requirePermission('write'), function (req, res) {
    const name = str(req.body && req.body.name, 120);
    const site = str(req.body && req.body.site, 200);
    if (!name) return fail(res, 'name_required', { field: 'name' });
    const info = db.prepare('INSERT INTO competitors (business_id, name, site) VALUES (?,?,?)')
      .run(req.user.business_id, name, site);
    res.status(201).json({ competitor: db.prepare('SELECT * FROM competitors WHERE id = ?').get(info.lastInsertRowid) });
  });

  // Watches ------------------------------------------------------------------
  app.get('/api/watches', requireAuth, function (req, res) {
    const rows = db.prepare(
      'SELECT w.*, p.name AS product_name, p.name_ar AS product_name_ar, p.price AS our_price, p.cost AS our_cost, ' +
      'c.name AS competitor_name FROM watches w ' +
      'JOIN products p ON p.id = w.product_id JOIN competitors c ON c.id = w.competitor_id ' +
      'WHERE w.business_id = ? ORDER BY p.name, c.name'
    ).all(req.user.business_id);
    res.json({ watches: rows.map(shapeWatch) });
  });

  app.post('/api/watches', requirePermission('write'), function (req, res) {
    const productId = Number(req.body && req.body.product_id);
    const competitorId = Number(req.body && req.body.competitor_id);
    const url = str(req.body && req.body.url, 400);
    const product = db.prepare('SELECT id FROM products WHERE id = ? AND business_id = ?').get(productId, req.user.business_id);
    if (!product) return fail(res, 'product_not_found', {}, 404);
    const competitor = db.prepare('SELECT id FROM competitors WHERE id = ? AND business_id = ?').get(competitorId, req.user.business_id);
    if (!competitor) return fail(res, 'competitor_not_found', {}, 404);
    const existing = db.prepare('SELECT * FROM watches WHERE product_id = ? AND competitor_id = ?').get(productId, competitorId);
    if (existing) return fail(res, 'watch_exists', {}, 409);
    const info = db.prepare('INSERT INTO watches (business_id, product_id, competitor_id, url) VALUES (?,?,?,?)')
      .run(req.user.business_id, productId, competitorId, url);
    res.status(201).json({ watch: { id: info.lastInsertRowid } });
  });

  // A capture records what a competitor is charging right now. Every capture is kept, and a change
  // against the last capture raises an alert with the old price, the new price and the size of the move.
  app.post('/api/watches/:id/capture', requirePermission('write'), function (req, res) {
    const watch = db.prepare('SELECT * FROM watches WHERE id = ? AND business_id = ?')
      .get(Number(req.params.id), req.user.business_id);
    if (!watch) return fail(res, 'watch_not_found', {}, 404);
    const price = toPiastres(req.body && req.body.price);
    const status = str(req.body && req.body.status, 20) || 'ok';
    if (price === null && status !== 'out_of_stock') return fail(res, 'price_invalid', { field: 'price' });
    const source = str(req.body && req.body.source, 20) || 'manual';
    const result = recordCapture(db, watch, { price: price, status: status, source: source });
    res.json({ captured: { price: fromPiastres(price), status: status, at: result.at }, alert: result.alert });
  });

  app.get('/api/watches/:id/history', requireAuth, function (req, res) {
    const watch = db.prepare('SELECT id FROM watches WHERE id = ? AND business_id = ?')
      .get(Number(req.params.id), req.user.business_id);
    if (!watch) return fail(res, 'watch_not_found', {}, 404);
    const rows = db.prepare('SELECT price, status, source, captured_at FROM price_history WHERE watch_id = ? ORDER BY captured_at DESC LIMIT 200')
      .all(watch.id);
    res.json({ history: rows.map(function (r) {
      return { price: fromPiastres(r.price), status: r.status, source: r.source, at: r.captured_at };
    }) });
  });

  // Dashboard ----------------------------------------------------------------
  app.get('/api/dashboard', requireAuth, function (req, res) {
    const rows = db.prepare(
      'SELECT w.id, w.last_price, w.last_seen_at, w.last_status, p.name AS product_name, p.price AS our_price, ' +
      'p.cost AS our_cost, c.name AS competitor_name FROM watches w ' +
      'JOIN products p ON p.id = w.product_id JOIN competitors c ON c.id = w.competitor_id ' +
      'WHERE w.business_id = ? AND w.active = 1'
    ).all(req.user.business_id);

    const byProduct = new Map();
    rows.forEach(function (row) {
      if (!byProduct.has(row.product_name)) {
        byProduct.set(row.product_name, { name: row.product_name, ourPrice: row.our_price, cost: row.our_cost, rivalPrices: [] });
      }
      if (row.last_price !== null) byProduct.get(row.product_name).rivalPrices.push(row.last_price);
    });

    let below = 0;
    let above = 0;
    let outOfStock = 0;
    const positions = [];
    byProduct.forEach(function (item) {
      const marketMedian = median(item.rivalPrices);
      if (marketMedian === null) return;
      const difference = item.ourPrice - marketMedian;
      if (difference < 0) below += 1;
      else if (difference > 0) above += 1;
      positions.push({
        product: item.name,
        ourPrice: fromPiastres(item.ourPrice),
        marketMedian: fromPiastres(marketMedian),
        difference: fromPiastres(difference),
        margin: fromPiastres(item.ourPrice - item.cost),
        marginPercent: percent(item.ourPrice - item.cost, item.ourPrice),
        undercutPercent: percent(-difference, marketMedian),
      });
    });
    rows.forEach(function (row) { if (row.last_status === 'out_of_stock') outOfStock += 1; });

    const alerts = db.prepare(
      'SELECT a.*, p.name AS product_name, c.name AS competitor_name FROM alerts a ' +
      'LEFT JOIN watches w ON w.id = a.watch_id ' +
      'LEFT JOIN products p ON p.id = w.product_id LEFT JOIN competitors c ON c.id = w.competitor_id ' +
      'WHERE a.business_id = ? AND a.read_at IS NULL ORDER BY a.created_at DESC LIMIT 20'
    ).all(req.user.business_id);

    res.json({
      summary: {
        products: byProduct.size,
        watches: rows.length,
        cheaperThanMarket: below,
        dearerThanMarket: above,
        outOfStock: outOfStock,
        unreadAlerts: alerts.length,
      },
      positions: positions.sort(function (a, b) { return b.difference - a.difference; }),
      alerts: alerts.map(function (a) {
        return {
          id: a.id, kind: a.kind, severity: a.severity, params: JSON.parse(a.params), at: a.created_at,
          product: a.product_name, competitor: a.competitor_name,
        };
      }),
    });
  });

  app.get('/api/alerts', requireAuth, function (req, res) {
    const rows = db.prepare(
      'SELECT a.*, p.name AS product_name, c.name AS competitor_name FROM alerts a ' +
      'LEFT JOIN watches w ON w.id = a.watch_id ' +
      'LEFT JOIN products p ON p.id = w.product_id LEFT JOIN competitors c ON c.id = w.competitor_id ' +
      'WHERE a.business_id = ? ORDER BY a.created_at DESC LIMIT 100'
    ).all(req.user.business_id);
    res.json({ alerts: rows.map(function (a) {
      return { id: a.id, kind: a.kind, severity: a.severity, params: JSON.parse(a.params), at: a.created_at, read: !!a.read_at, product: a.product_name, competitor: a.competitor_name };
    }) });
  });

  app.post('/api/alerts/:id/read', requirePermission('write'), function (req, res) {
    const row = db.prepare('SELECT id FROM alerts WHERE id = ? AND business_id = ?')
      .get(Number(req.params.id), req.user.business_id);
    if (!row) return fail(res, 'alert_not_found', {}, 404);
    db.prepare("UPDATE alerts SET read_at = datetime('now') WHERE id = ?").run(row.id);
    res.json({ ok: true });
  });

  app.post('/api/users', requirePermission('users'), function (req, res) {
    const name = str(req.body && req.body.name, 120);
    const email = str(req.body && req.body.email, 160).toLowerCase();
    const password = req.body && typeof req.body.password === 'string' ? req.body.password : '';
    const role = str(req.body && req.body.role, 20) || 'viewer';
    if (!name) return fail(res, 'name_required', { field: 'name' });
    if (!isEmail(email)) return fail(res, 'email_invalid', { field: 'email' });
    if (password.length < 8) return fail(res, 'password_too_short', { field: 'password' });
    if (!['owner', 'manager', 'viewer'].includes(role)) return fail(res, 'role_invalid', { field: 'role' });
    if (db.prepare('SELECT 1 FROM users WHERE lower(email) = ?').get(email)) return fail(res, 'email_taken', { field: 'email' }, 409);
    const info = db.prepare('INSERT INTO users (business_id, name, email, password_hash, role) VALUES (?,?,?,?,?)')
      .run(req.user.business_id, name, email, hashPassword(password), role);
    res.status(201).json({ user: { id: info.lastInsertRowid, name: name, email: email, role: role } });
  });

  // Settings and people -------------------------------------------------------
  app.patch('/api/settings', requirePermission('settings'), function (req, res) {
    const name = req.body && req.body.name !== undefined ? str(req.body.name, 120) : req.user.business_name;
    const lang = req.body && req.body.lang !== undefined ? str(req.body.lang, 2) : req.user.lang;
    const checkHours = req.body && req.body.check_hours !== undefined ? Number(req.body.check_hours) : undefined;
    if (!name) return fail(res, 'name_required', { field: 'name' });
    if (!['ar', 'en'].includes(lang)) return fail(res, 'lang_invalid', { field: 'lang' });
    if (checkHours !== undefined && (!Number.isInteger(checkHours) || checkHours < 1 || checkHours > 168)) {
      return fail(res, 'check_hours_invalid', { field: 'check_hours' });
    }
    db.prepare('UPDATE businesses SET name = ?, lang = ?, check_hours = COALESCE(?, check_hours) WHERE id = ?')
      .run(name, lang, checkHours === undefined ? null : checkHours, req.user.business_id);
    const row = db.prepare('SELECT * FROM businesses WHERE id = ?').get(req.user.business_id);
    res.json({ settings: { name: row.name, lang: row.lang, checkHours: row.check_hours, currency: row.currency } });
  });

  app.get('/api/users', requirePermission('users'), function (req, res) {
    const rows = db.prepare('SELECT id, name, email, role, active, lang, created_at FROM users WHERE business_id = ? ORDER BY id')
      .all(req.user.business_id);
    res.json({ users: rows.map(function (row) {
      return { id: row.id, name: row.name, email: row.email, role: row.role, active: !!row.active, lang: row.lang, createdAt: row.created_at };
    }) });
  });

  app.patch('/api/users/:id', requirePermission('users'), function (req, res) {
    const row = db.prepare('SELECT * FROM users WHERE id = ? AND business_id = ?')
      .get(Number(req.params.id), req.user.business_id);
    if (!row) return fail(res, 'user_not_found', {}, 404);
    const role = req.body && req.body.role !== undefined ? str(req.body.role, 20) : row.role;
    const active = req.body && req.body.active !== undefined ? (req.body.active ? 1 : 0) : row.active;
    if (!['owner', 'manager', 'viewer'].includes(role)) return fail(res, 'role_invalid', { field: 'role' });
    // A shop must keep one active owner, or nobody could reach the settings again.
    if (row.role === 'owner' && (role !== 'owner' || !active)) {
      const owners = db.prepare("SELECT COUNT(*) AS count FROM users WHERE business_id = ? AND role = 'owner' AND active = 1").get(req.user.business_id).count;
      if (owners <= 1) return fail(res, 'last_owner', {}, 409);
    }
    db.prepare('UPDATE users SET role = ?, active = ? WHERE id = ?').run(role, active, row.id);
    res.json({ user: { id: row.id, role: role, active: !!active } });
  });

  // CSV export and a manual check pass ---------------------------------------
  function csvValue(value) {
    const text = value === null || value === undefined ? '' : String(value);
    return /[",\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
  }

  function sendCsv(res, filename, header, rows) {
    const body = [header.join(',')].concat(rows.map(function (row) { return row.map(csvValue).join(','); })).join('\n') + '\n';
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="' + filename + '"');
    res.send('\ufeff' + body);
  }

  app.get('/api/export/prices.csv', requireAuth, function (req, res) {
    const rows = db.prepare(
      'SELECT p.sku, p.name AS product_name, c.name AS competitor_name, h.price, h.status, h.source, h.captured_at ' +
      'FROM price_history h JOIN watches w ON w.id = h.watch_id ' +
      'JOIN products p ON p.id = w.product_id JOIN competitors c ON c.id = w.competitor_id ' +
      'WHERE h.business_id = ? ORDER BY h.captured_at DESC'
    ).all(req.user.business_id);
    sendCsv(res, 'ratepulse-prices.csv',
      ['sku', 'product', 'competitor', 'price', 'currency', 'status', 'source', 'captured_at'],
      rows.map(function (row) {
        return [row.sku, row.product_name, row.competitor_name, fromPiastres(row.price), req.user.currency, row.status, row.source, row.captured_at];
      }));
  });

  app.get('/api/watches/:id/history.csv', requireAuth, function (req, res) {
    const watch = db.prepare(
      'SELECT w.id, p.name AS product_name, c.name AS competitor_name FROM watches w ' +
      'JOIN products p ON p.id = w.product_id JOIN competitors c ON c.id = w.competitor_id ' +
      'WHERE w.id = ? AND w.business_id = ?'
    ).get(Number(req.params.id), req.user.business_id);
    if (!watch) return fail(res, 'watch_not_found', {}, 404);
    const rows = db.prepare('SELECT price, status, source, captured_at FROM price_history WHERE watch_id = ? ORDER BY captured_at DESC')
      .all(watch.id);
    sendCsv(res, 'ratepulse-watch-' + watch.id + '.csv',
      ['product', 'competitor', 'price', 'currency', 'status', 'source', 'captured_at'],
      rows.map(function (row) {
        return [watch.product_name, watch.competitor_name, fromPiastres(row.price), req.user.currency, row.status, row.source, row.captured_at];
      }));
  });

  // Runs one pass of the checker now. The scheduled pass calls the same function.
  app.post('/api/checks/run', requirePermission('write'), async function (req, res) {
    try {
      const results = await runChecks(db, { limit: 20, currency: req.user.currency });
      res.json({
        checked: results.length,
        changed: results.filter(function (item) { return item.alert; }).length,
        unreadable: results.filter(function (item) { return item.status === 'unreadable'; }).length,
        unreachable: results.filter(function (item) { return item.status === 'unreachable'; }).length,
        results: results,
      });
    } catch (error) {
      return fail(res, 'check_failed', { reason: String(error.message || error) }, 502);
    }
  });

  // A sample competitor page, served by this app so the seeded demo can be checked for real. The
  // price moves a little every day, which is what a watch is meant to notice.
  app.get('/demo/:site/:sku', function (req, res) {
    const site = String(req.params.site).replace(/[^a-z0-9-]/gi, '');
    const sku = String(req.params.sku).replace(/[^a-z0-9-]/gi, '').toUpperCase();
    const day = Math.floor(Date.now() / 86400000);
    let seed = 0;
    for (const character of site + sku) seed = (seed * 31 + character.charCodeAt(0)) % 100003;
    // The sample page prices off the shop's own price for that SKU, so a rival stays in a believable
    // band instead of drifting somewhere the shop would never trade.
    const own = db.prepare('SELECT price FROM products WHERE sku = ? ORDER BY id LIMIT 1').get(sku);
    const base = own && own.price ? own.price : 20000 + (seed % 80000);
    const swing = ((day + seed) % 9) - 4;
    const price = Math.max(1000, Math.round(base * (1 + swing * 0.025)));
    const amount = (price / 100).toFixed(2);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send('<!doctype html><html><head><meta charset="utf-8">' +
      '<title>' + sku + ' — ' + site + '</title>' +
      '<meta itemprop="price" content="' + amount + '" />' +
      '</head><body><h1>' + sku + '</h1><p>' + site + ' sample competitor page</p>' +
      '<p class="price">' + amount + ' EGP</p></body></html>');
  });

  app.get('/api/health', function (req, res) {
    res.json({ ok: true, version: ctx.version || '0.1.0' });
  });

  return app;
}

function shapeProduct(row) {
  return {
    id: row.id,
    sku: row.sku,
    name: row.name,
    nameAr: row.name_ar,
    cost: fromPiastres(row.cost),
    price: fromPiastres(row.price),
    margin: fromPiastres(row.price - row.cost),
    watchCount: row.watch_count === undefined ? undefined : row.watch_count,
  };
}

function shapeWatch(row) {
  return {
    id: row.id,
    productId: row.product_id,
    productName: row.product_name,
    productNameAr: row.product_name_ar,
    competitorId: row.competitor_id,
    competitorName: row.competitor_name,
    ourPrice: fromPiastres(row.our_price),
    ourCost: fromPiastres(row.our_cost),
    lastPrice: fromPiastres(row.last_price),
    lastSeenAt: row.last_seen_at,
    status: row.last_status,
    url: row.url,
  };
}

module.exports = { createApp, shapeProduct, shapeWatch };
