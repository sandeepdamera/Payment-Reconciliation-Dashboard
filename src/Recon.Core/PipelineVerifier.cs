namespace Recon.Core;

public sealed record VerificationCheck(string Name, bool Passed, string Detail);

public sealed record VerificationReport(IReadOnlyList<VerificationCheck> Checks)
{
    public bool Passed => Checks.All(c => c.Passed);
}

/// <summary>
/// The CI check: the reconciliation must find exactly the known exceptions, each in its category, and a
/// repeated import must change nothing (no rows touched, same counts, totals and checksum).
/// </summary>
public static class PipelineVerifier
{
    public static VerificationReport Verify(IReadOnlyList<KnownException> known, RunOutcome first, RunOutcome? repeat = null)
    {
        var checks = new List<VerificationCheck>();
        checks.AddRange(CompareExceptions(known, first.Exceptions));

        var run = first.Summary.Run;
        checks.Add(new("grouped join returns one row per ledger entry", run.GroupedRows == run.LedgerRows && run.GroupedLedgerCents == run.LedgerCents,
            $"{run.GroupedRows:N0} rows for {run.LedgerRows:N0} ledger entries; naive join {run.NaiveRows:N0} rows ({run.Overstatement:+0.00%;-0.00%})"));

        var dupRows = first.Exceptions.Where(e => e.Category == Categories.Duplicate).ToList();
        checks.Add(new("duplicate counts kept for review", dupRows.All(e => e.DupCount > 1),
            $"{dupRows.Count} duplicate references, {dupRows.Sum(e => e.DupCount - 1)} extra settlement rows"));

        if (repeat is not null)
        {
            var a = first.Summary.Run; var b = repeat.Summary.Run;
            checks.Add(new("repeated import changes no rows", repeat.LedgerImport.Unchanged && repeat.SettlementImport.Unchanged,
                $"ledger {repeat.LedgerImport}; settlements {repeat.SettlementImport}"));
            checks.Add(new("repeated run: counts unchanged",
                a.LedgerRows == b.LedgerRows && a.SettlementRows == b.SettlementRows && a.NaiveRows == b.NaiveRows && a.GroupedRows == b.GroupedRows
                && first.Exceptions.Count == repeat.Exceptions.Count,
                $"run {a.RunId}: {a.LedgerRows}/{a.SettlementRows}/{first.Exceptions.Count}; run {b.RunId}: {b.LedgerRows}/{b.SettlementRows}/{repeat.Exceptions.Count}"));
            checks.Add(new("repeated run: totals unchanged",
                a.LedgerCents == b.LedgerCents && a.SettlementCents == b.SettlementCents && a.NaiveLedgerCents == b.NaiveLedgerCents
                && first.Summary.Categories.Select(c => (c.Category, c.LedgerCents, c.SettlementCents))
                       .SequenceEqual(repeat.Summary.Categories.Select(c => (c.Category, c.LedgerCents, c.SettlementCents))),
                $"ledger {Money.Format(a.LedgerCents)} vs {Money.Format(b.LedgerCents)}; settlements {Money.Format(a.SettlementCents)} vs {Money.Format(b.SettlementCents)}"));
            checks.Add(new("repeated run: checksum unchanged", first.Checksum == repeat.Checksum,
                $"{first.Checksum[..12]}… vs {repeat.Checksum[..12]}…"));
        }
        return new VerificationReport(checks);
    }

    /// <summary>Compares detected exceptions with the known list by payment reference and category.</summary>
    public static IEnumerable<VerificationCheck> CompareExceptions(IReadOnlyList<KnownException> known, IReadOnlyList<ReconRow> detected)
    {
        var want = known.ToDictionary(k => k.PaymentRef, k => k.Category, StringComparer.Ordinal);
        var got = detected.ToDictionary(e => e.PaymentRef, e => e.Category, StringComparer.Ordinal);

        var missed = want.Keys.Where(r => !got.ContainsKey(r)).Order(StringComparer.Ordinal).ToList();
        var unexpected = got.Keys.Where(r => !want.ContainsKey(r)).Order(StringComparer.Ordinal).ToList();
        var wrong = got.Where(g => want.TryGetValue(g.Key, out var c) && c != g.Value)
                       .Select(g => $"{g.Key} ({want[g.Key]} expected, {g.Value} found)").Order(StringComparer.Ordinal).ToList();

        yield return new("every known exception found", missed.Count == 0, missed.Count == 0 ? $"{want.Count} of {want.Count} found" : $"missed: {Sample(missed)}");
        yield return new("no unexpected exceptions", unexpected.Count == 0, unexpected.Count == 0 ? $"{got.Count} detected" : $"not in the known list: {Sample(unexpected)}");
        yield return new("each exception in its known category", wrong.Count == 0, wrong.Count == 0 ? "all categories match" : Sample(wrong));

        foreach (var category in Categories.Exceptions)
        {
            var expected = known.Count(k => k.Category == category);
            var found = detected.Count(e => e.Category == category && want.TryGetValue(e.PaymentRef, out var c) && c == category);
            var inCategory = detected.Count(e => e.Category == category);
            yield return new($"{category}: {expected} known", found == expected && inCategory == expected,
                $"{found} of {expected} known found; {inCategory} detected in this category");
        }
    }

    static string Sample(IReadOnlyList<string> items) =>
        string.Join(", ", items.Take(10)) + (items.Count > 10 ? $" and {items.Count - 10} more" : "");
}
