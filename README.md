# Payment reconciliation

Reconciles 10,000 synthetic ledger entries against 10,000 settlement records by payment reference, in whole cents, and shows how 100 duplicate payment references overstate the ledger total by 0.93% when settlements are joined naively.

![Angular dashboard](docs/dashboard.png)

| | Naive LEFT JOIN | Grouped by reference, then LEFT JOIN |
|---|---|---|
| Rows returned | 10,100 | 10,000 |
| Joined ledger total | $4,283,689.82 | $4,244,218.59 |
| Against the true ledger total | +0.93% | 0.00% |

The repository has two ways in:

- **The full stack:** a .NET 8 Worker Service that reconciles through SQL Server stored procedures with Dapper, a paginated ASP.NET Core API, an Angular dashboard, an SSRS report, an Azure DevOps pipeline and Docker images.
- **The browser demo** in `web/`: the same reconciliation in plain JavaScript. It needs no install.

## Run the full stack

```sh
docker compose up --build
```

Then open http://localhost:4200. Compose starts SQL Server 2022, then the worker. The worker creates `ReconDb`, imports `data/*.csv`, reconciles once and exits. The API (http://localhost:5080) starts after the worker succeeds, and the dashboard is served by nginx, which proxies `/api` to it.

Run the pipeline check against the same database:

```sh
docker compose run --rm --no-deps worker --Recon:Verify=true
```

## How it works

```
data/*.csv ──► Recon.Worker ──Dapper──► SQL Server stored procedures ──► dbo.ReconRun / dbo.ReconResult
                                                                                │
                         Angular dashboard ◄── Recon.Api (paginated) ◄──────────┘
                         SSRS report ◄── usp_ReconcileTotals, usp_JoinComparison
```

**Import.** `usp_ImportLedger` and `usp_ImportSettlements` take the CSV rows as table-valued parameters and `MERGE` on `Id`. They return how many rows were inserted, updated and deleted, so a repeated import of the same file reports 0 / 0 / 0.

**Reconcile.** `usp_ReconcileLedger` groups settlements by `PaymentRef` **before** the `LEFT JOIN`:

```sql
WITH s AS (
    SELECT PaymentRef, COUNT(*) AS DupCount, SUM(AmountCents) AS SettledCents
    FROM dbo.Settlements
    GROUP BY PaymentRef
)
SELECT l.Id, l.PaymentRef, l.AmountCents, s.SettledCents, ISNULL(s.DupCount, 0) AS DupCount,
       CASE WHEN s.PaymentRef IS NULL            THEN 'missing'
            WHEN s.DupCount > 1                  THEN 'duplicate'
            WHEN s.SettledCents <> l.AmountCents THEN 'amount'
            ELSE 'matched' END AS Category
FROM dbo.Ledger l
LEFT JOIN s ON s.PaymentRef = l.PaymentRef;   -- 10,000 rows, not 10,100
```

The result has one row per ledger entry, and `DupCount` keeps every duplicate visible for review. `usp_RunReconciliation` stores the rows under a new `RunId`, together with the naive join's row count and total (`usp_JoinComparison`) for comparison. Amounts are `BIGINT` cents end to end. The C# code reads them as `long`, the dashboard formats them without float division, and the SSRS report divides with `CDec`.

**Verify.** In verify mode the worker reconciles, compares the exceptions with `data/known-exceptions.csv` (300 references, 100 per category) by payment reference and category, then imports and reconciles again. It exits 1 if anything differs:

```
PASS every known exception found: 300 of 300 found
PASS no unexpected exceptions: 300 detected
PASS each exception in its known category: all categories match
PASS missing: 100 known: 100 of 100 known found; 100 detected in this category
PASS duplicate: 100 known: 100 of 100 known found; 100 detected in this category
PASS amount: 100 known: 100 of 100 known found; 100 detected in this category
PASS grouped join returns one row per ledger entry: 10,000 rows for 10,000 ledger entries; naive join 10,100 rows (+0.93%)
PASS duplicate counts kept for review: 100 duplicate references, 100 extra settlement rows
PASS repeated import changes no rows: ledger 0 inserted, 0 updated, 0 deleted; settlements 0 inserted, 0 updated, 0 deleted
PASS repeated run: counts unchanged: run 1: 10000/10000/300; run 2: 10000/10000/300
PASS repeated run: totals unchanged: ledger $4,244,218.59 vs $4,244,218.59; settlements $4,241,233.58 vs $4,241,233.58
PASS repeated run: checksum unchanged: d003362a3a6c… vs d003362a3a6c…
```

The checksum is a SHA-256 hash over counts, totals and every exception's reference, category and difference. It leaves out run ids and timestamps, so two runs over the same data hash the same. The full report is written to `out/verification.json`.

## API

| Endpoint | Returns |
|---|---|
| `GET /api/summary` | The latest run: ledger and settlement counts and totals, naive vs grouped join, and totals by category |
| `GET /api/exceptions?category=&search=&sort=diff\|date\|ref&desc=true&page=1&pageSize=25` | One page of exceptions with `total` and `totalPages`; `category` is `missing`, `duplicate` or `amount`; `search` matches reference or counterparty; `pageSize` is capped at 200 |
| `GET /api/transactions/{paymentRef}` | The original ledger entries and settlement records for a reference, plus its reconciled row |

Paging, filtering and sorting run in `usp_GetExceptions` (`OFFSET … FETCH`, `COUNT(*) OVER ()`).

## SSRS report

`reports/ReconciliationTotals.rdl` (RDL 2016) has two tables. The first compares the naive and grouped joins (rows and joined ledger total). The second shows ledger and settlement totals by category: matched, missing settlements, duplicate references and amount discrepancies. It reads `dbo.usp_JoinComparison` and `dbo.usp_ReconcileTotals` through a shared `ReconDb` data source. Before you deploy it, point the data source's connection string at your server.

## Pipeline

`azure-pipelines.yml` has three stages:

1. **Build.** Builds the .NET solution and runs the unit tests. Tests and builds the Angular app. Regenerates the seeded CSVs and fails if they differ from the committed ones.
2. **Reconcile.** Runs SQL Server 2022 as a service container. Runs the integration tests, then the worker in verify mode (known exceptions, then a repeated import). A second worker process repeats it, and the two reports' checksums must match. `verification.json` is published as an artifact.
3. **Docker.** Builds the worker, API and dashboard images, only once Reconcile has passed.

## Develop locally

Requires the .NET 8 SDK, Node 22 and a SQL Server (`docker compose up -d sqlserver` gives you one on `localhost,1433`).

```sh
dotnet run --project src/Recon.Worker -- --Recon:DataDirectory=$PWD/data      # import + reconcile once
dotnet run --project src/Recon.Api --urls http://localhost:5080
cd dashboard && npm ci && npx ng serve                                         # http://localhost:4200, proxies /api

dotnet test                                                                    # unit tests; SQL tests are skipped
RECON_TEST_SQL="Server=localhost,1433;Database=master;User Id=sa;Password=Recon_Dev_Pass1;TrustServerCertificate=True" dotnet test
cd dashboard && npx ng test --watch=false
```

The integration tests create a throwaway `ReconTest_xxxxxxxx` database, run the worker's import and reconciliation twice, call the API through `WebApplicationFactory`, and drop the database afterwards.

## Layout

```
src/
  Recon.Core/        models, CSV reader, Dapper repository, schema deployer, reconciliation job, pipeline verifier
  Recon.Worker/      .NET Worker Service (service mode or --Recon:Verify=true), Dockerfile
  Recon.Api/         ASP.NET Core minimal API, Dockerfile
tests/Recon.Tests/   xUnit: unit tests plus SQL Server and API integration tests
dashboard/           Angular 22 app (standalone components, signals), Dockerfile, nginx.conf
sql/reconcile.sql    schema, TVP types and every stored procedure (idempotent; the worker applies it on start)
reports/             SSRS report
azure-pipelines.yml  Azure DevOps pipeline
docker-compose.yml   SQL Server + worker + API + dashboard
web/                 browser-only demo (no install)
scripts/             export-data.js: regenerates data/*.csv from the seed
data/                ledger.csv, settlements.csv, known-exceptions.csv
```

## The browser demo

Open `web/index.html` in a browser. The data is generated in the page from a fixed seed, so every run gives the same numbers.

### What the browser demo shows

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

## Regenerate the CSVs

```sh
node scripts/export-data.js          # default seed
node scripts/export-data.js 42       # another seed; the overstatement is still tuned to 0.93%
```

Requires Node 18 or later. The script exits with a non-zero code if any known exception is missed or a repeated import changes the checksum.
