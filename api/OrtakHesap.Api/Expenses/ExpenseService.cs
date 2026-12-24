using Microsoft.EntityFrameworkCore;

namespace OrtakHesap.Api;

// Harcama ve ödeme kuralları: doğrulama, ekleme, geçmişte görünecek ayrıntı.
public static class ExpenseService
{
    internal static readonly string[] kinds = ["expense", "settlement"], methods = ["card", "cash", "transfer"],
        categories = ["market", "food", "bills", "rent", "transport", "fun", "other"];

    internal const long MaxAmountCents = 100_000_000_000; // 1 milyar ₺; JS'in güvenli tam sayı sınırının çok altında

    internal const long MaxRateE4 = 100_000_000; // 1 birim en çok 10.000 ₺
    internal static readonly Dictionary<string, string> currencies = new() { ["USD"] = "$", ["EUR"] = "€", ["GBP"] = "£", ["CHF"] = "CHF", ["SEK"] = "SEK", ["GEL"] = "₾", ["AZN"] = "₼" };

    // ₺ karşılığı, yarım kuruş yukarı. İstemcideki toLira ile aynı (src/domain/currency.ts).
    public static long ToLira(long cents, long rateE4) => (long)(((Int128)cents * rateE4 + 5000) / 10000);

    // İstekteki döviz; ₺ ise üçü de boş.
    static (string?, long?, long?) Foreign(ExpenseReq r) => r.Currency is null or "TRY" ? (null, null, null) : (r.Currency, r.OriginalCents, r.RateE4);

    // Dövizi bilmeyen eski uygulama alanı göndermez: tutar aynıysa döviz bilgisi kalır, değiştiyse artık doğru olmadığı için silinir.
    internal static void SetForeign(Expense e, ExpenseReq r)
    {
        if (r.Currency is null && r.AmountCents == e.AmountCents) return;
        (e.Currency, e.OriginalCents, e.RateE4) = Foreign(r);
    }

    static string ForeignText(Expense e) => e.Currency is null ? "yok"
        : $"{(e.OriginalCents!.Value / 100m).ToString("#,##0.00", tr)}\u00a0{currencies[e.Currency]} × {(e.RateE4!.Value / 10000m).ToString("0.00##", tr)}";

    internal const string changedBeforeDelete = "Bu kayıt sen silerken değişti. Güncel hâline bakıp yeniden deneyin.";
    internal const string changedMeanwhile = "Bu kayıt sen düzenlerken değişti. Geri dönüp güncel hâlini açın, sonra yeniden deneyin.";

    // Geçmişte görünecek ayrıntı: sonradan silinse ya da değişse de kimin ödediği ve kimin ne kadar payı olduğu okunur.
    // Sondaki Paylar/Alan, düzenlemede neyin değiştiğini bulmak için karşılaştırılır.
    internal static List<(string Name, string Value)> Describe(Expense e, AppDb db, Dictionary<Guid, string> names)
    {
        var parts = e.Participants.Where(p => db.Entry(p).State != EntityState.Deleted).OrderBy(p => p.Pos).ToList();
        var who = string.Join(", ", parts.Select(p => names.GetValueOrDefault(p.PersonId, "?") + (p.ShareCents is { } c ? $" {Tl(c)}" : "")));
        var zone = TimeZoneInfo.TryFindSystemTimeZoneById("Europe/Istanbul", out var z) ? z : TimeZoneInfo.Utc;
        return
        [
            ("Ad", e.Title), ("Tutar", Tl(e.AmountCents)), ("Döviz", ForeignText(e)), ("Ödeyen", names.GetValueOrDefault(e.PayerId, "?")),
            e.Kind == "settlement" ? ("Alan", who) : ("Paylar", who + (parts.Any(p => p.ShareCents != null) ? "" : " (eşit)")),
            ("Yöntem", label[e.Method]), ("Kategori", label[e.Category]),
            ("Tarih", TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(e.Date, DateTimeKind.Utc), zone).ToString("d MMMM yyyy", tr)),
        ];
    }
    internal static async Task<string> Detail(Expense e, AppDb db) =>
        Lines(Describe(e, db, await Names(db, e.GroupId)).Where(x => x.Name is "Ödeyen" or "Alan" or "Paylar" or "Tarih" || x is { Name: "Döviz", Value: not "yok" }).Select(x => $"{x.Name}: {x.Value}"));
    internal static Task<Dictionary<Guid, string>> Names(AppDb db, Guid groupId) => db.People.Where(p => p.GroupId == groupId).ToDictionaryAsync(p => p.Id, p => p.Name);
    internal static string Lines(IEnumerable<string> lines) => string.Join('\n', lines) is { Length: > 2000 } s ? s[..2000] + "…" : string.Join('\n', lines);

    // Ekleme ve düzenleme aynı kurallardan geçer; hata yoksa null.
    internal static async Task<Result?> Invalid(Guid groupId, ExpenseReq r, AppDb db)
    {
        var ids = r.ParticipantIds ?? [];
        if ((r.Title?.Trim() ?? "").Length is 0 or > 100) return Result.Invalid("Açıklama girin");
        if (BadAmount(r.AmountCents) is { } bad) return bad;
        if (!kinds.Contains(r.Kind) || !methods.Contains(r.Method) || !categories.Contains(r.Category)) return Result.Invalid("Geçersiz tür, yöntem veya kategori");
        if (r.Currency is not (null or "TRY") && (r.Kind != "expense" || !currencies.ContainsKey(r.Currency) || r.OriginalCents is not (> 0 and <= MaxAmountCents)
            || r.RateE4 is not (> 0 and <= MaxRateE4) || ToLira(r.OriginalCents.Value, r.RateE4.Value) != r.AmountCents))
            return Result.Invalid("Para birimi, kur ya da ₺ karşılığı geçersiz");
        if (ids.Length == 0 || ids.Distinct().Count() != ids.Length) return Result.Invalid("Katılımcılar boş veya tekrarlı");
        if (r.Kind == "settlement" && (ids.Length != 1 || ids[0] == r.PayerId)) return Result.Invalid("Ödeme tek bir başka kişiye yapılır");
        var groupPeople = await db.People.Where(p => p.GroupId == groupId).Select(p => p.Id).ToListAsync();
        if (!groupPeople.Contains(r.PayerId) || ids.Any(id => !groupPeople.Contains(id))) return Result.Invalid("Ödeyen ve katılımcılar bu grubun kişileri olmalı");
        if (r.Shares is { } sh && (r.Kind != "expense" || sh.Length != ids.Length || sh.Any(x => x is < 0 or > MaxAmountCents) || sh.Sum() != r.AmountCents))
            return Result.Invalid("Kişi başı tutarların toplamı harcama tutarına eşit olmalı");
        return null;
    }

    // Ödeyen ve alan aynı anda "Ödendi"ye basarsa ödeme iki kez kaydedilip bakiye ters dönmesin: kontrol ve kayıt sırayla yapılır.
    // İkisi de internetsizse arada saatler olabilir: onay sorabilen uygulama (Confirmed: false) son 7 güne bakar,
    // kullanıcı "ayrı ödeme" derse Confirmed: true gelir. Alanı göndermeyen eski uygulama onay soramaz, onda 10 dakika.
    internal static readonly TimeSpan sameSettlement = TimeSpan.FromMinutes(10), maybeSameSettlement = TimeSpan.FromDays(7);

    internal static bool ValidDate(DateTime utc) => utc <= DateTime.UtcNow.AddMinutes(5) && utc >= DateTime.UtcNow.AddDays(-366);

    // Kimliği istemci üretebilir (internetsiz eklenen harcama). Aynı kimlik tekrar gelirse (bağlantı koptu, istemci yeniden
    // denedi) ikinci kayıt açılmaz: idempotent. Silinen kaydın kimliği geçmişte durur (Delete): silinen harcama geri gelmesin.
    internal static async Task<Result?> AlreadyAdded(Guid groupId, Guid? id, AppDb db)
    {
        if (id is null) return null;
        var owner = await db.Expenses.Where(x => x.Id == id).Select(x => (Guid?)x.GroupId).FirstOrDefaultAsync()
            ?? await db.Activities.Where(a => a.Id == id).Select(a => (Guid?)a.GroupId).FirstOrDefaultAsync();
        return owner is null ? null : owner == groupId ? Result.Of(new { Id = id }) : Result.Conflict("Bu kimlik kullanılıyor");
    }

    internal static async Task<Result> AddExpense(Guid groupId, ExpenseReq r, Guid uid, AppDb db)
    {
        // Bir yıldan eski tarih sessizce bugüne çekilmez: kayıt yanlış aya yazılırdı. İleri tarih cihaz saatinin kaymasıdır, şimdi yazılır.
        if (r.Date is { } old && old.ToUniversalTime() < DateTime.UtcNow.AddDays(-366)) return Result.Invalid("Tarih bugün ya da son bir yıl içinde olmalı");
        var title = r.Title!.Trim();
        var ids = r.ParticipantIds!;
        var e = new Expense
        {
            Id = r.Id ?? Guid.NewGuid(),
            // İnternetsiz eklenen harcama kendi saatini taşır; gelecek tarih yerine şimdi yazılır.
            Date = r.Date is { } d && d.ToUniversalTime() is var du && ValidDate(du) ? du : DateTime.UtcNow,
            GroupId = groupId, Title = title, AmountCents = r.AmountCents, PayerId = r.PayerId,
            Kind = r.Kind!, Method = r.Method!, Category = r.Category!, // yukarıda listelerle doğrulandı
            Participants = ids.Select((id, pos) => new ExpenseParticipant { PersonId = id, Pos = pos, ShareCents = r.Shares?[pos] }).ToList(),
        };
        (e.Currency, e.OriginalCents, e.RateE4) = Foreign(r);
        if (e.Kind == "settlement" && r.Confirmed != true)
        {
            var window = r.Confirmed is null ? sameSettlement : maybeSameSettlement;
            var (from, to, receiver) = (e.Date - window, e.Date + window, ids[0]);
            if (await db.Expenses.AnyAsync(x => x.GroupId == groupId && x.Kind == "settlement" && x.PayerId == e.PayerId && x.AmountCents == e.AmountCents
                && x.Date > from && x.Date < to && x.Participants.Any(p => p.PersonId == receiver)))
                return Result.Conflict(r.Confirmed == false ? "Bu ödeme zaten kaydedilmiş olabilir: aynı kişiler arasında, bir hafta içinde, aynı tutarda bir ödeme var." : "Bu ödeme az önce zaten kaydedildi. Aynı tutarda ikinci bir ödemeyse 10 dakika sonra ekleyin.");
        }
        db.Expenses.Add(e);
        Log(db, groupId, uid, e.Kind == "settlement" ? "settlement_added" : "expense_added", e.Title, e.AmountCents, await Detail(e, db));
        await db.SaveChangesAsync();
        return Result.Of(new { e.Id });
    }
}
