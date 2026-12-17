-- Reconciliation queries (SQL Server). Amounts are BIGINT whole cents.

CREATE TABLE dbo.Ledger (
    Id            VARCHAR(16)  NOT NULL PRIMARY KEY,
    PaymentRef    VARCHAR(32)  NOT NULL,
    EntryDate     DATE         NOT NULL,
    Counterparty  NVARCHAR(100) NULL,
    Method        VARCHAR(8)   NULL,
    AmountCents   BIGINT       NOT NULL
);

CREATE TABLE dbo.Settlements (
    Id            VARCHAR(16)  NOT NULL PRIMARY KEY,
    PaymentRef    VARCHAR(32)  NOT NULL,
    SettledDate   DATE         NOT NULL,
    BatchId       VARCHAR(32)  NULL,
    AmountCents   BIGINT       NOT NULL
);
CREATE INDEX IX_Settlements_PaymentRef ON dbo.Settlements (PaymentRef);
GO

-- Naive: a reference settled twice produces two rows and counts the ledger amount twice.
-- On the demo data: 10,100 rows and a ledger total overstated by 0.93%.
SELECT l.PaymentRef, l.AmountCents, s.AmountCents AS SettledCents
FROM dbo.Ledger l
LEFT JOIN dbo.Settlements s ON s.PaymentRef = l.PaymentRef;
GO

-- Grouped: one row per ledger entry; DupCount keeps the duplicates visible for review.
CREATE OR ALTER PROCEDURE dbo.usp_ReconcileLedger
AS
BEGIN
    SET NOCOUNT ON;

    WITH s AS (
        SELECT PaymentRef,
               COUNT(*)         AS DupCount,
               SUM(AmountCents) AS SettledCents
        FROM dbo.Settlements
        GROUP BY PaymentRef
    )
    SELECT l.Id,
           l.PaymentRef,
           l.AmountCents,
           s.SettledCents,
           ISNULL(s.DupCount, 0) AS DupCount,
           CASE
               WHEN s.PaymentRef IS NULL        THEN 'missing'
               WHEN s.DupCount > 1              THEN 'duplicate'
               WHEN s.SettledCents <> l.AmountCents THEN 'amount'
               ELSE 'matched'
           END AS Category,
           ISNULL(s.SettledCents, 0) - l.AmountCents AS DiffCents
    FROM dbo.Ledger l
    LEFT JOIN s ON s.PaymentRef = l.PaymentRef;   -- 10,000 rows on the demo data
END
GO

-- Totals by category (the SSRS comparison).
CREATE OR ALTER PROCEDURE dbo.usp_ReconcileTotals
AS
BEGIN
    SET NOCOUNT ON;
    CREATE TABLE #r (Id VARCHAR(16), PaymentRef VARCHAR(32), AmountCents BIGINT, SettledCents BIGINT,
                     DupCount INT, Category VARCHAR(16), DiffCents BIGINT);
    INSERT #r EXEC dbo.usp_ReconcileLedger;

    SELECT Category,
           COUNT(*)                       AS Entries,
           SUM(AmountCents)               AS LedgerCents,
           SUM(ISNULL(SettledCents, 0))   AS SettlementCents,
           SUM(DiffCents)                 AS DiffCents
    FROM #r
    GROUP BY Category
    ORDER BY CASE Category WHEN 'matched' THEN 0 WHEN 'missing' THEN 1 WHEN 'duplicate' THEN 2 ELSE 3 END;
END
GO
