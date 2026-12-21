using System.Globalization;
using System.Text;

namespace Recon.Core;

/// <summary>Reads the ledger, settlement and known-exception CSVs in data/.</summary>
public static class CsvFiles
{
    public const string LedgerFile = "ledger.csv";
    public const string SettlementsFile = "settlements.csv";
    public const string KnownExceptionsFile = "known-exceptions.csv";

    public static IReadOnlyList<LedgerEntry> ReadLedger(TextReader reader) =>
        Read(reader, ["id", "ref", "date", "amount_cents"], r => new LedgerEntry
        {
            Id = r["id"],
            PaymentRef = r["ref"],
            EntryDate = ParseDate(r["date"]),
            Counterparty = NullIfEmpty(r.Get("counterparty")),
            Method = NullIfEmpty(r.Get("method")),
            AmountCents = Money.ParseCents(r["amount_cents"]),
        });

    public static IReadOnlyList<SettlementRecord> ReadSettlements(TextReader reader) =>
        Read(reader, ["id", "ref", "date", "amount_cents"], r => new SettlementRecord
        {
            Id = r["id"],
            PaymentRef = r["ref"],
            SettledDate = ParseDate(r["date"]),
            BatchId = NullIfEmpty(r.Get("batch")),
            AmountCents = Money.ParseCents(r["amount_cents"]),
        });

    public static IReadOnlyList<KnownException> ReadKnownExceptions(TextReader reader) =>
        Read(reader, ["ref", "category"], r =>
        {
            var category = r["category"];
            if (!Categories.IsException(category))
                throw new FormatException($"Line {r.Line}: unknown category '{category}'");
            return new KnownException(r["ref"], category);
        });

    public static IReadOnlyList<LedgerEntry> ReadLedger(string path) { using var r = File.OpenText(path); return ReadLedger(r); }
    public static IReadOnlyList<SettlementRecord> ReadSettlements(string path) { using var r = File.OpenText(path); return ReadSettlements(r); }
    public static IReadOnlyList<KnownException> ReadKnownExceptions(string path) { using var r = File.OpenText(path); return ReadKnownExceptions(r); }

    static IReadOnlyList<T> Read<T>(TextReader reader, string[] required, Func<Row, T> map)
    {
        var header = ReadRecord(reader) ?? throw new FormatException("Empty file");
        var index = header.Select((h, i) => (h: h.Trim().ToLowerInvariant(), i)).ToDictionary(x => x.h, x => x.i);
        var absent = required.Where(c => !index.ContainsKey(c)).ToList();
        if (absent.Count > 0) throw new FormatException($"Missing column(s): {string.Join(", ", absent)}");

        var rows = new List<T>();
        var line = 1;
        while (ReadRecord(reader) is { } fields)
        {
            line++;
            if (fields.Count == 1 && fields[0].Length == 0) continue; // blank line
            try { rows.Add(map(new Row(index, fields, line))); }
            catch (Exception e) when (e is FormatException or OverflowException)
            {
                throw new FormatException($"Line {line}: {e.Message}", e);
            }
        }
        return rows;
    }

    /// <summary>RFC 4180 record: quoted fields may hold commas, quotes ("") and newlines.</summary>
    internal static List<string>? ReadRecord(TextReader reader)
    {
        if (reader.Peek() < 0) return null;
        var fields = new List<string>();
        var sb = new StringBuilder();
        var quoted = false;
        while (true)
        {
            var c = reader.Read();
            if (quoted)
            {
                if (c < 0) throw new FormatException("Unterminated quoted field");
                if (c == '"')
                {
                    if (reader.Peek() == '"') { reader.Read(); sb.Append('"'); }
                    else quoted = false;
                }
                else sb.Append((char)c);
                continue;
            }
            switch (c)
            {
                case '"' when sb.Length == 0: quoted = true; break;
                case ',': fields.Add(sb.ToString()); sb.Clear(); break;
                case '\r': if (reader.Peek() == '\n') reader.Read(); goto case -1;
                case '\n':
                case -1: fields.Add(sb.ToString()); return fields;
                default: sb.Append((char)c); break;
            }
        }
    }

    static DateOnly ParseDate(string s) => DateOnly.ParseExact(s.Trim(), "yyyy-MM-dd", CultureInfo.InvariantCulture);
    static string? NullIfEmpty(string? s) => string.IsNullOrWhiteSpace(s) ? null : s.Trim();

    sealed class Row(Dictionary<string, int> index, List<string> fields, int line)
    {
        public int Line => line;
        public string this[string column] =>
            Get(column) is { Length: > 0 } v ? v.Trim() : throw new FormatException($"'{column}' is empty");
        public string? Get(string column) =>
            index.TryGetValue(column, out var i) && i < fields.Count ? fields[i] : null;
    }
}
