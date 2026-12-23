using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using System.Security.Cryptography;

namespace OrtakHesap.Api;

// Grup kurma, davet, katılma, bütçe ve ayrılma.
public static class MembershipService
{
    internal static async Task<IResult> Create(NameReq r, ClaimsPrincipal u, AppDb db)
    {
        var name = r.Name?.Trim() ?? "";
        if (name.Length is 0 or > 50) return Error("Grup adı girin");
        var user = await db.Users.FindAsync(UserId(u));
        if (user is null) return Results.Unauthorized();
        var group = new Group { Name = name };
        group.Members.Add(new GroupMember { UserId = user.Id });
        db.Groups.Add(group);
        db.People.Add(new Person { GroupId = group.Id, UserId = user.Id, Name = user.Name });
        Log(db, group.Id, user.Id, "group_created", group.Name);
        await db.SaveChangesAsync();
        return Results.Ok(new { group.Id, group.Name });
    }

    // Katılmadan önce: grupta adı yazılı ama hesabı olmayan kişiler. Katılan "bu benim" derse eski kayıtları ona bağlanır;
    // yoksa aynı kişi iki kez görünür ve yeni harcamalarda iki pay öderdi. Kodu olan zaten gruba girip bu adları görebilir.
    internal static async Task<IResult> JoinCandidates(CodeReq r, ClaimsPrincipal u, AppDb db)
    {
        var (uid, now, code) = (UserId(u), DateTime.UtcNow, r.Code?.Trim().ToUpperInvariant() ?? "");
        var invite = await db.Invites.FirstOrDefaultAsync(i => i.Code == code && i.ExpiresAt > now);
        if (invite is null) return Error("Davet kodu bulunamadı veya süresi doldu", 404);
        // Daha önce bu gruptaysa eski kişisine döner, sormaya gerek yok.
        var known = await db.People.AnyAsync(p => p.GroupId == invite.GroupId && p.UserId == uid);
        return Results.Ok(await db.People.Where(p => !known && p.GroupId == invite.GroupId && p.UserId == null)
            .OrderBy(p => p.CreatedAt).Select(p => new { p.Id, p.Name }).ToListAsync());
    }

    internal static async Task<IResult> Join(CodeReq r, ClaimsPrincipal u, AppDb db)
    {
        // Demo hesabı 24 saat sonra silinir; gerçek bir gruba girip orada iz bırakmasın.
        var uid = UserId(u);
        if (await Demo.Users(db).AnyAsync(x => x.Id == uid)) return Error("Demo hesabıyla gruba katılamazsın. Ücretsiz kayıt olup aynı kodu kullan.", 403);
        var code = r.Code?.Trim().ToUpperInvariant() ?? "";
        var now = DateTime.UtcNow;
        var invite = await db.Invites.FirstOrDefaultAsync(i => i.Code == code && i.ExpiresAt > now);
        if (invite is null) return Error("Davet kodu bulunamadı veya süresi doldu", 404);
        var user = await db.Users.FindAsync(UserId(u));
        if (user is null) return Results.Unauthorized();
        await using var tx = await OneAtATime(db, $"kisi-{invite.GroupId}");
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
        var group = await db.Groups.FindAsync(invite.GroupId);
        return Results.Ok(new { group!.Id, group.Name });
    }

    // Grubun bir geçerli kodu olur; tekrar istenince aynısı döner. renew=true eskisini iptal edip yenisini üretir (kod sızdıysa).
    internal static async Task<IResult> Invite(Guid groupId, bool? renew, ClaimsPrincipal u, AppDb db)
    {
        var now = DateTime.UtcNow;
        var invite = renew == true ? null : await db.Invites.FirstOrDefaultAsync(i => i.GroupId == groupId && i.ExpiresAt > now);
        if (invite is null)
        {
            await db.Invites.Where(i => i.GroupId == groupId).ExecuteDeleteAsync();
            // 31 harf/rakam, 10 hane ≈ 50 bit: tahmin edilemez. Karışan 0/O, 1/I/L yok. 7 gün geçerli.
            invite = new InviteCode { GroupId = groupId, Code = RandomNumberGenerator.GetString("ABCDEFGHJKMNPQRSTUVWXYZ23456789", 10), ExpiresAt = now.AddDays(7) };
            db.Invites.Add(invite);
            if (renew == true) Log(db, groupId, UserId(u), "invite_renewed");
            await db.SaveChangesAsync();
        }
        return Results.Ok(new { code = invite.Code, expiresAt = DateTime.SpecifyKind(invite.ExpiresAt, DateTimeKind.Utc) });
    }

    // Aylık bütçe; boş gönderilirse kalkar. Geçmişte görünür, her üye değiştirebilir.
    internal static async Task<IResult> SetBudget(Guid groupId, AmountReq r, ClaimsPrincipal u, AppDb db)
    {
        if (r.AmountCents is <= 0 or > MaxAmountCents) return Error("Tutar 0'dan büyük olmalı");
        var g = await db.Groups.FirstAsync(x => x.Id == groupId);
        if (g.BudgetCents == r.AmountCents) return Results.NoContent();
        g.BudgetCents = r.AmountCents;
        Log(db, groupId, UserId(u), "budget_set", cents: r.AmountCents);
        await db.SaveChangesAsync();
        return Results.NoContent();
    }

    // Gruptan ayrıl: üyelik kalkar, grubu artık göremez. Kişi kaydı ve harcamaları defterde kalır;
    // aynı kullanıcı davet koduyla dönerse eski kişisine bağlanır (bakiyesi kaybolmaz).
    // Son üye ayrılınca grup silinir: ona bir daha kimse erişemezdi. deleteGroup, uygulamanın bunu sorduğunu bildirir.
    internal static async Task<IResult> Leave(Guid groupId, bool? deleteGroup, ClaimsPrincipal u, AppDb db)
    {
        var uid = UserId(u);
        await using var tx = await OneAtATime(db, $"kisi-{groupId}"); // son iki üye aynı anda ayrılırsa grup sahipsiz kalmasın
        var last = !await db.Members.AnyAsync(m => m.GroupId == groupId && m.UserId != uid);
        if (last && deleteGroup != true)
            return Error("Grupta senden başka üye kalmadı; ayrılırsan grup bütün kayıtlarıyla silinir. Uygulamayı yenileyip yeniden dene.", 409);
        await db.Members.Where(m => m.GroupId == groupId && m.UserId == uid).ExecuteDeleteAsync();
        if (last)
        {
            await DeleteGroups(db, db.Groups.Where(g => g.Id == groupId));
            await tx.CommitAsync();
            return Results.NoContent();
        }
        Log(db, groupId, uid, "member_left_group");
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Results.NoContent();
    }
}
