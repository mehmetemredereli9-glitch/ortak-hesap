using System.Text;
using Microsoft.EntityFrameworkCore;

namespace OrtakHesap.Api;

// Dışa aktarma.
public static class ExportEndpoints
{
    public static void MapExport(this RouteGroupBuilder grp)
    {
        // Dışa aktar: Excel'de açılan CSV (Türkçe Excel için ';' ayraç, UTF-8 BOM, ondalık virgül).
        // Formül enjeksiyonu: = + - @ ile başlayan metin hücresinin başına ' konur (CSV injection).
        grp.MapGet("/export.csv", async (Guid groupId, string? tz, AppDb db) =>
        {
            var people = await db.People.Where(p => p.GroupId == groupId).ToDictionaryAsync(p => p.Id, p => p.Name);
            var rows = await db.Expenses.Where(e => e.GroupId == groupId).OrderBy(e => e.Date)
                .Select(e => new { e.Date, e.Title, e.AmountCents, e.Currency, e.OriginalCents, e.RateE4, e.PayerId, e.Kind, e.Method, e.Category, Parts = e.Participants.OrderBy(p => p.Pos).Select(p => new { p.PersonId, p.ShareCents }).ToList() })
                .ToListAsync();
            // Saat istemcinin diliminde (ör. Europe/Istanbul); tanınmazsa UTC.
            var zone = tz is not null && TimeZoneInfo.TryFindSystemTimeZoneById(tz, out var z) ? z : TimeZoneInfo.Utc;
            static string Cell(string v)
            {
                if (v.Length > 0 && "=+-@\t\r".Contains(v[0])) v = "'" + v;
                return v.Contains(';') || v.Contains('"') || v.Contains('\n') ? $"\"{v.Replace("\"", "\"\"")}\"" : v;
            }
            var tr = System.Globalization.CultureInfo.GetCultureInfo("tr-TR");
            var sb = new StringBuilder($"Tarih ({(zone == TimeZoneInfo.Utc ? "UTC" : zone.Id)});Tür;Açıklama;Tutar (TL);Ödeyen;Yöntem;Kategori;Kimler arasında;Döviz tutarı;Para birimi;Kur\r\n");
            foreach (var e in rows)
                sb.AppendJoin(';', [
                    TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(e.Date, DateTimeKind.Utc), zone).ToString("yyyy-MM-dd HH:mm", tr),
                    e.Kind == "settlement" ? "Ödeme" : "Harcama",
                    Cell(e.Title),
                    (e.AmountCents / 100m).ToString("0.00", tr),
                    Cell(people.GetValueOrDefault(e.PayerId, "?")),
                    label.GetValueOrDefault(e.Method, e.Method), label.GetValueOrDefault(e.Category, e.Category),
                    // Tutarla bölmede kişinin payı parantez içinde.
                    Cell(string.Join(", ", e.Parts.Select(p => people.GetValueOrDefault(p.PersonId, "?") + (p.ShareCents is { } c ? $" ({(c / 100m).ToString("0.00", tr)})" : "")))),
                    e.OriginalCents is { } o ? (o / 100m).ToString("0.00", tr) : "", e.Currency ?? "", e.RateE4 is { } k ? (k / 10000m).ToString("0.00##", tr) : "",
                ]).Append("\r\n");
            return Results.File(Encoding.UTF8.GetPreamble().Concat(Encoding.UTF8.GetBytes(sb.ToString())).ToArray(), "text/csv; charset=utf-8", "ortak-hesap.csv");
        });
    }
}
