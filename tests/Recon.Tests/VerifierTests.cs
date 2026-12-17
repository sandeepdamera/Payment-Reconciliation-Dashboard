namespace Recon.Tests;

public class VerifierTests
{
    static readonly KnownException[] Known =
    [
        new("PAY-1", Categories.Missing),
        new("PAY-2", Categories.Duplicate),
        new("PAY-3", Categories.Amount),
    ];

    static RunOutcome Outcome(IReadOnlyList<ReconRow> exceptions, int runId = 1, ImportCounts? import = null)
    {
        var summary = TestData.Summary(runId);
        return new RunOutcome(import ?? new ImportCounts(), import ?? new ImportCounts(), summary, exceptions, ReconciliationJob.Checksum(summary, exceptions));
    }

    static ReconRow[] Exact => [TestData.Row("PAY-1", "missing", -1000, 0), TestData.Row("PAY-2", "duplicate", 1000, 2), TestData.Row("PAY-3", "amount", 7)];

    [Fact]
    public void Passes_when_exceptions_match_and_repeat_is_identical()
    {
        var report = PipelineVerifier.Verify(Known, Outcome(Exact), Outcome(Exact, runId: 2));
        Assert.True(report.Passed, string.Join("; ", report.Checks.Where(c => !c.Passed).Select(c => c.Name + ": " + c.Detail)));
    }

    [Fact]
    public void Fails_when_a_known_exception_is_missed()
    {
        var report = PipelineVerifier.Verify(Known, Outcome(Exact[..2]));
        Assert.Contains(report.Checks, c => c.Name == "every known exception found" && !c.Passed && c.Detail.Contains("PAY-3"));
        Assert.False(report.Passed);
    }

    [Fact]
    public void Fails_when_a_category_is_wrong()
    {
        ReconRow[] rows = [Exact[0], Exact[1], TestData.Row("PAY-3", "duplicate", 7, 2)];
        var report = PipelineVerifier.Verify(Known, Outcome(rows));
        Assert.Contains(report.Checks, c => c.Name == "each exception in its known category" && !c.Passed && c.Detail.Contains("PAY-3 (amount expected, duplicate found)"));
    }

    [Fact]
    public void Fails_on_an_unexpected_exception()
    {
        var report = PipelineVerifier.Verify(Known, Outcome([.. Exact, TestData.Row("PAY-9", "amount", 1)]));
        Assert.Contains(report.Checks, c => c.Name == "no unexpected exceptions" && !c.Passed);
    }

    [Fact]
    public void Fails_when_the_repeated_import_touches_rows()
    {
        var report = PipelineVerifier.Verify(Known, Outcome(Exact), Outcome(Exact, 2, new ImportCounts { Updated = 3 }));
        Assert.Contains(report.Checks, c => c.Name == "repeated import changes no rows" && !c.Passed);
    }

    [Fact]
    public void Fails_when_the_repeated_run_differs()
    {
        ReconRow[] changed = [Exact[0], Exact[1], TestData.Row("PAY-3", "amount", 8)];
        var report = PipelineVerifier.Verify(Known, Outcome(Exact), Outcome(changed, 2));
        Assert.Contains(report.Checks, c => c.Name == "repeated run: checksum unchanged" && !c.Passed);
    }

    [Fact]
    public void Checksum_ignores_run_id_and_row_order()
    {
        var a = ReconciliationJob.Checksum(TestData.Summary(1), Exact);
        var b = ReconciliationJob.Checksum(TestData.Summary(7), Exact.Reverse());
        Assert.Equal(a, b);
        Assert.NotEqual(a, ReconciliationJob.Checksum(TestData.Summary(1, ledgerCents: 999_999), Exact));
    }
}
