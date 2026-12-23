using System.Security.Claims;
using Microsoft.EntityFrameworkCore;

namespace OrtakHesap.Api;

// Harcama ve ödeme kuralları: doğrulama, ekleme, geçmişte görünecek ayrıntı.
public static class ExpenseService
{
    internal static readonly string[] kinds = ["expense", "settlement"], methods = ["card", "cash", "transfer"],
        categories = ["market", "food", "bills", "rent", "transport", "fun", "other"];

    internal const long MaxAmountCents = 100_000_000_000; // 1 milyar ₺; JS'in güvenli tam sayı sınırının çok altında

    internal const string changedBeforeDelete = "Bu kayıt sen silerken değişti. Güncel hâline bakıp yeniden deneyin.";
    internal const string changedMeanwhile = "Bu kayıt sen düzenlerken değişti. Geri dönüp güncel hâlini açın, sonra yeniden deneyin.";

    // Geçmişte görünecek ayrıntı: sonradan silinse ya da değişse de kimin ödediği ve kimin ne kadar payı olduğu okunur.
    // Sondaki Paylar/Alan, düzenlemede neyin değiştiğini bulmak için karşılaştırılır.
    internal static List<(string Name, string Value)> Describe(Expense e, AppDb db, Dictionary<Guid, string> names)
    {
        var tr = System.Globalization.CultureInfo.GetCultureInfo("tr-TR");
        string Tl(long cents) => (cents / 100m).ToString("#,##0.00", tr) + "\u00a0₺";
        var parts = e.Participants.Where(p => db.Entry(p).State != EntityState.Deleted).OrderBy(p => p.Pos).ToList();
        var who = string.Join(", ", parts.Select(p => names.GetValueOrDefault(p.PersonId, "?") + (p.ShareCents is { } c ? $" {Tl(c)}" : "")));
        var zone = TimeZoneInfo.TryFindSystemTimeZoneById("Europe/Istanbul", out var z) ? z : TimeZoneInfo.Utc;
        return
        [
            ("Ad", e.Title), ("Tutar", Tl(e.AmountCents)), ("Ödeyen", names.GetValueOrDefault(e.PayerId, "?")),
            e.Kind == "settlement" ? ("Alan", who) : ("Paylar", who + (parts.Any(p => p.ShareCents != null) ? "" : " (eşit)")),
            ("Yöntem", label[e.Method]), ("Kategori", label[e.Category]),
            ("Tarih", TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(e.Date, DateTimeKind.Utc), zone).ToString("d MMMM yyyy", tr)),
        ];
    }
    internal static async Task<string> Detail(Expense e, AppDb db) =>
        Lines(Describe(e, db, await Names(db, e.GroupId)).Where(x => x.Name is "Ödeyen" or "Alan" or "Paylar" or "Tarih").Select(x => $"{x.Name}: {x.Value}"));
    internal static Task<Dictionary<Guid, string>> Names(AppDb db, Guid groupId) => db.People.Where(p => p.GroupId == groupId).ToDictionaryAsync(p => p.Id, p => p.Name);
    internal static string Lines(IEnumerable<string> lines) => string.Join('\n', lines) is { Length: > 2000 } s ? s[..2000] + "…" : string.Join('\n', lines);

    // Ekleme ve düzenleme aynı kurallardan geçer; hata yoksa null.
    internal static async Task<IResult?> Invalid(Guid groupId, ExpenseReq r, AppDb db)
    {
        var ids = r.ParticipantIds ?? [];
        if ((r.Title?.Trim() ?? "").Length is 0 or > 100) return Error("Açıklama girin");
        if (r.AmountCents is <= 0 or > MaxAmountCents) return Error("Tutar 0'dan büyük olmalı");
        if (!kinds.Contains(r.Kind) || !methods.Contains(r.Method) || !categories.Contains(r.Category)) return Error("Geçersiz tür, yöntem veya kategori");
        if (ids.Length == 0 || ids.Distinct().Count() != ids.Length) return Error("Katılımcılar boş veya tekrarlı");
        if (r.Kind == "settlement" && (ids.Length != 1 || ids[0] == r.PayerId)) return Error("Ödeme tek bir başka kişiye yapılır");
        var groupPeople = await db.People.Where(p => p.GroupId == groupId).Select(p => p.Id).ToListAsync();
        if (!groupPeople.Contains(r.PayerId) || ids.Any(id => !groupPeople.Contains(id))) return Error("Ödeyen ve katılımcılar bu grubun kişileri olmalı");
        if (r.Shares is { } sh && (r.Kind != "expense" || sh.Length != ids.Length || sh.Any(x => x is < 0 or > MaxAmountCents) || sh.Sum() != r.AmountCents))
            return Error("Kişi başı tutarların toplamı harcama tutarına eşit olmalı");
        return null;
    }

    // Ödeyen ve alan aynı anda "Ödendi"ye basarsa ödeme iki kez kaydedilip bakiye ters dönmesin: kontrol ve kayıt sırayla yapılır.
    // İkisi de internetsizse arada saatler olabilir: onay sorabilen uygulama (Confirmed: false) son 7 güne bakar,
    // kullanıcı "ayrı ödeme" derse Confirmed: true gelir. Alanı göndermeyen eski uygulama onay soramaz, onda 10 dakika.
    internal static readonly TimeSpan sameSettlement = TimeSpan.FromMinutes(10), maybeSameSettlement = TimeSpan.FromDays(7);

    internal static bool ValidDate(DateTime utc) => utc <= DateTime.UtcNow.AddMinutes(5) && utc >= DateTime.UtcNow.AddDays(-366);

    internal static async Task<IResult> AddExpense(Guid groupId, ExpenseReq r, ClaimsPrincipal u, AppDb db)
    {
        // Kimliği istemci üretebilir (internetsiz eklenen harcama). Aynı kimlik tekrar gelirse (bağlantı koptu,
        // istemci yeniden denedi) ikinci kayıt açılmaz: idempotent.
        if (r.Id is { } cid && await db.Expenses.Where(x => x.Id == cid).Select(x => (Guid?)x.GroupId).FirstOrDefaultAsync() is { } owner)
            return owner == groupId ? Results.Ok(new { Id = cid }) : Error("Bu kimlik kullanılıyor", 409);
        // Silinen kaydın kimliği geçmişte durur (Delete): cevabı kaybolan ekleme yeniden gelirse, arada silinen harcama geri gelmesin.
        if (r.Id is { } old && await db.Activities.Where(a => a.Id == old).Select(a => (Guid?)a.GroupId).FirstOrDefaultAsync() is { } where)
            return where == groupId ? Results.Ok(new { Id = old }) : Error("Bu kimlik kullanılıyor", 409);
        var title = r.Title!.Trim();
        var ids = r.ParticipantIds!;
        var e = new Expense
        {
            Id = r.Id ?? Guid.NewGuid(),
            // İnternetsiz eklenen harcama kendi saatini taşır; gelecek ya da bir yıldan eski tarih yerine şimdi yazılır.
            Date = r.Date is { } d && d.ToUniversalTime() is var du && ValidDate(du) ? du : DateTime.UtcNow,
            GroupId = groupId, Title = title, AmountCents = r.AmountCents, PayerId = r.PayerId,
            Kind = r.Kind!, Method = r.Method!, Category = r.Category!, // yukarıda listelerle doğrulandı
            Participants = ids.Select((id, pos) => new ExpenseParticipant { PersonId = id, Pos = pos, ShareCents = r.Shares?[pos] }).ToList(),
        };
        if (e.Kind == "settlement" && r.Confirmed != true)
        {
            var window = r.Confirmed is null ? sameSettlement : maybeSameSettlement;
            var (from, to, receiver) = (e.Date - window, e.Date + window, ids[0]);
            if (await db.Expenses.AnyAsync(x => x.GroupId == groupId && x.Kind == "settlement" && x.PayerId == e.PayerId && x.AmountCents == e.AmountCents
                && x.Date > from && x.Date < to && x.Participants.Any(p => p.PersonId == receiver)))
                return Error(r.Confirmed == false ? "Bu ödeme zaten kaydedilmiş olabilir: aynı kişiler arasında, bir hafta içinde, aynı tutarda bir ödeme var." : "Bu ödeme az önce zaten kaydedildi. Aynı tutarda ikinci bir ödemeyse 10 dakika sonra ekleyin.", 409);
        }
        db.Expenses.Add(e);
        Log(db, groupId, UserId(u), e.Kind == "settlement" ? "settlement_added" : "expense_added", e.Title, e.AmountCents, await Detail(e, db));
        await db.SaveChangesAsync();
        return Results.Ok(new { e.Id });
    }
}
