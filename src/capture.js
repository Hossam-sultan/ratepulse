'use strict';
// Recording a capture is shared by the HTTP route and the scheduled checker, so both behave the same:
// every capture is kept, and a change against the previous price raises exactly one alert.

function recordCapture(db, watch, options) {
  const opts = options || {};
  const price = opts.price === undefined ? null : opts.price;
  const status = opts.status || 'ok';
  const source = opts.source || 'manual';
  const at = opts.at || new Date().toISOString();

  return db.transaction(function () {
    let alert = null;
    if (price !== null && price !== undefined) {
      db.prepare('INSERT INTO price_history (business_id, watch_id, price, status, source, captured_at) VALUES (?,?,?,?,?,?)')
        .run(watch.business_id, watch.id, price, status, source, at);
      if (watch.last_price !== null && watch.last_price !== undefined && watch.last_price !== price) {
        const info = db.prepare('INSERT INTO alerts (business_id, kind, severity, watch_id, params, created_at) VALUES (?,?,?,?,?,?)')
          .run(watch.business_id, 'price_change', price < watch.last_price ? 'urgent' : 'info', watch.id,
            JSON.stringify({ from: watch.last_price, to: price, delta: price - watch.last_price }), at);
        alert = { id: info.lastInsertRowid, kind: 'price_change', from: watch.last_price, to: price };
      }
    } else if (status === 'out_of_stock' && watch.last_status !== 'out_of_stock') {
      const info = db.prepare('INSERT INTO alerts (business_id, kind, severity, watch_id, params, created_at) VALUES (?,?,?,?,?,?)')
        .run(watch.business_id, 'out_of_stock', 'urgent', watch.id, '{}', at);
      alert = { id: info.lastInsertRowid, kind: 'out_of_stock' };
    }
    db.prepare('UPDATE watches SET last_price = COALESCE(?, last_price), last_seen_at = ?, last_status = ? WHERE id = ?')
      .run(price === undefined ? null : price, at, status, watch.id);
    return { alert: alert, at: at, price: price, status: status };
  })();
}

module.exports = { recordCapture };
