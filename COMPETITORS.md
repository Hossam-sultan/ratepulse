# RatePulse — competitor study (working notes, started 2026-12-24)

RatePulse is a competitor price watch for small online shops: the shop lists its own products and the
competitor product pages to watch; RatePulse captures the competitor price on a schedule, keeps the
price history, flags every change, and shows what each move does to the shop's own margin and to
where it ranks against the competitor. Alerts land on a dashboard and a daily digest goes out.

Every fact below is from the vendor's own page at the URL given, captured 2026-12-24 and 2026-12-25. Every
row is filled; nothing is left open.

## Competitors found

| # | Product | URL | What it is | Price / plans | Notes |
|---|---------|-----|-----------|---------------|-------|
| 1 | Price2Spy | https://www.price2spy.com/pricing/ | Competitor price monitoring, quote-based tiers | Quote only; tiers Starter / Basic / Premium | Starter caps at 10 competitors; API access, 8 checks a day, 3 seats and 5 custom reports only on Premium; instant alerts only from Basic up; no public price. |
| 2 | Prisync | https://prisync.com/pricing/ | Competitor price tracking and rule-based repricing | $99 / $199 / $399 per month (Professional / Premium / Platinum), 14-day trial, no card | Professional: 100 products, unlimited competitors, 3 price updates a day, stock monitoring, price position. Dynamic pricing engine, API and daily emails only from Premium. Instant alerts, price history and MAP only on Platinum. |
| 3 | Priceva | https://priceva.com/ | Price tracking, change and MAP alerts, repricing, price analytics | No public price captured: the pricing page would not render for a plain fetch, and the home page carries no figure; it advertises no credit card needed and setup in minutes | Instant alerts on price changes and MAP violations, rule-based repricing, AI repricing, trend and positioning analytics. |
| 4 | Pricefy | https://www.pricefy.io/pricing | Price monitoring and repricing | Free $0 (50 SKUs, 5 competitors, 1 update a day); Starter $37 a month billed annually ($49 monthly), 100 SKUs, unlimited competitors, 2 updates a day, change notifications; Pro $74 annual ($99), 2,000 SKUs, dynamic repricing | Real-time alerts from Starter, repricing from Pro. Annual billing is the advertised price, monthly costs more. |
| 5 | PriceRest | https://www.pricerest.com/pricing | Price monitoring and tracking | Basic $49 a month (100 products, unlimited competitors, 10 free), Professional $189 a month (1,000 products); 14-day trial, no card | Basic already includes price history, stock monitoring, product cost monitoring and price violation alerts; instant checks and dynamic pricing sit higher up. Sample data preloaded. |
| 6 | SkuPeek | https://skupeek.com/ | Finds the sellers of your products, you approve the matches, then it watches their price and stock | Free up to 50 SKUs, no card; paid tiers not read | Shows your price against each competitor and against the competitor median, for example "your price is $4 above the $145 median". |
| 7 | ShopSavvy for Business | https://shopsavvy.com/business/pricing | Price tracking for stores, built on consumer price data | From $99.99 a month | Add products by URL, ASIN or barcode; checks run hourly to weekly depending on plan; dashboard, alerts, CSV import. Also sells a separate data API. |
| 8 | Sampo Pricing | https://getsampo.com/en-us/pricing | Competitor tracking inside a full pricing and repricing suite | Growth $299 a month (3,000 products, 6 competitors, daily refresh, 6 rules); Pro $499 a month (5,000 products, 10 competitors, 12 rules); Enterprise custom. 7-day trial: 3 competitors, 300 SKUs, 3 rules, no card | The most expensive of the set; AI matching and automated repricing included on every plan. |
| 9 | PriceZag | https://pricezag.com/pricing | Competitor price and stock monitoring, run through real browsers for sites that resist scrapers | Plan prices not in the page text captured; page confirms 5 checks a day on the base offer | 5 price and stock checks a day, dashboard, email alerts, Excel reports, rule-based repricing, 170 currencies, any store platform. |
| 10 | SimplePriceMonitor | https://simplepricemonitor.com/ | Paste a competitor URL, AI tracks the price, instant alerts | No public price captured in the page text; markets itself against "enterprise contracts" | Dashboard, smart alerts, price history graph. Aimed at independent sellers with no spreadsheets. |
| 11 | PriceCopilot | https://pricecopilot.io/pricing | Real-time competitor price tracking for SMBs | 14-day trial, no card; plan prices not in the captured text | Watches Shopify stores, Amazon listings, SaaS pricing pages and retail sites; instant alerts; markets itself on being affordable for small businesses. |
| 12 | SpotRival | https://www.spotrival.com/ | Price and stock tracking for sellers | Free plan, no card | 24/7 automatic checks; watches Shopify, Amazon, WooCommerce, BigCommerce, Etsy and eBay product pages; alerts on a price change and on selling out. |
| 13 | PriceSpidey | https://pricespidey.com/pricing | Shopify competitor tracking and auto-repricing | Free $0 per 30 days (5 products, 5 competitor URLs, weekly, 40 checks); Starter $39 (50 URLs, daily, 1,650 checks); Growth $89 (200 URLs, every 8 hours); Scale $199 (600 URLs, every 4 hours) | Billed every 30 days through Shopify. The only one that meters checks as well as URLs. |
| 14 | PriceOtus | https://priceotus.com/pricing | Competitor price monitoring for small and medium stores | No public price captured in the page text | Instant price matching from multiple stores, Shopify and WooCommerce badges, aimed at small and medium stores. |
| 15 | DiffScout | https://www.diffscout.com/ | Paste a competitor URL, get emailed the moment the price moves | No public price captured in the page text | No catalog and no SKU matching at all: it watches a page and emails the change with the old and new price and the size of the cut. Aimed at brands tracking D2C rivals. |
| 16 | Waslio | https://apps.shopify.com/waslio-competitor-prices | Shopify app for competitor prices | Free plan available | Competitor catalog with observed prices and availability, changes flagged for a price review. No reviews on the listing yet. |

## Patterns to beat

- Pricing is quote-based or metered per SKU per competitor, which punishes a small shop with a wide catalogue.
- The entry tiers cap competitors (Price2Spy: 10) and hold back instant alerts and price history.
- Built for Amazon and Shopify sellers in USD markets; Arabic-first is absent.
- They sell watching prices, not "what this does to my margin and my rank".

## What RatePulse will do differently

- Flat honest pricing, no per-URL meter, no feature held back on the entry tier.
- Margin-first: every competitor move shows the effect on the shop's cost, margin and price position.
- Arabic and English from the first screen, right-to-left by default.
- Self-hostable, one command to run, real database, real tests, editable source.

## What the numbers say

- Entry prices cluster at $37 to $99 a month; Sampo starts at $299.
- The free tiers are thin on purpose: 5 products (PriceSpidey), 50 SKUs (SkuPeek, Pricefy), 5 competitors (Pricefy).
- Check frequency is the real meter: weekly, daily, 2 a day, 3 a day, every 8 hours, every 4 hours, hourly.
- Several vendors hold back price history to the top tier (Price2Spy, Prisync), which is the one thing a shop needs to learn its market.

Next: COMPARISON.md with the build-or-leave-out decisions, then the build.
