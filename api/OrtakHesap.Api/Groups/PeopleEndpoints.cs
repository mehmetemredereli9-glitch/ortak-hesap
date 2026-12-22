using System.Security.Claims;
using Microsoft.EntityFrameworkCore;

namespace OrtakHesap.Api;

// Gruptaki kişiler.
public static class PeopleEndpoints
{
    public static void MapPeople(this RouteGroupBuilder grp)
    {
        grp.MapPost("/people", async (Guid groupId, NameReq r, ClaimsPrincipal u, AppDb db) =>
        {
            var name = r.Name?.Trim() ?? "";
            if (name.Length is 0 or > 50) return Error("İsim girin");
            await using var tx = await OneAtATime(db, $"kisi-{groupId}");
            var names = await PeopleNames(db, groupId);
            if (names.Any(n => SameName(n, name))) return Error("Bu isim zaten var", 409);
            if (names.Count >= MaxPeople) return TooManyPeople();
            var person = new Person { GroupId = groupId, Name = name };
            db.People.Add(person);
            Log(db, groupId, UserId(u), "person_added", person.Name);
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.Ok(new { person.Id, person.Name });
        });

        // Ad düzeltme: hesapsız kişininkini her üye, hesabı olanınkini kendisi ya da grubu kuran. Hesabın adı değişmez, yalnız bu gruptaki.
        grp.MapPut("/people/{id:guid}", async (Guid groupId, Guid id, NameReq r, ClaimsPrincipal u, AppDb db) =>
        {
            var (uid, name) = (UserId(u), r.Name?.Trim() ?? "");
            if (name.Length is 0 or > 50) return Error("İsim girin");
            await using var tx = await OneAtATime(db, $"kisi-{groupId}");
            var person = await db.People.FirstOrDefaultAsync(p => p.Id == id && p.GroupId == groupId);
            if (person is null) return Results.NotFound();
            if (person.UserId is { } owner && owner != uid && await Owner(db, groupId) != uid) return Error("Bu adı yalnız kişinin kendisi ya da grubu kuran değiştirebilir", 403);
            if (person.Name == name) return Results.NoContent();
            if (await db.People.Where(p => p.GroupId == groupId && p.Id != id).Select(p => p.Name).ToListAsync() is var others && others.Any(n => SameName(n, name))) return Error("Bu isim zaten var", 409);
            Log(db, groupId, uid, "person_renamed", person.Name, detail: RenamedPrefix + name);
            person.Name = name;
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.NoContent();
        });

        // Kişinin payı için aylık sınır; boş gönderilirse kalkar.
        grp.MapPut("/people/{id:guid}/limit", async (Guid groupId, Guid id, AmountReq r, ClaimsPrincipal u, AppDb db) =>
        {
            if (r.AmountCents is <= 0 or > MaxAmountCents) return Error("Tutar 0'dan büyük olmalı");
            var person = await db.People.FirstOrDefaultAsync(p => p.Id == id && p.GroupId == groupId);
            if (person is null) return Results.NotFound();
            if (person.LimitCents == r.AmountCents) return Results.NoContent();
            person.LimitCents = r.AmountCents;
            Log(db, groupId, UserId(u), "person_limit_set", person.Name, r.AmountCents);
            await db.SaveChangesAsync();
            return Results.NoContent();
        });

        grp.MapDelete("/people/{id:guid}", async (Guid groupId, Guid id, ClaimsPrincipal u, AppDb db) =>
        {
            var person = await db.People.FirstOrDefaultAsync(p => p.Id == id && p.GroupId == groupId);
            if (person is null) return Results.NotFound();
            if (person.UserId is not null && await db.Members.AnyAsync(m => m.GroupId == groupId && m.UserId == person.UserId)) return Error("Grup üyesi silinemez", 409);
            if (await db.Expenses.AnyAsync(e => e.PayerId == id) || await db.Participants.AnyAsync(p => p.PersonId == id))
                return Error("Kişinin harcaması var", 409);
            db.People.Remove(person);
            Log(db, groupId, UserId(u), "person_deleted", person.Name);
            await db.SaveChangesAsync();
            return Results.NoContent();
        });

        // Üyeyi gruptan çıkar (yalnız yönetici). Harcamaları defterde kalır. Davet kodu da iptal olur, aynı kodla geri giremez;
        // yeni kodla dönerse eski kişisine bağlanır.
        grp.MapPost("/people/{id:guid}/remove", async (Guid groupId, Guid id, ClaimsPrincipal u, AppDb db) =>
        {
            var uid = UserId(u);
            if (await Owner(db, groupId) != uid) return Error("Üyeyi yalnız grubu kuran çıkarabilir", 403);
            var person = await db.People.FirstOrDefaultAsync(p => p.Id == id && p.GroupId == groupId);
            if (person?.UserId is not { } target) return Results.NotFound();
            if (target == uid) return Error("Kendini çıkaramazsın; gruptan ayrılabilirsin");
            await using var tx = await db.Database.BeginTransactionAsync();
            if (await db.Members.Where(m => m.GroupId == groupId && m.UserId == target).ExecuteDeleteAsync() == 0) return Results.NotFound();
            await db.Invites.Where(i => i.GroupId == groupId).ExecuteDeleteAsync();
            Log(db, groupId, uid, "member_removed", person.Name);
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.NoContent();
        });

        // Hesapsız kişi evden ayrıldı ya da döndü: kayıtları kalır, yeni harcamada kendiliğinden seçilmez.
        grp.MapPost("/people/{id:guid}/left", async (Guid groupId, Guid id, LeftReq r, ClaimsPrincipal u, AppDb db) =>
        {
            var person = await db.People.FirstOrDefaultAsync(p => p.Id == id && p.GroupId == groupId);
            if (person is null) return Results.NotFound();
            if (person.UserId is not null) return Error("Hesabı olan kişi gruptan kendisi ayrılır ya da grubu kuran çıkarır", 409);
            if (person.Left == r.Left) return Results.NoContent();
            person.Left = r.Left;
            Log(db, groupId, UserId(u), r.Left ? "person_left" : "person_returned", person.Name);
            await db.SaveChangesAsync();
            return Results.NoContent();
        });

        // Katılırken yanlış ada basan kişi düzeltsin: hesap o addan ayrılır, ad kayıtlarıyla birlikte sahipsiz kalır ve gerçek
        // sahibi seçebilir. Kendisi ya da grubu kuran yapabilir. Hâlâ üyeyse kendi adıyla yeni bir kişi açılır.
        grp.MapPost("/people/{id:guid}/unlink", async (Guid groupId, Guid id, ClaimsPrincipal u, AppDb db) =>
        {
            var uid = UserId(u);
            await using var tx = await OneAtATime(db, $"kisi-{groupId}");
            var person = await db.People.AsNoTracking().FirstOrDefaultAsync(p => p.Id == id && p.GroupId == groupId);
            if (person?.UserId is not { } target) return Results.NotFound();
            if (target != uid && await Owner(db, groupId) != uid) return Error("Bunu yalnız kişinin kendisi ya da grubu kuran yapabilir", 403);
            // Aynı anda iki kez basılırsa iki yeni kişi açılmasın.
            var member = await db.Members.AnyAsync(m => m.GroupId == groupId && m.UserId == target);
            if (await db.People.Where(p => p.Id == id && p.UserId == target).ExecuteUpdateAsync(s => s.SetProperty(p => p.UserId, (Guid?)null).SetProperty(p => p.Left, !member)) == 0) return Results.NotFound();
            if (member)
            {
                var names = await PeopleNames(db, groupId);
                if (names.Count >= MaxPeople) return TooManyPeople();
                db.People.Add(new Person { GroupId = groupId, UserId = target, Name = FreeName(names, (await db.Users.FindAsync(target))!.Name) });
            }
            Log(db, groupId, uid, "person_unlinked", person.Name);
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.NoContent();
        });

        // Önce katılıp sonra "bu benim" diyen üye: hesapsız kişi ona bağlanır, kendi kişisinin kayıtları o kişiye geçer ve kendi
        // kişisi silinir. Diğer üyelerin payı ve toplamlar değişmez.
        grp.MapPost("/people/{id:guid}/claim", async (Guid groupId, Guid id, ClaimsPrincipal u, AppDb db) =>
        {
            var uid = UserId(u);
            await using var tx = await db.Database.BeginTransactionAsync();
            var mine = await db.People.Where(p => p.GroupId == groupId && p.UserId == uid).Select(p => p.Id).ToListAsync();
            if (await Claim(db, groupId, id, uid) is { } bad) return bad;
            foreach (var old in mine) await Merge(db, groupId, old, id, uid);
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.NoContent();
        });
    }
}
