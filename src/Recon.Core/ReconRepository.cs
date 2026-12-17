using System.Data;
using Dapper;
using Microsoft.Data.SqlClient;

namespace Recon.Core;

/// <summary>Read side used by the API.</summary>
public interface IReconReadStore
{
    Task<RunSummary?> GetRunSummaryAsync(int? runId = null, CancellationToken ct = default);
    Task<PagedResult<ReconRow>> GetExceptionsAsync(ExceptionQuery query, CancellationToken ct = default);
    Task<TransactionDetail?> GetTransactionAsync(string paymentRef, int? runId = null, CancellationToken ct = default);
}

/// <summary>Every call is a stored procedure in sql/reconcile.sql, executed with Dapper.</summary>
public sealed class ReconRepository : IReconReadStore
{
    readonly string _connectionString;

    public ReconRepository(string connectionString)
    {
        _connectionString = connectionString;
        DateOnlyTypeHandler.Register();
    }

    SqlConnection Open() => new(_connectionString);

    static CommandDefinition Proc(string name, object? args, CancellationToken ct, int timeoutSeconds = 120) =>
        new(name, args, commandType: CommandType.StoredProcedure, commandTimeout: timeoutSeconds, cancellationToken: ct);

    public async Task<ImportCounts> ImportLedgerAsync(IEnumerable<LedgerEntry> rows, CancellationToken ct = default)
    {
        var table = new DataTable();
        table.Columns.Add("Id", typeof(string));
        table.Columns.Add("PaymentRef", typeof(string));
        table.Columns.Add("EntryDate", typeof(DateTime));
        table.Columns.Add("Counterparty", typeof(string));
        table.Columns.Add("Method", typeof(string));
        table.Columns.Add("AmountCents", typeof(long));
        foreach (var r in rows)
            table.Rows.Add(r.Id, r.PaymentRef, r.EntryDate.ToDateTime(TimeOnly.MinValue), (object?)r.Counterparty ?? DBNull.Value, (object?)r.Method ?? DBNull.Value, r.AmountCents);

        await using var db = Open();
        return await db.QuerySingleAsync<ImportCounts>(Proc("dbo.usp_ImportLedger",
            new { Rows = table.AsTableValuedParameter("dbo.LedgerRow") }, ct));
    }

    public async Task<ImportCounts> ImportSettlementsAsync(IEnumerable<SettlementRecord> rows, CancellationToken ct = default)
    {
        var table = new DataTable();
        table.Columns.Add("Id", typeof(string));
        table.Columns.Add("PaymentRef", typeof(string));
        table.Columns.Add("SettledDate", typeof(DateTime));
        table.Columns.Add("BatchId", typeof(string));
        table.Columns.Add("AmountCents", typeof(long));
        foreach (var r in rows)
            table.Rows.Add(r.Id, r.PaymentRef, r.SettledDate.ToDateTime(TimeOnly.MinValue), (object?)r.BatchId ?? DBNull.Value, r.AmountCents);

        await using var db = Open();
        return await db.QuerySingleAsync<ImportCounts>(Proc("dbo.usp_ImportSettlements",
            new { Rows = table.AsTableValuedParameter("dbo.SettlementRow") }, ct));
    }

    /// <summary>Runs the grouped reconciliation and stores it as a new run.</summary>
    public async Task<RunSummary> RunReconciliationAsync(CancellationToken ct = default)
    {
        await using var db = Open();
        using var grid = await db.QueryMultipleAsync(Proc("dbo.usp_RunReconciliation", null, ct, timeoutSeconds: 300));
        return await ReadSummary(grid) ?? throw new InvalidOperationException("usp_RunReconciliation returned no run");
    }

    public async Task<RunSummary?> GetRunSummaryAsync(int? runId = null, CancellationToken ct = default)
    {
        await using var db = Open();
        using var grid = await db.QueryMultipleAsync(Proc("dbo.usp_GetRunSummary", new { RunId = runId }, ct));
        return await ReadSummary(grid);
    }

    static async Task<RunSummary?> ReadSummary(SqlMapper.GridReader grid)
    {
        var run = await grid.ReadSingleOrDefaultAsync<ReconRun>();
        var categories = (await grid.ReadAsync<CategoryTotal>()).ToList();
        return run is null ? null : new RunSummary(run, categories);
    }

    public async Task<PagedResult<ReconRow>> GetExceptionsAsync(ExceptionQuery q, CancellationToken ct = default)
    {
        var page = Math.Max(1, q.Page);
        var pageSize = Math.Clamp(q.PageSize, 1, 200);
        await using var db = Open();
        var rows = (await db.QueryAsync<ReconRowWithTotal>(Proc("dbo.usp_GetExceptions", new
        {
            q.RunId,
            Category = string.IsNullOrWhiteSpace(q.Category) ? null : q.Category,
            Search = string.IsNullOrWhiteSpace(q.Search) ? null : q.Search.Trim(),
            q.Sort,
            q.Desc,
            Page = page,
            PageSize = pageSize,
        }, ct))).ToList();

        var total = rows.Count > 0 ? rows[0].TotalCount : 0;
        if (rows.Count == 0 && page > 1)
        {
            // Past the last page: still report the total so the client can step back.
            var first = await GetExceptionsAsync(q with { Page = 1, PageSize = 1 }, ct);
            total = first.Total;
        }
        return new PagedResult<ReconRow>(rows.Select(r => r.ToRow()).ToList(), total, page, pageSize);
    }

    /// <summary>All exceptions of a run, read page by page through usp_GetExceptions.</summary>
    public async Task<IReadOnlyList<ReconRow>> GetAllExceptionsAsync(int runId, CancellationToken ct = default)
    {
        var all = new List<ReconRow>();
        for (var page = 1; ; page++)
        {
            var result = await GetExceptionsAsync(new ExceptionQuery(RunId: runId, Sort: "ref", Desc: false, Page: page, PageSize: 200), ct);
            all.AddRange(result.Items);
            if (all.Count >= result.Total || result.Items.Count == 0) return all;
        }
    }

    public async Task<TransactionDetail?> GetTransactionAsync(string paymentRef, int? runId = null, CancellationToken ct = default)
    {
        await using var db = Open();
        using var grid = await db.QueryMultipleAsync(Proc("dbo.usp_GetTransaction", new { PaymentRef = paymentRef, RunId = runId }, ct));
        var ledger = (await grid.ReadAsync<LedgerEntry>()).ToList();
        var settlements = (await grid.ReadAsync<SettlementRecord>()).ToList();
        var result = await grid.ReadSingleOrDefaultAsync<ReconRow>();
        return ledger.Count == 0 && settlements.Count == 0 ? null : new TransactionDetail(paymentRef, ledger, settlements, result);
    }

    sealed class ReconRowWithTotal
    {
        public string LedgerId { get; init; } = "";
        public string PaymentRef { get; init; } = "";
        public DateOnly EntryDate { get; init; }
        public string? Counterparty { get; init; }
        public long AmountCents { get; init; }
        public long? SettledCents { get; init; }
        public int DupCount { get; init; }
        public string Category { get; init; } = "";
        public long DiffCents { get; init; }
        public int TotalCount { get; init; }

        public ReconRow ToRow() => new()
        {
            LedgerId = LedgerId, PaymentRef = PaymentRef, EntryDate = EntryDate, Counterparty = Counterparty,
            AmountCents = AmountCents, SettledCents = SettledCents, DupCount = DupCount, Category = Category, DiffCents = DiffCents,
        };
    }
}
