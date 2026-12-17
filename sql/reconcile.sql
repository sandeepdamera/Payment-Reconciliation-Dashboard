-- Reconciliation schema and stored procedures (SQL Server 2019+).
-- Amounts are BIGINT whole cents, so no total ever picks up a rounding error.
-- The script is idempotent: the worker runs it on every start, batch by batch (split on GO).

IF OBJECT_ID('dbo.Ledger') IS NULL
CREATE TABLE dbo.Ledger (
    Id            VARCHAR(16)   NOT NULL PRIMARY KEY,
    PaymentRef    VARCHAR(32)   NOT NULL,
    EntryDate     DATE          NOT NULL,
    Counterparty  NVARCHAR(100) NULL,
    Method        VARCHAR(8)    NULL,
    AmountCents   BIGINT        NOT NULL
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Ledger_PaymentRef')
    CREATE INDEX IX_Ledger_PaymentRef ON dbo.Ledger (PaymentRef);
GO

IF OBJECT_ID('dbo.Settlements') IS NULL
CREATE TABLE dbo.Settlements (
    Id            VARCHAR(16)   NOT NULL PRIMARY KEY,
    PaymentRef    VARCHAR(32)   NOT NULL,
    SettledDate   DATE          NOT NULL,
    BatchId       VARCHAR(32)   NULL,
    AmountCents   BIGINT        NOT NULL
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Settlements_PaymentRef')
    CREATE INDEX IX_Settlements_PaymentRef ON dbo.Settlements (PaymentRef);
GO

-- One row per reconciliation run, with the totals the pipeline compares between runs.
IF OBJECT_ID('dbo.ReconRun') IS NULL
CREATE TABLE dbo.ReconRun (
    RunId             INT IDENTITY(1,1) PRIMARY KEY,
    StartedAt         DATETIME2(0) NOT NULL DEFAULT SYSUTCDATETIME(),
    LedgerRows        INT    NOT NULL,
    SettlementRows    INT    NOT NULL,
    LedgerCents       BIGINT NOT NULL,
    SettlementCents   BIGINT NOT NULL,
    NaiveRows         INT    NOT NULL,
    NaiveLedgerCents  BIGINT NOT NULL,
    GroupedRows       INT    NOT NULL,
    GroupedLedgerCents BIGINT NOT NULL
);
GO

-- The grouped result of each run: one row per ledger entry.
IF OBJECT_ID('dbo.ReconResult') IS NULL
CREATE TABLE dbo.ReconResult (
    RunId         INT           NOT NULL REFERENCES dbo.ReconRun (RunId),
    LedgerId      VARCHAR(16)   NOT NULL,
    PaymentRef    VARCHAR(32)   NOT NULL,
    EntryDate     DATE          NOT NULL,
    Counterparty  NVARCHAR(100) NULL,
    AmountCents   BIGINT        NOT NULL,
    SettledCents  BIGINT        NULL,
    DupCount      INT           NOT NULL,
    Category      VARCHAR(16)   NOT NULL,
    DiffCents     BIGINT        NOT NULL,
    CONSTRAINT PK_ReconResult PRIMARY KEY (RunId, LedgerId)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ReconResult_Category')
    CREATE INDEX IX_ReconResult_Category ON dbo.ReconResult (RunId, Category) INCLUDE (PaymentRef, DiffCents, EntryDate);
GO

-- Table-valued parameter types for the import (passed from Dapper with AsTableValuedParameter).
IF TYPE_ID('dbo.LedgerRow') IS NULL
CREATE TYPE dbo.LedgerRow AS TABLE (
    Id VARCHAR(16) NOT NULL PRIMARY KEY, PaymentRef VARCHAR(32) NOT NULL, EntryDate DATE NOT NULL,
    Counterparty NVARCHAR(100) NULL, Method VARCHAR(8) NULL, AmountCents BIGINT NOT NULL);
GO
IF TYPE_ID('dbo.SettlementRow') IS NULL
CREATE TYPE dbo.SettlementRow AS TABLE (
    Id VARCHAR(16) NOT NULL PRIMARY KEY, PaymentRef VARCHAR(32) NOT NULL, SettledDate DATE NOT NULL,
    BatchId VARCHAR(32) NULL, AmountCents BIGINT NOT NULL);
GO

-- Import: MERGE on Id, so importing the same file twice changes nothing.
-- Returns how many rows were inserted, updated and deleted.
CREATE OR ALTER PROCEDURE dbo.usp_ImportLedger @Rows dbo.LedgerRow READONLY
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @changes TABLE (Action NVARCHAR(10));

    MERGE dbo.Ledger AS t
    USING @Rows AS s ON t.Id = s.Id
    WHEN MATCHED AND (t.PaymentRef <> s.PaymentRef OR t.EntryDate <> s.EntryDate OR t.AmountCents <> s.AmountCents
                      OR ISNULL(t.Counterparty, N'') <> ISNULL(s.Counterparty, N'') OR ISNULL(t.Method, '') <> ISNULL(s.Method, ''))
        THEN UPDATE SET PaymentRef = s.PaymentRef, EntryDate = s.EntryDate, Counterparty = s.Counterparty,
                        Method = s.Method, AmountCents = s.AmountCents
    WHEN NOT MATCHED BY TARGET
        THEN INSERT (Id, PaymentRef, EntryDate, Counterparty, Method, AmountCents)
             VALUES (s.Id, s.PaymentRef, s.EntryDate, s.Counterparty, s.Method, s.AmountCents)
    WHEN NOT MATCHED BY SOURCE THEN DELETE
    OUTPUT $action INTO @changes;

    SELECT ISNULL(SUM(CASE WHEN Action = 'INSERT' THEN 1 ELSE 0 END), 0) AS Inserted,
           ISNULL(SUM(CASE WHEN Action = 'UPDATE' THEN 1 ELSE 0 END), 0) AS Updated,
           ISNULL(SUM(CASE WHEN Action = 'DELETE' THEN 1 ELSE 0 END), 0) AS Deleted
    FROM @changes;
END
GO

CREATE OR ALTER PROCEDURE dbo.usp_ImportSettlements @Rows dbo.SettlementRow READONLY
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @changes TABLE (Action NVARCHAR(10));

    MERGE dbo.Settlements AS t
    USING @Rows AS s ON t.Id = s.Id
    WHEN MATCHED AND (t.PaymentRef <> s.PaymentRef OR t.SettledDate <> s.SettledDate OR t.AmountCents <> s.AmountCents
                      OR ISNULL(t.BatchId, '') <> ISNULL(s.BatchId, ''))
        THEN UPDATE SET PaymentRef = s.PaymentRef, SettledDate = s.SettledDate, BatchId = s.BatchId, AmountCents = s.AmountCents
    WHEN NOT MATCHED BY TARGET
        THEN INSERT (Id, PaymentRef, SettledDate, BatchId, AmountCents)
             VALUES (s.Id, s.PaymentRef, s.SettledDate, s.BatchId, s.AmountCents)
    WHEN NOT MATCHED BY SOURCE THEN DELETE
    OUTPUT $action INTO @changes;

    SELECT ISNULL(SUM(CASE WHEN Action = 'INSERT' THEN 1 ELSE 0 END), 0) AS Inserted,
           ISNULL(SUM(CASE WHEN Action = 'UPDATE' THEN 1 ELSE 0 END), 0) AS Updated,
           ISNULL(SUM(CASE WHEN Action = 'DELETE' THEN 1 ELSE 0 END), 0) AS Deleted
    FROM @changes;
END
GO

-- Naive vs grouped join. Joining settlements directly turns a reference settled twice into two rows
-- and counts its ledger amount twice: on the demo data 10,100 rows and a ledger total overstated by 0.93%.
CREATE OR ALTER PROCEDURE dbo.usp_JoinComparison
AS
BEGIN
    SET NOCOUNT ON;
    SELECT
        (SELECT COUNT(*) FROM dbo.Ledger)                         AS LedgerRows,
        (SELECT ISNULL(SUM(AmountCents), 0) FROM dbo.Ledger)      AS LedgerCents,
        (SELECT COUNT(*) FROM dbo.Settlements)                    AS SettlementRows,
        (SELECT ISNULL(SUM(AmountCents), 0) FROM dbo.Settlements) AS SettlementCents,
        n.NaiveRows,
        n.NaiveLedgerCents
    FROM (
        SELECT COUNT(*) AS NaiveRows, ISNULL(SUM(l.AmountCents), 0) AS NaiveLedgerCents
        FROM dbo.Ledger l
        LEFT JOIN dbo.Settlements s ON s.PaymentRef = l.PaymentRef
    ) n;
END
GO

-- Grouped: settlements are grouped by reference before the LEFT JOIN, so the result has one row per
-- ledger entry (10,000 on the demo data). DupCount keeps the duplicates visible for review.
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
    SELECT l.Id                         AS LedgerId,
           l.PaymentRef,
           l.EntryDate,
           l.Counterparty,
           l.AmountCents,
           s.SettledCents,
           ISNULL(s.DupCount, 0)        AS DupCount,
           CASE
               WHEN s.PaymentRef IS NULL            THEN 'missing'
               WHEN s.DupCount > 1                  THEN 'duplicate'
               WHEN s.SettledCents <> l.AmountCents THEN 'amount'
               ELSE 'matched'
           END                          AS Category,
           ISNULL(s.SettledCents, 0) - l.AmountCents AS DiffCents
    FROM dbo.Ledger l
    LEFT JOIN s ON s.PaymentRef = l.PaymentRef;
END
GO

-- Runs the grouped reconciliation, stores its rows under a new RunId, and returns the run.
CREATE OR ALTER PROCEDURE dbo.usp_RunReconciliation
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @cmp TABLE (LedgerRows INT, LedgerCents BIGINT, SettlementRows INT, SettlementCents BIGINT,
                        NaiveRows INT, NaiveLedgerCents BIGINT);
    INSERT @cmp EXEC dbo.usp_JoinComparison;

    CREATE TABLE #r (LedgerId VARCHAR(16), PaymentRef VARCHAR(32), EntryDate DATE, Counterparty NVARCHAR(100),
                     AmountCents BIGINT, SettledCents BIGINT, DupCount INT, Category VARCHAR(16), DiffCents BIGINT);
    INSERT #r EXEC dbo.usp_ReconcileLedger;

    BEGIN TRANSACTION;

    INSERT dbo.ReconRun (LedgerRows, SettlementRows, LedgerCents, SettlementCents, NaiveRows, NaiveLedgerCents,
                         GroupedRows, GroupedLedgerCents)
    SELECT c.LedgerRows, c.SettlementRows, c.LedgerCents, c.SettlementCents, c.NaiveRows, c.NaiveLedgerCents,
           (SELECT COUNT(*) FROM #r), (SELECT ISNULL(SUM(AmountCents), 0) FROM #r)
    FROM @cmp c;

    DECLARE @RunId INT = SCOPE_IDENTITY();

    INSERT dbo.ReconResult (RunId, LedgerId, PaymentRef, EntryDate, Counterparty, AmountCents, SettledCents,
                            DupCount, Category, DiffCents)
    SELECT @RunId, LedgerId, PaymentRef, EntryDate, Counterparty, AmountCents, SettledCents, DupCount, Category, DiffCents
    FROM #r;

    COMMIT;

    EXEC dbo.usp_GetRunSummary @RunId = @RunId;
END
GO

-- Run totals plus totals by category. @RunId NULL means the latest run.
CREATE OR ALTER PROCEDURE dbo.usp_GetRunSummary @RunId INT = NULL
AS
BEGIN
    SET NOCOUNT ON;
    IF @RunId IS NULL SELECT @RunId = MAX(RunId) FROM dbo.ReconRun;

    SELECT RunId, StartedAt, LedgerRows, SettlementRows, LedgerCents, SettlementCents,
           NaiveRows, NaiveLedgerCents, GroupedRows, GroupedLedgerCents
    FROM dbo.ReconRun WHERE RunId = @RunId;

    SELECT c.Category,
           COUNT(r.LedgerId)                  AS Entries,
           ISNULL(SUM(r.AmountCents), 0)      AS LedgerCents,
           ISNULL(SUM(r.SettledCents), 0)     AS SettlementCents,
           ISNULL(SUM(r.DiffCents), 0)        AS DiffCents
    FROM (VALUES ('matched', 0), ('missing', 1), ('duplicate', 2), ('amount', 3)) c (Category, SortOrder)
    LEFT JOIN dbo.ReconResult r ON r.RunId = @RunId AND r.Category = c.Category
    GROUP BY c.Category, c.SortOrder
    ORDER BY c.SortOrder;
END
GO

-- Paginated exceptions for the API. Every non-matched row of the run; filter by category, search by
-- reference or counterparty, sort by difference, date or reference.
CREATE OR ALTER PROCEDURE dbo.usp_GetExceptions
    @RunId    INT = NULL,
    @Category VARCHAR(16) = NULL,
    @Search   NVARCHAR(100) = NULL,
    @Sort     VARCHAR(8) = 'diff',
    @Desc     BIT = 1,
    @Page     INT = 1,
    @PageSize INT = 25
AS
BEGIN
    SET NOCOUNT ON;
    IF @RunId IS NULL SELECT @RunId = MAX(RunId) FROM dbo.ReconRun;
    IF @Page < 1 SET @Page = 1;
    IF @PageSize < 1 SET @PageSize = 1;
    IF @PageSize > 200 SET @PageSize = 200;
    DECLARE @like NVARCHAR(102) = CASE WHEN NULLIF(@Search, N'') IS NULL THEN NULL
                                       ELSE N'%' + REPLACE(REPLACE(REPLACE(@Search, N'[', N'[[]'), N'%', N'[%]'), N'_', N'[_]') + N'%' END;

    SELECT r.LedgerId, r.PaymentRef, r.EntryDate, r.Counterparty, r.AmountCents, r.SettledCents,
           r.DupCount, r.Category, r.DiffCents,
           COUNT(*) OVER () AS TotalCount
    FROM dbo.ReconResult r
    WHERE r.RunId = @RunId
      AND r.Category <> 'matched'
      AND (@Category IS NULL OR r.Category = @Category)
      AND (@like IS NULL OR r.PaymentRef LIKE @like OR r.Counterparty LIKE @like)
    ORDER BY
        CASE WHEN @Sort = 'diff' AND @Desc = 1 THEN ABS(r.DiffCents) END DESC,
        CASE WHEN @Sort = 'diff' AND @Desc = 0 THEN ABS(r.DiffCents) END ASC,
        CASE WHEN @Sort = 'date' AND @Desc = 1 THEN r.EntryDate END DESC,
        CASE WHEN @Sort = 'date' AND @Desc = 0 THEN r.EntryDate END ASC,
        CASE WHEN @Sort = 'ref'  AND @Desc = 1 THEN r.PaymentRef END DESC,
        CASE WHEN @Sort = 'ref'  AND @Desc = 0 THEN r.PaymentRef END ASC,
        r.PaymentRef
    OFFSET (@Page - 1) * @PageSize ROWS FETCH NEXT @PageSize ROWS ONLY;
END
GO

-- The original transactions behind one payment reference: ledger entries, settlement records,
-- and the reconciled row from the run.
CREATE OR ALTER PROCEDURE dbo.usp_GetTransaction @PaymentRef VARCHAR(32), @RunId INT = NULL
AS
BEGIN
    SET NOCOUNT ON;
    IF @RunId IS NULL SELECT @RunId = MAX(RunId) FROM dbo.ReconRun;

    SELECT Id, PaymentRef, EntryDate, Counterparty, Method, AmountCents
    FROM dbo.Ledger WHERE PaymentRef = @PaymentRef ORDER BY Id;

    SELECT Id, PaymentRef, SettledDate, BatchId, AmountCents
    FROM dbo.Settlements WHERE PaymentRef = @PaymentRef ORDER BY SettledDate, Id;

    SELECT LedgerId, PaymentRef, EntryDate, Counterparty, AmountCents, SettledCents, DupCount, Category, DiffCents
    FROM dbo.ReconResult WHERE RunId = @RunId AND PaymentRef = @PaymentRef;
END
GO

-- Ledger vs settlement totals by category, straight from the source tables (the SSRS report's dataset).
CREATE OR ALTER PROCEDURE dbo.usp_ReconcileTotals
AS
BEGIN
    SET NOCOUNT ON;
    CREATE TABLE #r (LedgerId VARCHAR(16), PaymentRef VARCHAR(32), EntryDate DATE, Counterparty NVARCHAR(100),
                     AmountCents BIGINT, SettledCents BIGINT, DupCount INT, Category VARCHAR(16), DiffCents BIGINT);
    INSERT #r EXEC dbo.usp_ReconcileLedger;

    SELECT c.Category,
           COUNT(r.LedgerId)              AS Entries,
           ISNULL(SUM(r.AmountCents), 0)  AS LedgerCents,
           ISNULL(SUM(r.SettledCents), 0) AS SettlementCents,
           ISNULL(SUM(r.DiffCents), 0)    AS DiffCents
    FROM (VALUES ('matched', 0), ('missing', 1), ('duplicate', 2), ('amount', 3)) c (Category, SortOrder)
    LEFT JOIN #r r ON r.Category = c.Category
    GROUP BY c.Category, c.SortOrder
    ORDER BY c.SortOrder;
END
GO
