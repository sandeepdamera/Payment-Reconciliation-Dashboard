namespace Recon.Tests;

public class CsvFilesTests
{
    [Fact]
    public void Reads_quoted_fields_with_commas_and_quotes()
    {
        var csv = "id,ref,date,counterparty,method,amount_cents\r\n" +
                  "LG-1,PAY-1,2026-11-04,\"Maple, Main & \"\"Co\"\"\",ACH,6195\r\n" +
                  "\r\n" +
                  "LG-2,PAY-2,2026-11-05,,Wire,-20\n";
        var rows = CsvFiles.ReadLedger(new StringReader(csv));

        Assert.Equal(2, rows.Count);
        Assert.Equal("Maple, Main & \"Co\"", rows[0].Counterparty);
        Assert.Equal(new DateOnly(2026, 11, 4), rows[0].EntryDate);
        Assert.Equal(6195, rows[0].AmountCents);
        Assert.Null(rows[1].Counterparty);
        Assert.Equal(-20, rows[1].AmountCents);
    }

    [Fact]
    public void Missing_column_is_reported()
    {
        var e = Assert.Throws<FormatException>(() => CsvFiles.ReadSettlements(new StringReader("id,ref,date\nST-1,PAY-1,2026-11-01\n")));
        Assert.Contains("amount_cents", e.Message);
    }

    [Fact]
    public void Bad_amount_reports_its_line()
    {
        var e = Assert.Throws<FormatException>(() => CsvFiles.ReadSettlements(new StringReader("id,ref,date,amount_cents\nST-1,PAY-1,2026-11-01,12.50\n")));
        Assert.StartsWith("Line 2", e.Message);
    }

    [Fact]
    public void Unknown_category_is_rejected()
    {
        Assert.Throws<FormatException>(() => CsvFiles.ReadKnownExceptions(new StringReader("ref,category\nPAY-1,matched\n")));
    }

    [Fact]
    public void Demo_data_has_10000_ledger_10000_settlements_and_300_known_exceptions()
    {
        var ledger = CsvFiles.ReadLedger(Path.Combine(TestData.DataDirectory, CsvFiles.LedgerFile));
        var settlements = CsvFiles.ReadSettlements(Path.Combine(TestData.DataDirectory, CsvFiles.SettlementsFile));
        var known = CsvFiles.ReadKnownExceptions(Path.Combine(TestData.DataDirectory, CsvFiles.KnownExceptionsFile));

        Assert.Equal(10_000, ledger.Count);
        Assert.Equal(10_000, settlements.Count);
        Assert.Equal(300, known.Count);
        Assert.All(Categories.Exceptions, c => Assert.Equal(100, known.Count(k => k.Category == c)));

        // The 100 duplicate references are what turn a naive LEFT JOIN into 10,100 rows.
        var settledTwice = settlements.GroupBy(s => s.PaymentRef).Count(g => g.Count() > 1);
        Assert.Equal(100, settledTwice);
        var perRef = settlements.GroupBy(s => s.PaymentRef).ToDictionary(g => g.Key, g => g.Count());
        Assert.Equal(10_100, ledger.Sum(l => Math.Max(1, perRef.GetValueOrDefault(l.PaymentRef))));
    }
}
