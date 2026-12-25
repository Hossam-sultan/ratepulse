# RatePulse

A competitor price watch for small online shops. You list your products and the competitor pages to
watch; RatePulse keeps the price history, raises an alert the moment a rival moves, and shows what
each move does to your own margin and to where you sit against the market.

Arabic and English, right to left by default. One command to run, one database file to back up, no
per-user fee and nothing held back behind a higher tier.

## What it does

- **Products** with cost, price, margin and an Arabic name beside the English one.
- **Competitors** as named sources, each with its own site.
- **Watches**: a product watched at a competitor's page, with the URL kept so a checker knows where to look.
- **Captures**: every check is stored with its price, status and time. Nothing is overwritten.
- **The checker**: reads each watched page, pulls the price out of JSON-LD, a meta tag or the visible
  price, and records it through the same path the interface uses. A page with no readable price is
  marked unreadable and a page that cannot be reached is marked unreachable, so a failed check never
  becomes a fake price. Runs on an interval when `RATEPULSE_CHECK_MINUTES` is set, or on demand from
  the watches screen.
- **CSV export**: every stored capture, and one watch's history, as a CSV with a UTF-8 mark so Excel
  opens the Arabic names correctly.
- **Alerts**: a price change carries the old price, the new price and the size of the move. A rival
  running out of stock raises one alert, not one per check. A repeat of the same price raises nothing.
- **Dashboard**: products watched, how many you are cheaper than, how many dearer, stock-outs, unread
  alerts, and a per-product line with your price, the market median, the difference, your margin and
  your undercut percentage. Every figure is computed from the stored captures, never estimated.
- **Price over time**: a sparkline and the raw captures behind it for any watch.
- **Settings and people**: shop name, language and check interval, plus users with roles and an
  active switch. The last active owner cannot be demoted or switched off.

## Roles

| Role | Read | Write (products, competitors, watches, captures) | Users | Settings |
| --- | --- | --- | --- | --- |
| owner | yes | yes | yes | yes |
| manager | yes | yes | no | no |
| viewer | yes | no | no | no |

Every shop's data is scoped by its own business id. A valid id from another shop answers 404, never
another shop's row.

## Run it

```bash
npm install
node scripts/seed.js          # optional: a synthetic shop to look at
npm start                     # http://localhost:3000
```

Environment:

| Name | Default | Meaning |
| --- | --- | --- |
| `PORT` | 3000 | HTTP port |
| `RATEPULSE_DB` | `data/ratepulse.db` | SQLite file |
| `NODE_ENV` | unset | set to `production` to mark the session cookie Secure |
| `RATEPULSE_CHECK_MINUTES` | 0 (off) | how often the checker reads the watched pages |
| `RATEPULSE_BASE_URL` | `http://127.0.0.1:$PORT` | address used for sample pages given as a path |

The seeded shop signs in as `owner@ratepulse.local` / `demo12345` (owner) or
`manager@ratepulse.local` / `demo12345` (manager). The data is made up sample data.

## Tests

```bash
npm test
```

The suite covers the password hash, role permissions, money conversion, the median, login and
lockout, session handling, per-shop isolation, product rules, watch rules, capture and alert rules,
and the dashboard arithmetic. See `TEST_PLAN.md` for the case list and what each case protects.

## Money

Amounts are stored as whole piastres (integers) and converted at the edge, so no rounding drift
accumulates in a price history. A value with more than two decimals is refused rather than rounded.

## Backup and restore

Everything is in one SQLite file. Stop the app, copy `data/ratepulse.db` (and its `-wal` file if
present) somewhere safe, and to restore put it back at the same path and start again. No external
service is involved.

## Layout

```
src/db.js        schema and connection
src/auth.js      password hashing, sessions, roles
src/util.js      money, median, percent
src/app.js       HTTP routes
src/capture.js   recording a capture and raising the alert (shared by route and checker)
src/checker.js   reading a page, extracting the price, the scheduled pass
src/server.js    entry point
scripts/seed.js  synthetic shop
scripts/screenshots.js  renders the real screens to PNGs against a seeded shop
tests/           test suite
COMPETITORS.md   the competitor study this product was built against
COMPARISON.md    what we build, what we leave out, and why
TEST_PLAN.md     every test case and the risk it covers
```
