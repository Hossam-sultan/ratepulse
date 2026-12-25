# RatePulse against the market

Built from the study in `COMPETITORS.md`: 16 products, each read from its own site on 2026-12-24 and
2026-12-25. This file records what the market has, what RatePulse builds, what it deliberately leaves
out, and why.

## What the market looks like

| Product | Entry price | What the entry price buys |
| --- | --- | --- |
| Price2Spy | quote only | Starter, up to 10 competitors, daily alerts |
| Prisync | $99 a month | 100 products, unlimited competitors, 3 checks a day |
| Priceva | no public price | tracking, MAP alerts, repricing |
| Pricefy | $0 / $37 a month | 50 SKUs free; 100 SKUs, 2 checks a day on Starter |
| PriceRest | $49 a month | 100 products, daily check, history, stock |
| SkuPeek | free to 50 SKUs | matched sellers, price and stock |
| ShopSavvy for Business | $99.99 a month | URL, ASIN or barcode; hourly to weekly by plan |
| Sampo | $299 a month | 3,000 products, 6 competitors, daily refresh |
| PriceZag | no public price | 5 checks a day, alerts, Excel, repricing |
| SimplePriceMonitor | no public price | paste a URL, alerts, history graph |
| PriceCopilot | no public price | real-time alerts for SMBs |
| SpotRival | free plan | 24/7 checks across six platforms |
| PriceSpidey | $0 / $39 per 30 days | 5 products free; 50 URLs, daily, metered checks |
| PriceOtus | no public price | price matching across stores |
| DiffScout | no public price | one URL, email on change, no catalog |
| Waslio | free plan | Shopify competitor catalog |

Two things stand out. The entry price is somewhere between $37 and $99 a month, and the free tiers
are sized to be outgrown quickly: 5 products, 50 SKUs, 5 competitors. The meter is usually checks a
day, sometimes products, sometimes competitors. Price history, which is the one asset a shop builds
up over time, is repeatedly held back to the top tier: Price2Spy and Prisync both do it.

## Three columns: what we build, what we leave out, and why

| Capability the market has | Decision | Reason |
| --- | --- | --- |
| Price capture on a schedule | **Build** | It is the product. Every capture is stored with its time, so history is a by-product, not a feature tier. |
| Price history per product and competitor | **Build** | This is what a shop actually learns from. Holding it back would be the same trick the market plays. |
| Change alerts with old price, new price, size of the move | **Build** | An alert that only says "something changed" costs the owner another visit to find out what. |
| Out-of-stock detection | **Build** | A rival selling out is a buying signal, and it is cheap to record: one status column. |
| Dashboard with price position against the market | **Build** | Median of the rivals, the difference, and our margin on the same line. Every KPI opens the rows behind it. |
| Margin impact of a competitor move | **Build** | Nobody in this set sells it. They show prices; the shop still has to work out what a cut does to its margin. |
| Roles and per-shop isolation | **Build** | A shop that gives a buyer a login must not give them the settings or another shop's prices. |
| Arabic interface beside English | **Build** | Every product in the study is English-first. The shops this is for are not. |
| Self-hosting, one command, one file to back up | **Build** | No per-user fee and no vendor holding the price history. |
| Automated repricing (change our price for us) | **Leave out** | It writes to a live shop. One wrong rule sells a product at a loss while the owner sleeps. The dashboard shows what to do and the owner does it. |
| Competitor discovery and AI product matching | **Leave out** | It needs a catalogue feed and a matching model to be trustworthy; a bad match silently compares the wrong products, which is worse than no comparison. The shop names the competitor page. |
| Marketplace and barcode coverage (Amazon ASIN, EAN) | **Leave out** | Each marketplace needs its own reader and its own rules, and this product starts where the shop already knows its rivals. |
| MAP violation monitoring | **Leave out** | It matters to brands policing resellers, not to the small shop watching rivals. |
| Public API and feed integrations | **Leave out for now** | The routes are JSON already, so an API key and a documented surface can come later without a rewrite. |
| Multi-currency conversion | **Leave out** | The shop prices in one currency. Converting adds a rate source and a rounding rule for no decision the owner makes today. |
| Hourly or real-time checks | **Build the checker, defer the frequency** | The checker exists and runs on an interval or on demand; the interval is an environment setting, so hourly is a configuration change, not a rewrite. The default stays daily because that is what a small shop needs. |
| Excel and PDF exports | **CSV built, Excel and PDF left out** | The CSV carries every stored capture and opens in Excel with Arabic intact. A formatted Excel or PDF report is presentation work on top of the same query. |

## What that means in one line

The market sells watching. RatePulse sells the decision: what the rival did, what it costs us in
margin, and where we now sit, with the history kept and nothing held back.
