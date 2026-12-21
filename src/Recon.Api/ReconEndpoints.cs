using Recon.Core;

namespace Recon.Api;

public static class ReconEndpoints
{
    static readonly HashSet<string> Sorts = ["diff", "date", "ref"];

    public static IEndpointRouteBuilder MapReconEndpoints(this IEndpointRouteBuilder app)
    {
        var api = app.MapGroup("/api");

        // Totals for the latest run (or ?runId=): naive vs grouped join and ledger vs settlement by category.
        api.MapGet("/summary", async (int? runId, IReconReadStore store, CancellationToken ct) =>
            await store.GetRunSummaryAsync(runId, ct) is { } summary
                ? Results.Ok(summary)
                : Results.NotFound(new { error = "No reconciliation run yet. Start the worker first." }));

        // Exceptions, one page at a time: ?category=missing|duplicate|amount&search=&sort=diff|date|ref&desc=true&page=1&pageSize=25
        api.MapGet("/exceptions", async (int? runId, string? category, string? search, string? sort, bool? desc,
                                         int? page, int? pageSize, IReconReadStore store, CancellationToken ct) =>
        {
            if (category is not null && !Categories.IsException(category))
                return Results.ValidationProblem(new Dictionary<string, string[]>
                {
                    ["category"] = [$"Use one of: {string.Join(", ", Categories.Exceptions)}."],
                });
            sort = sort?.ToLowerInvariant() ?? "diff";
            if (!Sorts.Contains(sort))
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["sort"] = ["Use diff, date or ref."] });

            var query = new ExceptionQuery(runId, category, search, sort, desc ?? true,
                Math.Max(1, page ?? 1), Math.Clamp(pageSize ?? 25, 1, 200));
            var result = await store.GetExceptionsAsync(query, ct);
            return Results.Ok(new
            {
                items = result.Items,
                total = result.Total,
                page = result.Page,
                pageSize = result.PageSize,
                totalPages = result.TotalPages,
            });
        });

        // The original ledger entries and settlement records behind one payment reference.
        api.MapGet("/transactions/{paymentRef}", async (string paymentRef, int? runId, IReconReadStore store, CancellationToken ct) =>
            await store.GetTransactionAsync(paymentRef, runId, ct) is { } detail
                ? Results.Ok(detail)
                : Results.NotFound(new { error = $"No ledger entry or settlement for {paymentRef}." }));

        return app;
    }
}
