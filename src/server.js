'use strict';
const path = require('node:path');
const { open } = require('./db');
const { createApp } = require('./app');

const file = process.env.RATEPULSE_DB || path.join(__dirname, '..', 'data', 'ratepulse.db');
const db = open(file);
const app = createApp({ db: db, version: '0.1.0' });
const port = Number(process.env.PORT || 3000);

const server = app.listen(port, function () {
  console.log('RatePulse listening on http://localhost:' + port);
});

function shutdown() {
  server.close(function () {
    try { db.close(); } catch (error) { /* already closed */ }
    process.exit(0);
  });
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

module.exports = { app: app, db: db, server: server };
