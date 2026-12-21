namespace Recon.Worker;

public sealed class ReconOptions
{
    /// <summary>Folder holding ledger.csv and settlements.csv.</summary>
    public string DataDirectory { get; set; } = "data";

    /// <summary>Minutes between runs. 0 runs once and exits (docker-compose and CI).</summary>
    public int IntervalMinutes { get; set; }

    /// <summary>Pipeline mode: compare with the known exceptions, import again, and exit 1 on any failed check.</summary>
    public bool Verify { get; set; }

    /// <summary>Defaults to known-exceptions.csv in DataDirectory.</summary>
    public string? KnownExceptionsPath { get; set; }

    /// <summary>Where verify mode writes its JSON report.</summary>
    public string ReportPath { get; set; } = "out/verification.json";
}
