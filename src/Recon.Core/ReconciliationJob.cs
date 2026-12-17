using System.Security.Cryptography;
using System.Text;
using Microsoft.Extensions.Logging;

namespace Recon.Core;

/// <summary>The result of one import + reconciliation pass.</summary>
public sealed record RunOutcome(
    ImportCounts LedgerImport,
    ImportCounts SettlementImport,
    RunSummary Summary,
    IReadOnlyList<ReconRow> Exceptions,
    string Checksum);

/// <summary>Imports data/ledger.csv and data/settlements.csv, then reconciles them.</summary>
public sealed class ReconciliationJob(ReconRepository repository, ILogger<ReconciliationJob> log)
{
    public async Task<RunOutcome> RunAsync(string dataDirectory, CancellationToken ct = default)
    {
        var ledger = CsvFiles.ReadLedger(Path.Combine(dataDirectory, CsvFiles.LedgerFile));
        var settlements = CsvFiles.ReadSettlements(Path.Combine(dataDirectory, CsvFiles.SettlementsFile));
        log.LogInformation("Read {Ledger} ledger entries and {Settlements} settlement records from {Dir}", ledger.Count, settlements.Count, dataDirectory);

        var ledgerImport = await repository.ImportLedgerAsync(ledger, ct);
        var settlementImport = await repository.ImportSettlementsAsync(settlements, ct);
        log.LogInformation("Import: ledger {Ledger}; settlements {Settlements}", ledgerImport, settlementImport);

        var summary = await repository.RunReconciliationAsync(ct);
        var run = summary.Run;
        var exceptions = await repository.GetAllExceptionsAsync(run.RunId, ct);
        var checksum = Checksum(summary, exceptions);

        log.LogInformation("Run {RunId}: naive join {NaiveRows} rows ({NaiveTotal}, {Over:+0.00%;-0.00%}); grouped join {GroupedRows} rows ({GroupedTotal})",
            run.RunId, run.NaiveRows, Money.Format(run.NaiveLedgerCents), run.Overstatement, run.GroupedRows, Money.Format(run.GroupedLedgerCents));
        foreach (var c in summary.Categories)
            log.LogInformation("  {Category,-9} {Entries,5}  ledger {Ledger}  settlement {Settlement}", c.Category, c.Entries, Money.Format(c.LedgerCents), Money.Format(c.SettlementCents));
        log.LogInformation("Run {RunId}: {Exceptions} exceptions, checksum {Checksum}", run.RunId, exceptions.Count, checksum);

        return new RunOutcome(ledgerImport, settlementImport, summary, exceptions, checksum);
    }

    /// <summary>SHA-256 over counts, totals and every exception (reference, category, difference, duplicate count).
    /// Run id and timestamps are left out, so two runs over the same data give the same checksum.</summary>
    public static string Checksum(RunSummary summary, IEnumerable<ReconRow> exceptions)
    {
        var r = summary.Run;
        var sb = new StringBuilder();
        sb.Append($"{r.LedgerRows}|{r.SettlementRows}|{r.LedgerCents}|{r.SettlementCents}|{r.NaiveRows}|{r.NaiveLedgerCents}|{r.GroupedRows}|{r.GroupedLedgerCents}\n");
        foreach (var c in summary.Categories.OrderBy(c => c.Category, StringComparer.Ordinal))
            sb.Append($"{c.Category}|{c.Entries}|{c.LedgerCents}|{c.SettlementCents}|{c.DiffCents}\n");
        foreach (var e in exceptions.OrderBy(e => e.PaymentRef, StringComparer.Ordinal).ThenBy(e => e.LedgerId, StringComparer.Ordinal))
            sb.Append($"{e.PaymentRef}|{e.Category}|{e.DiffCents}|{e.DupCount}\n");
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(sb.ToString()))).ToLowerInvariant();
    }
}
