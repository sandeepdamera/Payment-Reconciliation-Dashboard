using System.Text.RegularExpressions;
using Dapper;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Logging;

namespace Recon.Core;

/// <summary>Creates the database if needed and applies sql/reconcile.sql (idempotent).</summary>
public sealed partial class SchemaDeployer(string connectionString, ILogger<SchemaDeployer> log)
{
    public async Task DeployAsync(CancellationToken ct = default)
    {
        var builder = new SqlConnectionStringBuilder(connectionString);
        var database = builder.InitialCatalog;
        if (string.IsNullOrEmpty(database)) throw new InvalidOperationException("The connection string must name a database (Initial Catalog).");

        builder.InitialCatalog = "master";
        await using (var master = new SqlConnection(builder.ConnectionString))
        {
            await OpenWithRetryAsync(master, ct);
            await master.ExecuteAsync(new CommandDefinition(
                "IF DB_ID(@db) IS NULL EXEC('CREATE DATABASE ' + @quoted)",
                new { db = database, quoted = "[" + database.Replace("]", "]]") + "]" },
                cancellationToken: ct));
        }

        await using var db = new SqlConnection(connectionString);
        await db.OpenAsync(ct);
        var batches = Batches(Script());
        foreach (var batch in batches)
            await db.ExecuteAsync(new CommandDefinition(batch, cancellationToken: ct));
        log.LogInformation("Schema applied to {Database}: {Batches} batches", database, batches.Count);
    }

    /// <summary>SQL Server in a container takes a few seconds to accept logins after it starts.</summary>
    static async Task OpenWithRetryAsync(SqlConnection connection, CancellationToken ct)
    {
        for (var attempt = 1; ; attempt++)
        {
            try { await connection.OpenAsync(ct); return; }
            catch (SqlException) when (attempt < 30)
            {
                await Task.Delay(TimeSpan.FromSeconds(2), ct);
            }
        }
    }

    public static string Script()
    {
        using var stream = typeof(SchemaDeployer).Assembly.GetManifestResourceStream("Recon.Core.reconcile.sql")
            ?? throw new InvalidOperationException("Embedded reconcile.sql not found");
        using var reader = new StreamReader(stream);
        return reader.ReadToEnd();
    }

    public static IReadOnlyList<string> Batches(string script) =>
        GoLine().Split(script).Select(b => b.Trim()).Where(b => b.Length > 0).ToList();

    [GeneratedRegex(@"^\s*GO\s*$", RegexOptions.Multiline | RegexOptions.IgnoreCase)]
    private static partial Regex GoLine();
}
