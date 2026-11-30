## 2026-11-28 — Shared idea board

**Přehled → Nástěnka nápadů** adds shared ideas and tasks with priorities, type filters and reversible completion. All admin roles can contribute after MFA. The production Supabase API is available through migration `20261128031822`.

## 2026-11-23 — Average order cost on Overview

The Paid orders card now shows `aoc` for the selected Finance period. It divides print and delivery, AI, ads, and other expenses by paid orders. Hover over `aoc` for the definition.

## 2026-11-30 — Finance, express orders and reference moderation

- **Analytika → Finance** shows Shopify order transactions, available refunds, estimated AI and print/delivery costs, Meta spend, team expenses and 25% entitlements. Cash planning requires today's bank balance, a reserve, dated obligations, fresh payout data and positive recent economics.
- **Analytika → Reklamy** shows the Meta refresh state and the owner-only refresh request. **Systém → Zákaznické reference** manages approved public entries with recorded consent. Existing storefront content is managed separately in Shopify.
- Orders use the actual purchased Shopify express add-on. The existing dispatch and quality-control actions are independent of the badge.
- Verified finance and reference controls against local desktop and mobile fixtures. The backend can read Shopify order transactions. The Shopify Payments payout scope remains missing, so the payout card reports the error and cash planning withholds a scaling recommendation.

- Follow-up: repaired the Ads render error, display imported spend with date coverage, and reload the report after a successful Meta sync. Desktop and mobile Ads fixtures pass.

- Follow-up: Finance and both overviews show known Meta spend even when the period lacks older days. The shared calculation keeps profit and cost per order incomplete until the full period is available.

- Follow-up: display profit for the latest fully covered dates when the selected period lacks Meta history. The top bar and overview show the nearest dated Shopify payout when its snapshot is available.
