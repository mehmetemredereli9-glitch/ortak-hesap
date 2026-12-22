using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using System.Security.Cryptography;
using System.Text;

namespace OrtakHesap.Api;

// Gruplar, davet ve katılma, eşitleme.
public static class GroupEndpoints
{
    public static void MapGroups(this WebApplication app, RouteGroupBuilder grp)
    {
        app.MapGet("/groups", async (ClaimsPrincipal u, AppDb db) =>
        {
            var uid = UserId(u);
            return await db.Groups.Where(g => g.Members.Any(m => m.UserId == uid)).OrderBy(g => g.Name).Select(g => new { g.Id, g.Name }).ToListAsync();
        }).RequireAuthorization();

        app.MapPost("/groups", async (NameReq r, ClaimsPrincipal u, AppDb db) =>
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
        }).RequireAuthorization();

        // Katılmadan önce: grupta adı yazılı ama hesabı olmayan kişiler. Katılan "bu benim" derse eski kayıtları ona bağlanır;
        // yoksa aynı kişi iki kez görünür ve yeni harcamalarda iki pay öderdi. Kodu olan zaten gruba girip bu adları görebilir.
        app.MapPost("/groups/join/people", async (CodeReq r, ClaimsPrincipal u, AppDb db) =>
        {
            var (uid, now, code) = (UserId(u), DateTime.UtcNow, r.Code?.Trim().ToUpperInvariant() ?? "");
            var invite = await db.Invites.FirstOrDefaultAsync(i => i.Code == code && i.ExpiresAt > now);
            if (invite is null) return Error("Davet kodu bulunamadı veya süresi doldu", 404);
            // Daha önce bu gruptaysa eski kişisine döner, sormaya gerek yok.
            var known = await db.People.AnyAsync(p => p.GroupId == invite.GroupId && p.UserId == uid);
            return Results.Ok(await db.People.Where(p => !known && p.GroupId == invite.GroupId && p.UserId == null)
                .OrderBy(p => p.CreatedAt).Select(p => new { p.Id, p.Name }).ToListAsync());
        }).RequireAuthorization().RequireRateLimiting("join");

        app.MapPost("/groups/join", async (CodeReq r, ClaimsPrincipal u, AppDb db) =>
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
        }).RequireAuthorization().RequireRateLimiting("join");

        // Her değişiklik geçmişe yazılır (tek istisna ilk fiş, o ayrıca sayılır): ikisi de aynıysa grup değişmemiştir.
        // version: yeni sürüm cevaba alan eklerse eski kopya kullanılmasın.
        var build = app.Configuration["RENDER_GIT_COMMIT"] ?? "dev";
        async Task<string> Tag(Guid groupId, AppDb db) =>
            $"{build}-{await db.Activities.CountAsync(a => a.GroupId == groupId)}-{await db.Expenses.CountAsync(e => e.GroupId == groupId && e.Receipt != null)}";

        static async Task<IEnumerable<object>> ExpenseList(IQueryable<Expense> list, AppDb db) => await list.OrderByDescending(e => e.Date).ThenByDescending(e => e.Id)
            .Select(e => new
            {
                e.Id, e.Title, e.AmountCents, e.PayerId, e.Kind, e.Method, e.Category, e.Version,
                Date = DateTime.SpecifyKind(e.Date, DateTimeKind.Utc), // SQLite Kind'ı kaybeder; istemci yerel saat sanmasın
                HasReceipt = e.Receipt != null,
                Dispute = e.DisputedBy == null ? null : new
                {
                    UserId = e.DisputedBy,
                    Name = db.People.Where(p => p.GroupId == e.GroupId && p.UserId == e.DisputedBy).Select(p => p.Name).FirstOrDefault() ?? db.Users.Where(x => x.Id == e.DisputedBy).Select(x => x.Name).FirstOrDefault(),
                    Note = e.DisputeNote,
                    At = DateTime.SpecifyKind(e.DisputedAt!.Value, DateTimeKind.Utc),
                },
                ParticipantIds = e.Participants.OrderBy(p => p.Pos).Select(p => p.PersonId).ToList(),
                Shares = e.Participants.Any(p => p.ShareCents != null) ? e.Participants.OrderBy(p => p.Pos).Select(p => p.ShareCents ?? 0).ToList() : null,
            }).ToListAsync();

        // Grubun ayları (UTC): kaç kayıt var ve içeriğin özeti ne. İstemci yalnız özeti değişen ayların harcamalarını ister; yıllarca
        // biriken liste her değişiklikte baştan inmez, ama cihazda hepsi bulunur: bakiye, istatistik ve arama eksiksizdir.
        async Task<IEnumerable<object>> Months(Guid groupId, AppDb db) =>
            (await db.Expenses.Where(e => e.GroupId == groupId).Select(e => new
            {
                e.Id, e.Date, e.Version, HasReceipt = e.Receipt != null, e.DisputedAt,
                By = e.DisputedBy == null ? null : db.People.Where(p => p.GroupId == e.GroupId && p.UserId == e.DisputedBy).Select(p => p.Name).FirstOrDefault() ?? db.Users.Where(x => x.Id == e.DisputedBy).Select(x => x.Name).FirstOrDefault(),
            }).ToListAsync())
            .GroupBy(e => e.Date.ToString("yyyy-MM", System.Globalization.CultureInfo.InvariantCulture)).OrderByDescending(m => m.Key).Select(m => new
            {
                Month = m.Key, Count = m.Count(),
                Hash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(build + string.Join('\n', m.OrderBy(e => e.Id)
                    .Select(e => $"{e.Id} {e.Date.Ticks} {e.Version} {e.HasReceipt} {e.DisputedAt?.Ticks} {e.By}")))))[..16],
            });

        // Seçilen ayların harcamaları: ?months=2026-12,2026-11. tag, özetle aynı değilse arada değişiklik olmuştur; istemci baştan başlar.
        grp.MapGet("/expenses", async (Guid groupId, string? months, AppDb db) =>
        {
            var wanted = new List<int>();
            foreach (var m in (months ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries))
                if (DateTime.TryParseExact(m, "yyyy-MM", System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.None, out var d)) wanted.Add(d.Year * 100 + d.Month);
                else return Error("Ay 2026-12 biçiminde olmalı");
            if (wanted.Count is 0 or > 120) return Error("1 ile 120 arasında ay istenebilir");
            var tag = await Tag(groupId, db);
            return Results.Ok(new { tag, expenses = await ExpenseList(db.Expenses.Where(e => e.GroupId == groupId && wanted.Contains(e.Date.Year * 100 + e.Date.Month)), db) });
        });

        // since: istemcinin elindeki tag. Değişiklik yoksa 204; 15 saniyede bir bütün liste inmesin.
        // byMonth: harcamalar yerine ayların özeti döner. Göndermeyen eski uygulama bütün listeyi alır.
        grp.MapGet("", async (Guid groupId, string? since, bool? byMonth, AppDb db) =>
        {
            var tag = await Tag(groupId, db); // listeden önce: arada değişirse istemci bir sonrakinde yenisini alır
            if (since == tag) return Results.NoContent();
            var ownerId = await Owner(db, groupId);
            var group = await db.Groups.FindAsync(groupId);
            var people = await db.People.Where(p => p.GroupId == groupId).OrderBy(p => p.CreatedAt)
                // active: "ayrıldı" denmemiş hesapsız kişi ya da hâlâ üye. Ayrılan kişi yeni harcamada kendiliğinden seçilmez.
                .Select(p => new { p.Id, p.Name, p.UserId, p.LimitCents, Active = p.UserId == null ? !p.Left : db.Members.Any(m => m.GroupId == groupId && m.UserId == p.UserId) }).ToListAsync();
            if (byMonth == true) return Results.Ok(new { group!.Id, group.Name, group.BudgetCents, ownerId, tag, people, months = await Months(groupId, db) });
            return Results.Ok(new { group!.Id, group.Name, group.BudgetCents, ownerId, tag, people, expenses = await ExpenseList(db.Expenses.Where(e => e.GroupId == groupId), db) });
        });

        // Grubun bir geçerli kodu olur; tekrar istenince aynısı döner. renew=true eskisini iptal edip yenisini üretir (kod sızdıysa).
        grp.MapPost("/invite", async (Guid groupId, bool? renew, ClaimsPrincipal u, AppDb db) =>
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
        });

        grp.MapPut("", async (Guid groupId, NameReq r, ClaimsPrincipal u, AppDb db) =>
        {
            var name = r.Name?.Trim() ?? "";
            if (name.Length is 0 or > 50) return Error("Grup adı girin (en fazla 50 karakter)");
            var g = await db.Groups.FirstAsync(x => x.Id == groupId);
            g.Name = name;
            Log(db, groupId, UserId(u), "group_renamed", name);
            await db.SaveChangesAsync();
            return Results.NoContent();
        });

        // Aylık bütçe; boş gönderilirse kalkar. Geçmişte görünür, her üye değiştirebilir.
        grp.MapPut("/budget", async (Guid groupId, AmountReq r, ClaimsPrincipal u, AppDb db) =>
        {
            if (r.AmountCents is <= 0 or > MaxAmountCents) return Error("Tutar 0'dan büyük olmalı");
            var g = await db.Groups.FirstAsync(x => x.Id == groupId);
            if (g.BudgetCents == r.AmountCents) return Results.NoContent();
            g.BudgetCents = r.AmountCents;
            Log(db, groupId, UserId(u), "budget_set", cents: r.AmountCents);
            await db.SaveChangesAsync();
            return Results.NoContent();
        });

        // Gruptan ayrıl: üyelik kalkar, grubu artık göremez. Kişi kaydı ve harcamaları defterde kalır;
        // aynı kullanıcı davet koduyla dönerse eski kişisine bağlanır (bakiyesi kaybolmaz).
        // Son üye ayrılınca grup silinir: ona bir daha kimse erişemezdi. deleteGroup, uygulamanın bunu sorduğunu bildirir.
        grp.MapPost("/leave", async (Guid groupId, bool? deleteGroup, ClaimsPrincipal u, AppDb db) =>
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
        });
    }
}
