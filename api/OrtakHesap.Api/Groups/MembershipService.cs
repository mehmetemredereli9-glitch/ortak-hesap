using Microsoft.EntityFrameworkCore;
using System.Security.Cryptography;

namespace OrtakHesap.Api;

// Grup kurma, davet, katılma, bütçe ve ayrılma.
public static class MembershipService
{
    // Kimliği istemci üretebilir: cevabı kaybolan istek yeniden gelirse ikinci grup açılmaz.
    internal static async Task<Result> Create(GroupReq r, Guid uid, AppDb db)
    {
        if (BadName(r.Name, "Grup adı girin", out var name) is { } bad) return bad;
        var user = await db.Users.FindAsync(uid);
        if (user is null) return Result.Unauthorized;
        await using var tx = r.Id is { } id ? await LockGroup(db, id) : null;
        if (r.Id is { } known && await db.Groups.FindAsync(known) is { } old)
            return await db.Members.AnyAsync(m => m.GroupId == known && m.UserId == uid) ? Result.Of(new { old.Id, old.Name }) : Result.Conflict("Bu kimlik kullanılıyor");
        var group = new Group { Id = r.Id ?? Guid.NewGuid(), Name = name };
        group.Members.Add(new GroupMember { UserId = user.Id });
        db.Groups.Add(group);
        db.People.Add(new Person { GroupId = group.Id, UserId = user.Id, Name = user.Name });
        Log(db, group.Id, user.Id, "group_created", group.Name);
        await db.SaveChangesAsync();
        if (tx is not null) await tx.CommitAsync();
        return Result.Of(new { group.Id, group.Name });
    }

    // Katılmadan önce: grupta adı yazılı ama hesabı olmayan kişiler. Katılan "bu benim" derse eski kayıtları ona bağlanır;
    // yoksa aynı kişi iki kez görünür ve yeni harcamalarda iki pay öderdi. Kodu olan zaten gruba girip bu adları görebilir.
    internal static async Task<Result> JoinCandidates(CodeReq r, Guid uid, AppDb db)
    {
        var (now, code) = (DateTime.UtcNow, r.Code?.Trim().ToUpperInvariant() ?? "");
        var invite = await db.Invites.FirstOrDefaultAsync(i => i.Code == code && i.ExpiresAt > now);
        if (invite is null) return Result.NotFound("Davet kodu bulunamadı veya süresi doldu");
        // Daha önce bu gruptaysa eski kişisine döner, sormaya gerek yok.
        var known = await db.People.AnyAsync(p => p.GroupId == invite.GroupId && p.UserId == uid);
        return Result.Of(await db.People.Where(p => !known && p.GroupId == invite.GroupId && p.UserId == null)
            .OrderBy(p => p.CreatedAt).Select(p => new { p.Id, p.Name }).ToListAsync());
    }

    internal static async Task<Result> Join(CodeReq r, Guid uid, AppDb db, Live live)
    {
        // Demo hesabı 24 saat sonra silinir; gerçek bir gruba girip orada iz bırakmasın.
        if (await Demo.Users(db).AnyAsync(x => x.Id == uid)) return Result.Forbidden("Demo hesabıyla gruba katılamazsın. Ücretsiz kayıt olup aynı kodu kullan.");
        var code = r.Code?.Trim().ToUpperInvariant() ?? "";
        var now = DateTime.UtcNow;
        var invite = await db.Invites.FirstOrDefaultAsync(i => i.Code == code && i.ExpiresAt > now);
        if (invite is null) return Result.NotFound("Davet kodu bulunamadı veya süresi doldu");
        var user = await db.Users.FindAsync(uid);
        if (user is null) return Result.Unauthorized;
        await using var tx = await LockGroup(db, invite.GroupId);
        // Beklerken üye çıkarıldıysa kod iptal edilmiş, grup silindiyse yok olmuştur.
        if (!await db.Invites.AnyAsync(i => i.Code == code)) return Result.NotFound("Davet kodu bulunamadı veya süresi doldu");
        var known = await db.People.AnyAsync(p => p.GroupId == invite.GroupId && p.UserId == user.Id);
        if (!known && r.PersonId is { } pid)
        {
            if (await Claim(db, invite.GroupId, pid, user.Id) is { } bad) return bad;
            known = true;
        }
        if (!await db.Members.AnyAsync(m => m.GroupId == invite.GroupId && m.UserId == user.Id))
        {
            db.Members.Add(new GroupMember { GroupId = invite.GroupId, UserId = user.Id });
            Log(db, invite.GroupId, user.Id, "member_joined");
        }
        if (!known)
        {
            var names = await PeopleNames(db, invite.GroupId);
            if (names.Count >= MaxPeople) return TooManyPeople();
            db.People.Add(new Person { GroupId = invite.GroupId, UserId = user.Id, Name = FreeName(names, user.Name) });
        }
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        live.Changed(invite.GroupId);
        var group = await db.Groups.FindAsync(invite.GroupId);
        return Result.Of(new { group!.Id, group.Name });
    }

    // Grubun bir geçerli kodu olur; tekrar istenince aynısı döner. renew=true eskisini iptal edip yenisini üretir (kod sızdıysa).
    internal static async Task<Result> Invite(Guid groupId, bool? renew, Guid uid, AppDb db)
    {
        // Kilit: aynı anda iki yenilemeden iki geçerli kod kalmasın, o sırada çıkarılan üye yeni kod üretemesin.
        await using var tx = await LockGroup(db, groupId);
        if (!await db.Members.AnyAsync(m => m.GroupId == groupId && m.UserId == uid)) return Result.NotFound();
        var now = DateTime.UtcNow;
        var invite = renew == true ? null : await db.Invites.FirstOrDefaultAsync(i => i.GroupId == groupId && i.ExpiresAt > now);
        if (invite is null)
        {
            await db.Invites.Where(i => i.GroupId == groupId).ExecuteDeleteAsync();
            // 31 harf/rakam, 10 hane ≈ 50 bit: tahmin edilemez. Karışan 0/O, 1/I/L yok. 7 gün geçerli.
            invite = new InviteCode { GroupId = groupId, Code = RandomNumberGenerator.GetString("ABCDEFGHJKMNPQRSTUVWXYZ23456789", 10), ExpiresAt = now.AddDays(7) };
            db.Invites.Add(invite);
            if (renew == true) Log(db, groupId, uid, "invite_renewed");
            await db.SaveChangesAsync();
            await tx.CommitAsync();
        }
        return Result.Of(new { code = invite.Code, expiresAt = DateTime.SpecifyKind(invite.ExpiresAt, DateTimeKind.Utc) });
    }

    internal static async Task<Result> Rename(Guid groupId, NameReq r, Guid uid, AppDb db)
    {
        if (BadName(r.Name, "Grup adı girin (en fazla 50 karakter)", out var name) is { } bad) return bad;
        var g = await db.Groups.FirstAsync(x => x.Id == groupId);
        var old = g.Name;
        g.Name = name;
        Log(db, groupId, uid, "group_renamed", name, detail: $"Ad: {old} → {name}");
        await db.SaveChangesAsync();
        return Result.Done;
    }

    // Aylık bütçe; boş gönderilirse kalkar. Geçmişte görünür, her üye değiştirebilir.
    internal static async Task<Result> SetBudget(Guid groupId, AmountReq r, Guid uid, AppDb db)
    {
        if (BadAmount(r.AmountCents) is { } bad) return bad;
        var g = await db.Groups.FirstAsync(x => x.Id == groupId);
        if (g.BudgetCents == r.AmountCents) return Result.Done;
        var old = g.BudgetCents;
        g.BudgetCents = r.AmountCents;
        Log(db, groupId, uid, "budget_set", cents: r.AmountCents, detail: $"Bütçe: {Tl(old)} → {Tl(r.AmountCents)}");
        await db.SaveChangesAsync();
        return Result.Done;
    }

    // Gruptan ayrıl: üyelik kalkar, grubu artık göremez. Kişi kaydı ve harcamaları defterde kalır;
    // aynı kullanıcı davet koduyla dönerse eski kişisine bağlanır (bakiyesi kaybolmaz).
    // Son üye ayrılınca grup silinir: ona bir daha kimse erişemezdi. deleteGroup, uygulamanın bunu sorduğunu bildirir.
    internal static async Task<Result> Leave(Guid groupId, bool? deleteGroup, Guid uid, AppDb db)
    {
        await using var tx = await LockGroup(db, groupId); // son iki üye aynı anda ayrılırsa grup sahipsiz kalmasın
        var last = !await db.Members.AnyAsync(m => m.GroupId == groupId && m.UserId != uid);
        if (last && deleteGroup != true)
            return Result.Conflict("Grupta senden başka üye kalmadı; ayrılırsan grup bütün kayıtlarıyla silinir. Uygulamayı yenileyip yeniden dene.");
        await db.Members.Where(m => m.GroupId == groupId && m.UserId == uid).ExecuteDeleteAsync();
        if (last)
        {
            await DeleteGroups(db, db.Groups.Where(g => g.Id == groupId));
            await tx.CommitAsync();
            return Result.Done;
        }
        Log(db, groupId, uid, "member_left_group");
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Result.Done;
    }
}
