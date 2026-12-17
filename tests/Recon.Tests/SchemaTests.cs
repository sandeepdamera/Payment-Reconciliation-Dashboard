namespace Recon.Tests;

public class SchemaTests
{
    [Fact]
    public void Script_is_embedded_and_splits_on_GO()
    {
        var batches = SchemaDeployer.Batches(SchemaDeployer.Script());
        Assert.True(batches.Count > 10);
        Assert.DoesNotContain(batches, b => b.Split('\n').Any(l => l.Trim().Equals("GO", StringComparison.OrdinalIgnoreCase)));
        Assert.Contains(batches, b => b.Contains("CREATE OR ALTER PROCEDURE dbo.usp_ReconcileLedger"));
    }

    [Fact]
    public void Grouped_procedure_groups_settlements_before_the_left_join()
    {
        var proc = SchemaDeployer.Batches(SchemaDeployer.Script()).Single(b => b.Contains("PROCEDURE dbo.usp_ReconcileLedger"));
        var group = proc.IndexOf("GROUP BY PaymentRef", StringComparison.Ordinal);
        var join = proc.IndexOf("LEFT JOIN s", StringComparison.Ordinal);
        Assert.True(group > 0 && join > group);
    }
}
