using Microsoft.EntityFrameworkCore;

namespace OrtakHesap.Api;

// Ziyaretçiye özel geçici demo hesapları. Açılış anı e-posta alanında durur ("demo-20261219140500-…"). Adreste @
// olmadığı için kayıt formuyla böyle bir hesap açılamaz, gerçek hesaplar da demo sanılmaz.
public static class Demo
{
    static string Prefix(DateTime at) => $"demo-{at:yyyyMMddHHmmss}";
    public static string NewEmail(DateTime now) => $"{Prefix(now)}-{Guid.NewGuid():N}";
    public static IQueryable<User> Users(AppDb db) => db.Users.Where(u => u.Email.StartsWith("demo-") && !u.Email.Contains("@"));

    public static async Task DeleteOlderThan(AppDb db, DateTime limit)
    {
        var cutoff = Prefix(limit);
        var old = await Users(db).Where(u => string.Compare(u.Email, cutoff) < 0).Select(u => u.Id).ToListAsync();
        if (old.Count == 0) return;
        // Demo hesabı başka gruba katılamaz, yani bunlar demonun kendi grupları. Davetle gerçek biri girdiyse grup kalır.
        var groups = await db.Groups
            .Where(g => db.Activities.Any(a => a.GroupId == g.Id && old.Contains(a.UserId)) && g.Members.All(m => old.Contains(m.UserId)))
            .Select(g => g.Id).ToListAsync();
        await using var tx = await db.Database.BeginTransactionAsync();
        await db.DeleteExpensesOf(groups); // önce: harcamadaki kişi silinemez
        await db.Groups.Where(g => groups.Contains(g.Id)).ExecuteDeleteAsync();
        await db.Users.Where(u => old.Contains(u.Id) && !db.Activities.Any(a => a.UserId == u.Id)
            && !db.People.Any(p => p.UserId == u.Id) && !db.Members.Any(m => m.UserId == u.Id)).ExecuteDeleteAsync();
        // Gerçek biri katıldığı için kalan grubun demo hesapları: oturumları kapanır, demo yerlerinden sayılmaz.
        await db.Sessions.Where(s => old.Contains(s.UserId)).ExecuteDeleteAsync();
        await db.Users.Where(u => old.Contains(u.Id)).ExecuteUpdateAsync(u => u.SetProperty(x => x.Email, x => "eski-" + x.Email));
        await tx.CommitAsync();
    }
}
