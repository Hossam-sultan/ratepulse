'use strict';
// The scheduled checker. It reads a competitor page, pulls the price out of it, and records the
// capture through the same path the interface uses. Nothing here guesses: when a page carries no
// price the watch is marked unreadable instead of storing a number that is not there.
const { recordCapture } = require('./capture');

const MAX_BYTES = 2 * 1024 * 1024;
const TIMEOUT_MS = 15000;

const OUT_OF_STOCK = [
  /out\s*of\s*stock/i,
  /sold\s*out/i,
  /unavailable/i,
  /غير\s*متوفر/,
  /نفد\s*المخزون/,
  /خلص\s*من\s*المخزون/,
];

// Price extraction, in order of trust: structured data, then meta tags, then the visible price.
function extractPrice(html, currency) {
  if (typeof html !== 'string' || !html) return null;
  const text = html.replace(/\u00a0/g, ' ');

  // 1. JSON-LD offers, which shops publish for search engines.
  const scripts = text.match(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi) || [];
  for (const script of scripts) {
    const body = script.replace(/^[\s\S]*?>/, '').replace(/<\/script>$/i, '');
    const matches = body.match(/"price"\s*:\s*"?([0-9][0-9,]*(?:\.[0-9]{1,2})?)"?/gi) || [];
    for (const match of matches) {
      const value = match.replace(/^"price"\s*:\s*"?/i, '').replace(/"/g, '').replace(/,/g, '');
      const piastres = Math.round(Number(value) * 100);
      if (Number.isFinite(piastres) && piastres > 0) return piastres;
    }
  }

  // 2. Meta tags a shop sets for sharing and shopping feeds.
  const metaPatterns = [
    /<meta[^>]+itemprop=["']price["'][^>]+content=["']([0-9]+(?:\.[0-9]{1,2})?)["']/i,
    /<meta[^>]+content=["']([0-9]+(?:\.[0-9]{1,2})?)["'][^>]+itemprop=["']price["']/i,
    /<meta[^>]+property=["'](?:og|product):price:amount["'][^>]+content=["']([0-9]+(?:\.[0-9]{1,2})?)["']/i,
  ];
  for (const pattern of metaPatterns) {
    const match = text.match(pattern);
    if (match) {
      const piastres = Math.round(Number(match[1]) * 100);
      if (Number.isFinite(piastres) && piastres > 0) return piastres;
    }
  }

  // 3. The visible price next to a currency marker, with or without a thousands separator.
  const symbols = currency === 'EGP' ? 'EGP|ج\\.?م|LE' : 'EGP|USD|EUR|ج\\.?م|LE|\\$|€';
  const visible = new RegExp('(?:' + symbols + ')\\s*([0-9][0-9,]*\\.[0-9]{2}|[0-9][0-9,]*)', 'i');
  const visibleFirst = new RegExp('([0-9][0-9,]*\\.[0-9]{2}|[0-9][0-9,]*)\\s*(?:' + symbols + ')', 'i');
  const match = text.match(visible) || text.match(visibleFirst);
  if (match) {
    const piastres = Math.round(Number(match[1].replace(/,/g, '')) * 100);
    if (Number.isFinite(piastres) && piastres > 0) return piastres;
  }
  return null;
}

function looksOutOfStock(html) {
  if (typeof html !== 'string') return false;
  return OUT_OF_STOCK.some(function (pattern) { return pattern.test(html); });
}

async function fetchPage(url, options) {
  const opts = options || {};
  const fetchImpl = opts.fetchImpl || fetch;
  // A sample page can be given as a path, which is resolved against this app's own address so the
  // seeded demo can be checked end to end without reaching anyone else's site.
  const target = url.charAt(0) === '/'
    ? (opts.baseUrl || process.env.RATEPULSE_BASE_URL || 'http://127.0.0.1:' + (process.env.PORT || 3000)) + url
    : url;
  const controller = new AbortController();
  const timer = setTimeout(function () { controller.abort(); }, opts.timeoutMs || TIMEOUT_MS);
  try {
    const response = await fetchImpl(target, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': opts.userAgent || 'RatePulse/0.1 (+price watch; contact the shop that added this URL)',
        Accept: 'text/html,application/xhtml+xml',
      },
    });
    if (!response.ok) return { ok: false, status: 'unreachable', httpStatus: response.status };
    const text = await response.text();
    return { ok: true, html: text.slice(0, MAX_BYTES) };
  } catch (error) {
    return { ok: false, status: 'unreachable', error: String(error.message || error) };
  } finally {
    clearTimeout(timer);
  }
}

// One pass over the watches that have a URL. Results are returned so a caller can report them, and
// each result records what happened, including a page that could not be read.
async function runChecks(db, options) {
  const opts = options || {};
  const fetchImpl = opts.fetchImpl || fetch;
  const limit = opts.limit || 100;
  const rows = db.prepare(
    'SELECT w.*, p.name AS product_name, c.name AS competitor_name FROM watches w ' +
    'JOIN products p ON p.id = w.product_id JOIN competitors c ON c.id = w.competitor_id ' +
    "WHERE w.active = 1 AND w.url <> '' ORDER BY COALESCE(w.last_seen_at, '') ASC LIMIT ?"
  ).all(limit);

  const results = [];
  for (const watch of rows) {
    const page = await fetchPage(watch.url, { fetchImpl: fetchImpl, timeoutMs: opts.timeoutMs, userAgent: opts.userAgent });
    if (!page.ok) {
      db.prepare('UPDATE watches SET last_status = ? WHERE id = ?').run('unreachable', watch.id);
      results.push({ watchId: watch.id, status: 'unreachable' });
      continue;
    }
    if (looksOutOfStock(page.html)) {
      recordCapture(db, watch, { price: null, status: 'out_of_stock', source: 'checker' });
      results.push({ watchId: watch.id, status: 'out_of_stock' });
      continue;
    }
    const price = extractPrice(page.html, opts.currency || 'EGP');
    if (price === null) {
      db.prepare('UPDATE watches SET last_status = ? WHERE id = ?').run('unreadable', watch.id);
      results.push({ watchId: watch.id, status: 'unreadable' });
      continue;
    }
    const capture = recordCapture(db, watch, { price: price, status: 'ok', source: 'checker' });
    results.push({ watchId: watch.id, status: 'ok', price: price, alert: capture.alert });
  }
  return results;
}

function startScheduler(db, options) {
  const opts = options || {};
  const everyMinutes = opts.everyMinutes || 60;
  let running = false;
  const timer = setInterval(async function () {
    if (running) return;
    running = true;
    try {
      const results = await runChecks(db, opts);
      if (opts.onRun) opts.onRun(results);
    } catch (error) {
      if (opts.onError) opts.onError(error);
    } finally {
      running = false;
    }
  }, everyMinutes * 60000);
  if (timer.unref) timer.unref();
  return timer;
}

module.exports = { extractPrice, looksOutOfStock, fetchPage, runChecks, startScheduler, OUT_OF_STOCK };
