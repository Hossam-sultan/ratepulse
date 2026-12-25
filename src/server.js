'use strict';
const path = require('node:path');
const { open } = require('./db');
const { createApp } = require('./app');
const { startScheduler } = require('./checker');

const file = process.env.RATEPULSE_DB || path.join(__dirname, '..', 'data', 'ratepulse.db');
const db = open(file);
const app = createApp({ db: db, version: '0.1.0' });
const port = Number(process.env.PORT || 3000);

const server = app.listen(port, function () {
  console.log('RatePulse listening on http://localhost:' + port);
});

// The scheduled checker is off unless an interval is set, so a fresh install never fetches anything
// until the owner asks for it.
const everyMinutes = Number(process.env.RATEPULSE_CHECK_MINUTES || 0);
if (everyMinutes > 0) {
  startScheduler(db, {
    everyMinutes: everyMinutes,
    onRun: function (results) { console.log('checker pass:', results.length, 'watches'); },
    onError: function (error) { console.error('checker failed:', error.message); },
  });
  console.log('checker every', everyMinutes, 'minutes');
}

function shutdown() {
  server.close(function () {
    try { db.close(); } catch (error) { /* already closed */ }
    process.exit(0);
  });
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

module.exports = { app: app, db: db, server: server };
