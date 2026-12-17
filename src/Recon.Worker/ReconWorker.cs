using System.Text.Json;
using Microsoft.Extensions.Options;
using Recon.Core;

namespace Recon.Worker;

/// <summary>
/// Applies the schema, imports the CSVs and reconciles them through the stored procedures.
/// Service mode repeats every IntervalMinutes (or runs once). Verify mode is the pipeline check.
/// </summary>
public sealed class ReconWorker(
    SchemaDeployer schema,
    ReconciliationJob job,
    IOptions<ReconOptions> options,
    IHostApplicationLifetime lifetime,
    ILogger<ReconWorker> log) : BackgroundService
{
    readonly ReconOptions _options = options.Value;

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        try
        {
            await schema.DeployAsync(stoppingToken);
            if (_options.Verify)
                Environment.ExitCode = await VerifyAsync(stoppingToken) ? 0 : 1;
            else
                await ServeAsync(stoppingToken);
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
        }
        catch (Exception e)
        {
            log.LogCritical(e, "Reconciliation failed");
            Environment.ExitCode = 2;
        }
        finally
        {
            lifetime.StopApplication();
        }
    }

    async Task ServeAsync(CancellationToken ct)
    {
        while (true)
        {
            await job.RunAsync(_options.DataDirectory, ct);
            if (_options.IntervalMinutes <= 0) return;
            await Task.Delay(TimeSpan.FromMinutes(_options.IntervalMinutes), ct);
        }
    }

    async Task<bool> VerifyAsync(CancellationToken ct)
    {
        var knownPath = _options.KnownExceptionsPath ?? Path.Combine(_options.DataDirectory, CsvFiles.KnownExceptionsFile);
        var known = CsvFiles.ReadKnownExceptions(knownPath);
        log.LogInformation("Verifying against {Count} known exceptions from {Path}", known.Count, knownPath);

        var first = await job.RunAsync(_options.DataDirectory, ct);
        log.LogInformation("Repeating the import to check that nothing changes");
        var repeat = await job.RunAsync(_options.DataDirectory, ct);

        var report = PipelineVerifier.Verify(known, first, repeat);
        foreach (var check in report.Checks)
        {
            if (check.Passed) log.LogInformation("PASS {Name}: {Detail}", check.Name, check.Detail);
            else log.LogError("FAIL {Name}: {Detail}", check.Name, check.Detail);
        }

        var dir = Path.GetDirectoryName(Path.GetFullPath(_options.ReportPath));
        if (dir is not null) Directory.CreateDirectory(dir);
        await File.WriteAllTextAsync(_options.ReportPath, JsonSerializer.Serialize(new
        {
            passed = report.Passed,
            firstRun = first.Summary.Run.RunId,
            repeatRun = repeat.Summary.Run.RunId,
            checksum = first.Checksum,
            run = first.Summary.Run,
            categories = first.Summary.Categories,
            checks = report.Checks,
        }, new JsonSerializerOptions(JsonSerializerDefaults.Web) { WriteIndented = true }), ct);

        log.LogInformation("Verification {Result}; report written to {Path}", report.Passed ? "passed" : "FAILED", _options.ReportPath);
        return report.Passed;
    }
}
