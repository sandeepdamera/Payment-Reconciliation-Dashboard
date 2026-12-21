using System.Globalization;

namespace Recon.Core;

/// <summary>Whole-cent parsing. Amounts never pass through float or double.</summary>
public static class Money
{
    /// <summary>Parses "1,234.56", "-12.5", "$40" or "40" (dollars) into cents. Fractions past two places are rejected.</summary>
    public static long DollarsToCents(string text)
    {
        var s = text.Trim().Replace("$", "").Replace(",", "");
        var negative = s.StartsWith('-');
        if (negative) s = s[1..];
        var parts = s.Split('.');
        if (parts.Length > 2 || (parts[0].Length == 0 && (parts.Length == 1 || parts[1].Length == 0)))
            throw new FormatException($"Not an amount: '{text}'");
        var whole = parts[0].Length == 0 ? 0 : long.Parse(parts[0], NumberStyles.None, CultureInfo.InvariantCulture);
        var frac = parts.Length == 2 ? parts[1] : "";
        if (frac.Length > 2) throw new FormatException($"More than two decimal places: '{text}'");
        var cents = checked(whole * 100 + (frac.Length == 0 ? 0 : long.Parse(frac.PadRight(2, '0'), NumberStyles.None, CultureInfo.InvariantCulture)));
        return negative ? -cents : cents;
    }

    public static long ParseCents(string text) =>
        long.Parse(text.Trim(), NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture);

    public static string Format(long cents) =>
        (cents < 0 ? "-" : "") + "$" + (Math.Abs(cents) / 100).ToString("N0", CultureInfo.InvariantCulture) + "." + (Math.Abs(cents) % 100).ToString("00", CultureInfo.InvariantCulture);
}
