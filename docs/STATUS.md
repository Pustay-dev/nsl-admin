## 2026-12-03 — Transakce (member out-of-pocket ledger)

**Čísla → Transakce** (`#/transakce`, `g t`) records what each team member paid for the business from their own pocket (AdSpend, Tisk, Generace, Předplatné + service) and what was paid back. It shows per member paid / repaid / still owed and the total still owed. A member repaid more than they paid shows "Vráceno navíc" and does not reduce the total. Bookkeeping only: it does not feed finance or profit. All admin roles can write after MFA; entries are soft-deleted and audited. Needs the Supabase migration `20261202160000_admin_member_ledger.sql` from `Pustay-dev/nechsenakreslit` before release.

## 2026-11-28 — Shared idea board

**Přehled → Nástěnka nápadů** adds shared ideas and tasks with priorities, type filters and reversible completion. All admin roles can contribute after MFA. The production Supabase API is available through migration `20261128031822`.

## 2026-11-23 — Average order cost on Overview

The Paid orders card now shows `aoc` for the selected Finance period. It divides print and delivery, AI, ads, and other expenses by paid orders. Hover over `aoc` for the definition.
