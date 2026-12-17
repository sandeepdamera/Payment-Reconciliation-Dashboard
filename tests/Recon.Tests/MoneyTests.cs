namespace Recon.Tests;

public class MoneyTests
{
    [Theory]
    [InlineData("1,234.56", 123456)]
    [InlineData("$40", 4000)]
    [InlineData("-12.5", -1250)]
    [InlineData(".07", 7)]
    [InlineData("0.10", 10)]
    [InlineData(" 19.99 ", 1999)]
    public void DollarsToCents_parses_without_floating_point(string text, long cents) =>
        Assert.Equal(cents, Money.DollarsToCents(text));

    [Theory]
    [InlineData("1.234")]
    [InlineData("abc")]
    [InlineData("")]
    [InlineData("1.2.3")]
    public void DollarsToCents_rejects_bad_amounts(string text) =>
        Assert.Throws<FormatException>(() => Money.DollarsToCents(text));

    [Fact]
    public void Summing_cents_is_exact_where_doubles_drift()
    {
        // 0.1 + 0.2 in double is 0.30000000000000004; in cents it is exactly 30.
        Assert.NotEqual(0.3, 0.1 + 0.2);
        Assert.Equal(30, Money.DollarsToCents("0.1") + Money.DollarsToCents("0.2"));
    }

    [Theory]
    [InlineData(424421859, "$4,244,218.59")]
    [InlineData(-714, "-$7.14")]
    [InlineData(5, "$0.05")]
    public void Format_prints_dollars(long cents, string expected) => Assert.Equal(expected, Money.Format(cents));
}
