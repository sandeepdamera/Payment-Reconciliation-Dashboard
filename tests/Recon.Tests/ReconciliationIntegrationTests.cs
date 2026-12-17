using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;

namespace Recon.Tests;

[Collection("sql")]
public class ReconciliationIntegrationTests(SqlServerFixture db)
{
    [SkippableFact]
    public void First_import_inserts_every_row_and_the_repeat_changes_none()
    {
        Skip.If(SqlServerFixture.Server is null, "RECON_TEST_SQL not set");
        Assert.Equal(10_000, db.First.LedgerImport.Inserted);
        Assert.Equal(10_000, db.First.SettlementImport.Inserted);
        Assert.True(db.Repeat.LedgerImport.Unchanged);
        Assert.True(db.Repeat.SettlementImport.Unchanged);
    }

    [SkippableFact]
    public void Naive_join_returns_10100_rows_and_grouped_join_10000()
    {
        Skip.If(SqlServerFixture.Server is null, "RECON_TEST_SQL not set");
        var run = db.First.Summary.Run;
        Assert.Equal(10_100, run.NaiveRows);
        Assert.Equal(10_000, run.GroupedRows);
        Assert.Equal(run.LedgerCents, run.GroupedLedgerCents);
        Assert.Equal(0.0093m, Math.Round(run.Overstatement, 4));
    }

    [SkippableFact]
    public void Finds_the_300_known_exceptions_and_the_repeat_is_identical()
    {
        Skip.If(SqlServerFixture.Server is null, "RECON_TEST_SQL not set");
        var known = CsvFiles.ReadKnownExceptions(Path.Combine(TestData.DataDirectory, CsvFiles.KnownExceptionsFile));
        var report = PipelineVerifier.Verify(known, db.First, db.Repeat);
        Assert.True(report.Passed, string.Join("; ", report.Checks.Where(c => !c.Passed).Select(c => c.Name + ": " + c.Detail)));
        Assert.Equal(db.First.Checksum, db.Repeat.Checksum);
        Assert.NotEqual(db.First.Summary.Run.RunId, db.Repeat.Summary.Run.RunId);
    }

    [SkippableFact]
    public async Task Exceptions_are_paged_filtered_and_sorted()
    {
        Skip.If(SqlServerFixture.Server is null, "RECON_TEST_SQL not set");
        var page = await db.Repository.GetExceptionsAsync(new ExceptionQuery(Category: "amount", Sort: "diff", Desc: true, Page: 2, PageSize: 30));
        Assert.Equal(100, page.Total);
        Assert.Equal(30, page.Items.Count);
        Assert.Equal(4, page.TotalPages);
        Assert.All(page.Items, r => Assert.Equal("amount", r.Category));
        Assert.True(page.Items.Zip(page.Items.Skip(1)).All(p => Math.Abs(p.First.DiffCents) >= Math.Abs(p.Second.DiffCents)));

        var last = await db.Repository.GetExceptionsAsync(new ExceptionQuery(Category: "amount", Page: 4, PageSize: 30));
        Assert.Equal(10, last.Items.Count);

        var all = await db.Repository.GetExceptionsAsync(new ExceptionQuery(PageSize: 200));
        Assert.Equal(300, all.Total);
        Assert.DoesNotContain(all.Items, r => r.Category == "matched");
    }

    [SkippableFact]
    public async Task Transaction_detail_shows_both_settlements_of_a_duplicate()
    {
        Skip.If(SqlServerFixture.Server is null, "RECON_TEST_SQL not set");
        var dup = db.First.Exceptions.First(e => e.Category == "duplicate");
        var detail = await db.Repository.GetTransactionAsync(dup.PaymentRef);

        Assert.NotNull(detail);
        Assert.Single(detail!.Ledger);
        Assert.Equal(2, detail.Settlements.Count);
        Assert.Equal(2, detail.Result!.DupCount);
        Assert.Equal(detail.Settlements.Sum(s => s.AmountCents), detail.Result.SettledCents);
    }

    [SkippableFact]
    public async Task Api_serves_summary_pages_and_transactions()
    {
        Skip.If(SqlServerFixture.Server is null, "RECON_TEST_SQL not set");
        await using var factory = new WebApplicationFactory<Program>().WithWebHostBuilder(b =>
            b.UseSetting("ConnectionStrings:Recon", db.ConnectionString));
        var http = factory.CreateClient();

        var summary = await http.GetFromJsonAsync<JsonElement>("/api/summary");
        Assert.Equal(10_100, summary.GetProperty("run").GetProperty("naiveRows").GetInt32());
        Assert.Equal(4, summary.GetProperty("categories").GetArrayLength());

        var page = await http.GetFromJsonAsync<JsonElement>("/api/exceptions?category=missing&page=5&pageSize=20");
        Assert.Equal(100, page.GetProperty("total").GetInt32());
        Assert.Equal(20, page.GetProperty("items").GetArrayLength());
        var paymentRef = page.GetProperty("items")[0].GetProperty("paymentRef").GetString();

        var detail = await http.GetFromJsonAsync<JsonElement>($"/api/transactions/{paymentRef}");
        Assert.Equal(0, detail.GetProperty("settlements").GetArrayLength());
        Assert.Equal("missing", detail.GetProperty("result").GetProperty("category").GetString());

        Assert.Equal(HttpStatusCode.BadRequest, (await http.GetAsync("/api/exceptions?category=matched")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await http.GetAsync("/api/transactions/PAY-000000")).StatusCode);
    }
}
