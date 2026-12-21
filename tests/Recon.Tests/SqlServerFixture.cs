using Dapper;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Logging.Abstractions;

namespace Recon.Tests;

/// <summary>
/// A throwaway database on the SQL Server named by RECON_TEST_SQL (a connection string to any database,
/// e.g. master). Loads the demo data and runs the reconciliation twice. Tests are skipped when it is unset.
/// </summary>
public sealed class SqlServerFixture : IAsyncLifetime
{
    public static readonly string? Server = Environment.GetEnvironmentVariable("RECON_TEST_SQL");

    public string ConnectionString { get; private set; } = "";
    public ReconRepository Repository { get; private set; } = null!;
    public RunOutcome First { get; private set; } = null!;
    public RunOutcome Repeat { get; private set; } = null!;
    string _database = "";

    public async Task InitializeAsync()
    {
        if (string.IsNullOrEmpty(Server)) return;
        _database = "ReconTest_" + Guid.NewGuid().ToString("N")[..8];
        ConnectionString = new SqlConnectionStringBuilder(Server) { InitialCatalog = _database }.ConnectionString;

        await new SchemaDeployer(ConnectionString, NullLogger<SchemaDeployer>.Instance).DeployAsync();
        await new SchemaDeployer(ConnectionString, NullLogger<SchemaDeployer>.Instance).DeployAsync(); // idempotent
        Repository = new ReconRepository(ConnectionString);
        var job = new ReconciliationJob(Repository, NullLogger<ReconciliationJob>.Instance);
        First = await job.RunAsync(TestData.DataDirectory);
        Repeat = await job.RunAsync(TestData.DataDirectory);
    }

    public async Task DisposeAsync()
    {
        if (string.IsNullOrEmpty(Server)) return;
        SqlConnection.ClearAllPools();
        await using var master = new SqlConnection(new SqlConnectionStringBuilder(Server) { InitialCatalog = "master" }.ConnectionString);
        await master.ExecuteAsync($"ALTER DATABASE [{_database}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [{_database}];");
    }
}

[CollectionDefinition("sql")]
public sealed class SqlCollection : ICollectionFixture<SqlServerFixture>;
