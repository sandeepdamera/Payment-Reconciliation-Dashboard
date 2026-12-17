# Payment reconciliation demo

An interactive dashboard that reconciles 10,000 synthetic ledger entries against 10,000 settlement records and shows how 100 duplicate payment references overstate the ledger total by 0.93%.

Open `web/index.html` in a browser. Nothing to install: the data is generated in the page from a fixed seed, so every run gives the same numbers.

## What it shows

| | Naive LEFT JOIN | Grouped, then LEFT JOIN |
|---|---|---|
| Rows returned | 10,100 | 10,000 |
| Joined ledger total | $4,283,689.82 | $4,244,218.59 |
| Against the true ledger total | +0.93% | 0.00% |

- **Join toggle.** Switch between joining settlements directly and grouping them by payment reference first. The grouped query keeps `dup_count`, so duplicates stay visible for review instead of inflating the total.
- **Totals by category.** An SSRS-style comparison of ledger and settlement totals for matched entries, missing settlements, duplicate references and amount discrepancies.
- **Exceptions.** 300 exceptions in a paginated table, filterable by category, searchable by reference or counterparty, sortable by difference or date. Select a row to see the original ledger entry and every settlement record for that reference.
- **Pipeline check.** The same checks the CI stage runs: all 300 known exceptions found in the right category, and a repeated import leaves counts, totals and the checksum unchanged.
- **Your own data.** Paste ledger and settlement CSVs to reconcile them in the browser.

## The synthetic data

`web/recon.js` generates the data with a seeded PRNG (mulberry32, seed `20261217`):

- 10,000 ledger entries with unique `PAY-xxxxxx` references, log-normal amounts in whole cents, dated November 2026.
- 300 seeded exceptions on distinct references, 100 per category:
  - **Missing settlements:** no settlement record for the reference.
  - **Duplicate references:** the settlement was posted twice in different batches.
  - **Amount discrepancies:** settled amount differs by 1 to 2,499 cents.
- 10,000 settlement records: 9,900 references settled once, plus 100 duplicate postings.
- The duplicated entries' amounts are scaled so that the naive join overstates the ledger by exactly 0.93%.

All arithmetic is on integer cents, so totals never pick up floating-point rounding errors.

## Layout

```
web/
  index.html          dashboard page
  app.js              dashboard rendering and interaction
  recon.js            data generator + reconciliation engine (browser and Node)
scripts/
  export-data.js      writes data/*.csv and prints the reconciliation summary; exits 1 if a check fails
sql/
  reconcile.sql       SQL Server tables, the naive join, and the grouped stored procedures
data/
  ledger.csv          10,000 ledger entries (generated)
  settlements.csv     10,000 settlement records (generated)
  known-exceptions.csv 300 seeded exceptions with their categories (generated)
```

## Regenerate the CSVs

```sh
node scripts/export-data.js          # default seed
node scripts/export-data.js 42       # another seed; the overstatement is still tuned to 0.93%
```

Requires Node 18 or later. The script exits with a non-zero code if any known exception is missed or a repeated import changes the checksum, so it can run as a CI step.

## Load into SQL Server

Create the tables with `sql/reconcile.sql`, bulk-load the two CSVs (`amount_cents` maps to `AmountCents`), then:

```sql
EXEC dbo.usp_ReconcileLedger;   -- one row per ledger entry, with Category and DupCount
EXEC dbo.usp_ReconcileTotals;   -- ledger vs settlement totals by category
```
