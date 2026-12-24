using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace OrtakHesap.Api;

// Grup, üyelik ve kişi kuralları.
public static class GroupService
{
    internal const string RenamedPrefix = "Yeni ad: ";

    internal const string RemovedName = "Silinen üye";
    internal const int MaxPeople = 50; // gruptaki kişi; sınırsız olursa tek harcama binlerce satır yazar ve küçük veritabanını doldurur

    // Grup ve kişi adı: boş olamaz, en fazla 50 karakter. Uygunsa null döner ve name kırpılmış hâlidir.
    internal static Result? BadName(string? raw, string message, out string name)
    {
        name = raw?.Trim() ?? "";
        return name.Length is 0 or > 50 ? Result.Invalid(message) : null;
    }

    // Boş tutar "sınır yok" demektir; o yüzden null geçerlidir.
    internal static Result? BadAmount(long? cents) => cents is <= 0 or > MaxAmountCents ? Result.Invalid("Tutar 0'dan büyük olmalı") : null;

    // Grupları bütün kayıtları ve fişleriyle siler.
    internal static async Task DeleteGroups(AppDb db, IQueryable<Group> groups)
    {
        var ids = await groups.Select(g => g.Id).ToListAsync();
        await db.DeleteExpensesOf(ids); // önce: harcamadaki kişi silinemez
        await db.Groups.Where(g => ids.Contains(g.Id)).ExecuteDeleteAsync();
    }

    internal static bool SameName(string a, string b) =>
        string.Compare(a, b, System.Globalization.CultureInfo.GetCultureInfo("tr-TR"), System.Globalization.CompareOptions.IgnoreCase) == 0;

    // Aynı adlı iki kişi ayırt edilemez, ödeme yanlış kişiye yazılır: ikincisi "Mehmet (2)" olur.
    internal static string FreeName(IReadOnlyCollection<string> taken, string name)
    {
        var free = name;
        for (var n = 2; taken.Any(t => SameName(t, free)); n++) free = $"{(name.Length > 45 ? name[..45] : name)} ({n})";
        return free;
    }

    internal static Task<List<string>> PeopleNames(AppDb db, Guid groupId) => db.People.Where(p => p.GroupId == groupId).Select(p => p.Name).ToListAsync();
    internal static Result TooManyPeople() => Result.Conflict($"Bir grupta en fazla {MaxPeople} kişi olabilir");

    // Aynı anahtarla gelen işler sırayla yapılır; kilit veritabanında olduğu için birden çok sunucuda da geçerlidir ve işlem
    // bitince kendiliğinden bırakılır. SQLite'ta (geliştirme) yazma işlemi zaten bütün veritabanını kilitler (BEGIN IMMEDIATE).
    internal static async Task<IDbContextTransaction> OneAtATime(AppDb db, string key)
    {
        var tx = await db.Database.BeginTransactionAsync();
        if (db.Database.IsNpgsql()) await db.Database.ExecuteSqlAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key}, 0))");
        return tx;
    }

    // Grubun defterini değiştiren işler (kayıt ekleme, düzenleme, silme ve itiraz, kişi silme ve birleştirme, katılma) aynı grupta sırayla yapılır:
    // kontrol ile yazma arasında kişi silinmesin, aynı kayıt iki kez açılmasın. Başka grupları bekletmez.
    internal static Task<IDbContextTransaction> LockGroup(AppDb db, Guid groupId) => OneAtATime(db, $"grup-{groupId}");

    // Hesapsız kişiyi kullanıcıya bağlar; aynı anda iki kişi aynı adı seçerse yalnız ilki alır. Hata yoksa null.
    internal static async Task<Result?> Claim(AppDb db, Guid groupId, Guid personId, Guid userId)
    {
        var person = await db.People.AsNoTracking().FirstOrDefaultAsync(p => p.Id == personId && p.GroupId == groupId);
        if (person is null || await db.People.Where(p => p.Id == personId && p.UserId == null)
            .ExecuteUpdateAsync(s => s.SetProperty(p => p.UserId, (Guid?)userId)) == 0)
            return Result.Conflict("Bu kişi artık seçilemiyor. Listeyi yenileyip yeniden dene.");
        Log(db, groupId, userId, "person_claimed", person.Name);
        return null;
    }

    // old kişisinin bütün kayıtlarını target'a geçirir ve old'u siler. Fişler belleğe alınmasın diye harcamalar yüklenmez.
    internal static async Task Merge(AppDb db, Guid groupId, Guid old, Guid target, Guid userId)
    {
        // İkisi arasındaki ödeme, kişinin kendine ödemesi olurdu; birleşince etkisi sıfırdır.
        var self = await db.Expenses.Where(e => e.Kind == "settlement" && (e.PayerId == old && e.Participants.Any(p => p.PersonId == target)
            || e.PayerId == target && e.Participants.Any(p => p.PersonId == old))).Select(e => new { e.Id, e.Title, e.AmountCents }).ToListAsync();
        var selfIds = self.Select(x => x.Id).ToList();
        foreach (var x in self) Log(db, groupId, userId, "settlement_deleted", x.Title, x.AmountCents, id: x.Id);
        await db.Participants.Where(p => selfIds.Contains(p.ExpenseId)).ExecuteDeleteAsync();
        foreach (var id in selfIds) await db.Database.ExecuteSqlAsync($"DELETE FROM \"Expenses\" WHERE \"Id\" = {id}");

        // Açık kalmış düzenleme formları eski kişiyi geri yazmasın: sürüm artar.
        await db.Expenses.Where(e => e.PayerId == old || e.Participants.Any(p => p.PersonId == old)).ExecuteUpdateAsync(s => s.SetProperty(e => e.Version, e => e.Version + 1));
        await db.Expenses.Where(e => e.PayerId == old).ExecuteUpdateAsync(s => s.SetProperty(e => e.PayerId, target));

        // İkisi de aynı harcamadaysa paylar toplanır. Eşit bölüşümde önce herkesin bugünkü payı yazılır (istemcideki splitCents ile aynı).
        var both = await db.Expenses.Where(e => e.Participants.Any(p => p.PersonId == old) && e.Participants.Any(p => p.PersonId == target))
            .Select(e => new { e.Id, e.AmountCents }).ToListAsync();
        var bothIds = both.Select(x => x.Id).ToList();
        var parts = (await db.Participants.Where(p => bothIds.Contains(p.ExpenseId)).ToListAsync()).ToLookup(p => p.ExpenseId);
        foreach (var e in both)
        {
            var list = parts[e.Id].OrderBy(p => p.Pos).ToList();
            if (list.All(p => p.ShareCents is null))
                for (var i = 0; i < list.Count; i++) list[i].ShareCents = e.AmountCents / list.Count + (i < e.AmountCents % list.Count ? 1 : 0);
            var (from, to) = (list.First(p => p.PersonId == old), list.First(p => p.PersonId == target));
            to.ShareCents = (to.ShareCents ?? 0) + (from.ShareCents ?? 0);
            db.Participants.Remove(from);
        }
        await db.SaveChangesAsync();
        await db.Participants.Where(p => p.PersonId == old).ExecuteUpdateAsync(s => s.SetProperty(p => p.PersonId, target));
        var limit = await db.People.Where(p => p.Id == old).Select(p => p.LimitCents).FirstAsync();
        await db.People.Where(p => p.Id == target && p.LimitCents == null).ExecuteUpdateAsync(s => s.SetProperty(p => p.LimitCents, limit));
        await db.People.Where(p => p.Id == old).ExecuteDeleteAsync();
    }

    // Grubun yöneticisi: üyeliği en eski olan (grubu kuran; ayrılırsa sıradaki). Üyeyi yalnız o çıkarabilir.
    // Son katılışa bakılır: ayrılıp dönen kurucu sıranın sonuna geçer.
    internal static Task<Guid?> Owner(AppDb db, Guid groupId) => db.Activities
        .Where(a => a.GroupId == groupId && (a.Kind == "group_created" || a.Kind == "member_joined") && db.Members.Any(m => m.GroupId == groupId && m.UserId == a.UserId))
        .GroupBy(a => a.UserId).OrderBy(x => x.Max(a => a.At)).Select(x => (Guid?)x.Key).FirstOrDefaultAsync();

    // Geçmişte ve dışa aktarımda tutarın yazılışı; değer yoksa (ör. bütçe kalkmış) "yok".
    internal static readonly System.Globalization.CultureInfo tr = System.Globalization.CultureInfo.GetCultureInfo("tr-TR");
    internal static string Tl(long? cents) => cents is { } c ? (c / 100m).ToString("#,##0.00", tr) + "\u00a0₺" : "yok";

    internal static void Log(AppDb db, Guid groupId, Guid userId, string kind, string? title = null, long? cents = null, string? detail = null, Guid? id = null) =>
        db.Activities.Add(new Activity { Id = id ?? Guid.NewGuid(), GroupId = groupId, UserId = userId, Kind = kind, Title = title, AmountCents = cents, Detail = detail });
}
