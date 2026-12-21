namespace Recon.Core;

/// <summary>Reconciliation categories, as the stored procedures spell them.</summary>
public static class Categories
{
    public const string Matched = "matched";
    public const string Missing = "missing";
    public const string Duplicate = "duplicate";
    public const string Amount = "amount";

    public static readonly IReadOnlyList<string> Exceptions = [Missing, Duplicate, Amount];

    public static bool IsException(string? category) => category is Missing or Duplicate or Amount;
}

public sealed class LedgerEntry
{
    public string Id { get; init; } = "";
    public string PaymentRef { get; init; } = "";
    public DateOnly EntryDate { get; init; }
    public string? Counterparty { get; init; }
    public string? Method { get; init; }
    public long AmountCents { get; init; }
}

public sealed class SettlementRecord
{
    public string Id { get; init; } = "";
    public string PaymentRef { get; init; } = "";
    public DateOnly SettledDate { get; init; }
    public string? BatchId { get; init; }
    public long AmountCents { get; init; }
}

public sealed record KnownException(string PaymentRef, string Category);

/// <summary>What one MERGE import changed. A repeated import of the same file is 0/0/0.</summary>
public sealed class ImportCounts
{
    public int Inserted { get; init; }
    public int Updated { get; init; }
    public int Deleted { get; init; }
    public bool Unchanged => Inserted == 0 && Updated == 0 && Deleted == 0;
    public override string ToString() => $"{Inserted} inserted, {Updated} updated, {Deleted} deleted";
}

public sealed class ReconRun
{
    public int RunId { get; init; }
    public DateTime StartedAt { get; init; }
    public int LedgerRows { get; init; }
    public int SettlementRows { get; init; }
    public long LedgerCents { get; init; }
    public long SettlementCents { get; init; }
    public int NaiveRows { get; init; }
    public long NaiveLedgerCents { get; init; }
    public int GroupedRows { get; init; }
    public long GroupedLedgerCents { get; init; }

    /// <summary>How far the naive join overstates the ledger total, e.g. 0.0093.</summary>
    public decimal Overstatement => LedgerCents == 0 ? 0 : Math.Round((decimal)(NaiveLedgerCents - LedgerCents) / LedgerCents, 6);
}

public sealed class CategoryTotal
{
    public string Category { get; init; } = "";
    public int Entries { get; init; }
    public long LedgerCents { get; init; }
    public long SettlementCents { get; init; }
    public long DiffCents { get; init; }
}

public sealed record RunSummary(ReconRun Run, IReadOnlyList<CategoryTotal> Categories);

/// <summary>One row of the grouped reconciliation: a ledger entry and its settlements, summed.</summary>
public sealed class ReconRow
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
}

public sealed record ExceptionQuery(
    int? RunId = null,
    string? Category = null,
    string? Search = null,
    string Sort = "diff",
    bool Desc = true,
    int Page = 1,
    int PageSize = 25);

public sealed record PagedResult<T>(IReadOnlyList<T> Items, int Total, int Page, int PageSize)
{
    public int TotalPages => PageSize == 0 ? 0 : (Total + PageSize - 1) / PageSize;
}

public sealed record TransactionDetail(
    string PaymentRef,
    IReadOnlyList<LedgerEntry> Ledger,
    IReadOnlyList<SettlementRecord> Settlements,
    ReconRow? Result);
