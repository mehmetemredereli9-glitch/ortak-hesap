using Microsoft.EntityFrameworkCore;

namespace OrtakHesap.Api;

// Kişi işlemleri: ekleme, ad, limit, çıkarma, hesaba bağlama.
public static class PeopleService
{
    internal static async Task<Result> Add(Guid groupId, NameReq r, Guid uid, AppDb db)
    {
        if (BadName(r.Name, "İsim girin", out var name) is { } bad) return bad;
        await using var tx = await LockGroup(db, groupId);
        var names = await PeopleNames(db, groupId);
        if (names.Any(n => SameName(n, name))) return Result.Conflict("Bu isim zaten var");
        if (names.Count >= MaxPeople) return TooManyPeople();
        var person = new Person { GroupId = groupId, Name = name };
        db.People.Add(person);
        Log(db, groupId, uid, "person_added", person.Name);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Result.Of(new { person.Id, person.Name });
    }

    // Ad düzeltme: hesapsız kişininkini her üye, hesabı olanınkini kendisi ya da grubu kuran. Hesabın adı değişmez, yalnız bu gruptaki.
    internal static async Task<Result> Rename(Guid groupId, Guid id, NameReq r, Guid uid, AppDb db)
    {
        if (BadName(r.Name, "İsim girin", out var name) is { } bad) return bad;
        await using var tx = await LockGroup(db, groupId);
        var person = await db.People.FirstOrDefaultAsync(p => p.Id == id && p.GroupId == groupId);
        if (person is null) return Result.NotFound();
        if (person.UserId is { } owner && owner != uid && await Owner(db, groupId) != uid) return Result.Forbidden("Bu adı yalnız kişinin kendisi ya da grubu kuran değiştirebilir");
        if (person.Name == name) return Result.Done;
        if (await db.People.Where(p => p.GroupId == groupId && p.Id != id).Select(p => p.Name).ToListAsync() is var others && others.Any(n => SameName(n, name))) return Result.Conflict("Bu isim zaten var");
        Log(db, groupId, uid, "person_renamed", person.Name, detail: RenamedPrefix + name);
        person.Name = name;
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Result.Done;
    }

    // Kişinin payı için aylık sınır; boş gönderilirse kalkar.
    internal static async Task<Result> SetLimit(Guid groupId, Guid id, AmountReq r, Guid uid, AppDb db)
    {
        if (BadAmount(r.AmountCents) is { } bad) return bad;
        var person = await db.People.FirstOrDefaultAsync(p => p.Id == id && p.GroupId == groupId);
        if (person is null) return Result.NotFound();
        if (person.LimitCents == r.AmountCents) return Result.Done;
        var old = person.LimitCents;
        person.LimitCents = r.AmountCents;
        Log(db, groupId, uid, "person_limit_set", person.Name, r.AmountCents, $"Limit: {Tl(old)} → {Tl(r.AmountCents)}");
        await db.SaveChangesAsync();
        return Result.Done;
    }

    internal static async Task<Result> Delete(Guid groupId, Guid id, Guid uid, AppDb db)
    {
        await using var tx = await LockGroup(db, groupId);
        var person = await db.People.FirstOrDefaultAsync(p => p.Id == id && p.GroupId == groupId);
        if (person is null) return Result.NotFound();
        if (person.UserId is not null && await db.Members.AnyAsync(m => m.GroupId == groupId && m.UserId == person.UserId)) return Result.Conflict("Grup üyesi silinemez");
        if (await db.Expenses.AnyAsync(e => e.PayerId == id) || await db.Participants.AnyAsync(p => p.PersonId == id))
            return Result.Conflict("Kişinin harcaması var");
        db.People.Remove(person);
        Log(db, groupId, uid, "person_deleted", person.Name);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Result.Done;
    }

    // Üyeyi gruptan çıkar (yalnız yönetici). Harcamaları defterde kalır. Davet kodu da iptal olur, aynı kodla geri giremez;
    // yeni kodla dönerse eski kişisine bağlanır.
    internal static async Task<Result> RemoveMember(Guid groupId, Guid id, Guid uid, AppDb db)
    {
        if (await Owner(db, groupId) != uid) return Result.Forbidden("Üyeyi yalnız grubu kuran çıkarabilir");
        var person = await db.People.FirstOrDefaultAsync(p => p.Id == id && p.GroupId == groupId);
        if (person?.UserId is not { } target) return Result.NotFound();
        if (target == uid) return Result.Invalid("Kendini çıkaramazsın; gruptan ayrılabilirsin");
        await using var tx = await LockGroup(db, groupId); // aynı anda eski kodla yeniden katılmasın
        if (await db.Members.Where(m => m.GroupId == groupId && m.UserId == target).ExecuteDeleteAsync() == 0) return Result.NotFound();
        await db.Invites.Where(i => i.GroupId == groupId).ExecuteDeleteAsync();
        Log(db, groupId, uid, "member_removed", person.Name);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Result.Done;
    }

    // Hesapsız kişi evden ayrıldı ya da döndü: kayıtları kalır, yeni harcamada kendiliğinden seçilmez.
    internal static async Task<Result> SetLeft(Guid groupId, Guid id, LeftReq r, Guid uid, AppDb db)
    {
        var person = await db.People.FirstOrDefaultAsync(p => p.Id == id && p.GroupId == groupId);
        if (person is null) return Result.NotFound();
        if (person.UserId is not null) return Result.Conflict("Hesabı olan kişi gruptan kendisi ayrılır ya da grubu kuran çıkarır");
        if (person.Left == r.Left) return Result.Done;
        person.Left = r.Left;
        Log(db, groupId, uid, r.Left ? "person_left" : "person_returned", person.Name);
        await db.SaveChangesAsync();
        return Result.Done;
    }

    // Katılırken yanlış ada basan kişi düzeltsin: hesap o addan ayrılır, ad kayıtlarıyla birlikte sahipsiz kalır ve gerçek
    // sahibi seçebilir. Kendisi ya da grubu kuran yapabilir. Hâlâ üyeyse kendi adıyla yeni bir kişi açılır.
    internal static async Task<Result> Unlink(Guid groupId, Guid id, Guid uid, AppDb db)
    {
        await using var tx = await LockGroup(db, groupId);
        var person = await db.People.AsNoTracking().FirstOrDefaultAsync(p => p.Id == id && p.GroupId == groupId);
        if (person?.UserId is not { } target) return Result.NotFound();
        if (target != uid && await Owner(db, groupId) != uid) return Result.Forbidden("Bunu yalnız kişinin kendisi ya da grubu kuran yapabilir");
        // Aynı anda iki kez basılırsa iki yeni kişi açılmasın.
        var member = await db.Members.AnyAsync(m => m.GroupId == groupId && m.UserId == target);
        if (await db.People.Where(p => p.Id == id && p.UserId == target).ExecuteUpdateAsync(s => s.SetProperty(p => p.UserId, (Guid?)null).SetProperty(p => p.Left, !member)) == 0) return Result.NotFound();
        if (member)
        {
            var names = await PeopleNames(db, groupId);
            if (names.Count >= MaxPeople) return TooManyPeople();
            db.People.Add(new Person { GroupId = groupId, UserId = target, Name = FreeName(names, (await db.Users.FindAsync(target))!.Name) });
        }
        Log(db, groupId, uid, "person_unlinked", person.Name);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Result.Done;
    }

    // Önce katılıp sonra "bu benim" diyen üye: hesapsız kişi ona bağlanır, kendi kişisinin kayıtları o kişiye geçer ve kendi
    // kişisi silinir. Diğer üyelerin payı ve toplamlar değişmez.
    internal static async Task<Result> ClaimAsMine(Guid groupId, Guid id, Guid uid, AppDb db)
    {
        await using var tx = await LockGroup(db, groupId);
        var mine = await db.People.Where(p => p.GroupId == groupId && p.UserId == uid).Select(p => p.Id).ToListAsync();
        if (await Claim(db, groupId, id, uid) is { } bad) return bad;
        foreach (var old in mine) await Merge(db, groupId, old, id, uid);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Result.Done;
    }
}
