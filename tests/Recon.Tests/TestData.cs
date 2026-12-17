namespace Recon.Tests;

static class TestData
{
    /// <summary>The repository's data/ folder (found by walking up to the .sln).</summary>
    public static string DataDirectory { get; } = Path.Combine(RepoRoot(), "data");

    static string RepoRoot()
    {
        for (var dir = new DirectoryInfo(AppContext.BaseDirectory); dir is not null; dir = dir.Parent)
            if (File.Exists(Path.Combine(dir.FullName, "PaymentReconciliation.sln"))) return dir.FullName;
        throw new DirectoryNotFoundException("PaymentReconciliation.sln not found above " + AppContext.BaseDirectory);
    }

    public static ReconRow Row(string paymentRef, string category, long diff = 0, int dupCount = 1) => new()
    {
        LedgerId = "LG-" + paymentRef, PaymentRef = paymentRef, Category = category, DiffCents = diff, DupCount = dupCount,
        AmountCents = 1000, SettledCents = category == Categories.Missing ? null : 1000 + diff,
    };

    public static RunSummary Summary(int runId = 1, long ledgerCents = 1_000_000) => new(
        new ReconRun
        {
            RunId = runId, StartedAt = DateTime.UtcNow, LedgerRows = 10, SettlementRows = 10, LedgerCents = ledgerCents,
            SettlementCents = ledgerCents, NaiveRows = 11, NaiveLedgerCents = ledgerCents + 9300, GroupedRows = 10, GroupedLedgerCents = ledgerCents,
        },
        [new CategoryTotal { Category = "matched", Entries = 7, LedgerCents = ledgerCents }]);
}
