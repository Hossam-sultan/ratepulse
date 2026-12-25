'use strict';
const { open } = require('../src/db');
const { createApp } = require('../src/app');
const { hashPassword } = require('../src/auth');

// A fresh in-memory shop per test file, served on an ephemeral port, so tests never share state.
async function startShop(options) {
  const opts = options || {};
  const db = open(':memory:');
  const business = db.prepare('INSERT INTO businesses (name, currency) VALUES (?,?)').run('متجر الاختبار', 'EGP').lastInsertRowid;
  const owner = db.prepare('INSERT INTO users (business_id, name, email, password_hash, role) VALUES (?,?,?,?,?)')
    .run(business, 'Owner', 'owner@test.local', hashPassword('ownerpass123'), 'owner').lastInsertRowid;
  let other = null;
  if (opts.withSecondShop) {
    const otherBusiness = db.prepare('INSERT INTO businesses (name) VALUES (?)').run('متجر تاني').lastInsertRowid;
    other = { businessId: otherBusiness, userId: db.prepare('INSERT INTO users (business_id, name, email, password_hash, role) VALUES (?,?,?,?,?)')
      .run(otherBusiness, 'Other', 'other@test.local', hashPassword('otherpass123'), 'owner').lastInsertRowid };
  }
  const app = createApp({ db: db });
  const server = app.listen(0);
  await new Promise(function (resolve) { server.once('listening', resolve); });
  const port = server.address().port;
  const base = 'http://127.0.0.1:' + port;

  const client = makeClient(base);
  return {
    db: db,
    base: base,
    businessId: business,
    ownerId: owner,
    other: other,
    client: client,
    async login(email, password) {
      const response = await client.post('/api/auth/login', { email: email, password: password });
      return response;
    },
    async close() {
      await new Promise(function (resolve) { server.close(resolve); });
      db.close();
    },
  };
}

function makeClient(base) {
  let cookie = null;
  async function request(method, path, body) {
    const headers = { 'Content-Type': 'application/json' };
    if (cookie) headers.Cookie = cookie;
    const response = await fetch(base + path, {
      method: method,
      headers: headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const setCookie = response.headers.get('set-cookie');
    if (setCookie) cookie = setCookie.split(';')[0];
    const text = await response.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch (error) { json = null; }
    return { status: response.status, body: json, text: text };
  }
  return {
    get: function (path) { return request('GET', path); },
    post: function (path, body) { return request('POST', path, body); },
    patch: function (path, body) { return request('PATCH', path, body); },
    get cookie() { return cookie; },
    set cookie(value) { cookie = value; },
  };
}

async function addProduct(client, overrides) {
  const body = Object.assign({ sku: 'SKU-1', name: 'Product', cost: '10.00', price: '20.00' }, overrides || {});
  return client.post('/api/products', body);
}

module.exports = { startShop, makeClient, addProduct };
