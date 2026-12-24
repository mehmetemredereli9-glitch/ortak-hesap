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
        var own = app.MapGroup("/groups").RequireAuthorization().AddEndpointFilter(async (ctx, next) => Http(await next(ctx))); // üyelik aranmayan yollar
        own.MapPost("", (GroupReq r, ClaimsPrincipal u, AppDb db) => MembershipService.Create(r, UserId(u), db));
        own.MapPost("/join/people", (CodeReq r, ClaimsPrincipal u, AppDb db) => MembershipService.JoinCandidates(r, UserId(u), db)).RequireRateLimiting("join");
        own.MapPost("/join", (CodeReq r, ClaimsPrincipal u, AppDb db, Live live) => MembershipService.Join(r, UserId(u), db, live)).RequireRateLimiting("join");

        // Her değişiklik geçmişe yazılır (tek istisna ilk fiş, o ayrıca sayılır): ikisi de aynıysa grup değişmemiştir.
        // version: yeni sürüm cevaba alan eklerse eski kopya kullanılmasın.
        var build = app.Configuration["RENDER_GIT_COMMIT"] ?? "dev";
        async Task<string> Tag(Guid groupId, AppDb db) =>
            $"{build}-{await db.Activities.CountAsync(a => a.GroupId == groupId)}-{await db.Expenses.CountAsync(e => e.GroupId == groupId && e.Receipt!.Bytes != null)}";

        // Katılımcılar ayrı, tek sorguyla gelir: harcama başına alt sorgu 100.000 kayıtta kat kat yavaştı (docs/performans.md).
        // İki sorgu aynı anı görsün: arada düzenlenen kaydın tutarı eski, payları yeni gelmesin.
        static async Task<IEnumerable<object>> ExpenseList(IQueryable<Expense> list, AppDb db)
        {
            await using var tx = db.Database.IsNpgsql() ? await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead) : null;
            var rows = await list.OrderByDescending(e => e.Date).ThenByDescending(e => e.Id).Select(e => new
            {
                e.Id, e.Title, e.AmountCents, e.Currency, e.OriginalCents, e.RateE4, e.PayerId, e.Kind, e.Method, e.Category, e.Version, e.Date, HasReceipt = e.Receipt!.Bytes != null, e.DisputedBy, e.DisputeNote, e.DisputedAt,
                By = e.DisputedBy == null ? null : db.People.Where(p => p.GroupId == e.GroupId && p.UserId == e.DisputedBy).Select(p => p.Name).FirstOrDefault() ?? db.Users.Where(x => x.Id == e.DisputedBy).Select(x => x.Name).FirstOrDefault(),
            }).ToListAsync();
            var parts = (await list.SelectMany(e => e.Participants).Select(p => new { p.ExpenseId, p.PersonId, p.Pos, p.ShareCents }).ToListAsync()).ToLookup(p => p.ExpenseId);
            return rows.Select(e =>
            {
                var people = parts[e.Id].OrderBy(p => p.Pos).ToList();
                return new
                {
                    e.Id, e.Title, e.AmountCents, e.Currency, e.OriginalCents, e.RateE4, e.PayerId, e.Kind, e.Method, e.Category, e.Version,
                    Date = DateTime.SpecifyKind(e.Date, DateTimeKind.Utc), // SQLite Kind'ı kaybeder; istemci yerel saat sanmasın
                    e.HasReceipt,
                    Dispute = e.DisputedBy == null ? null : new { UserId = e.DisputedBy, Name = e.By, Note = e.DisputeNote, At = DateTime.SpecifyKind(e.DisputedAt!.Value, DateTimeKind.Utc) },
                    ParticipantIds = people.ConvertAll(p => p.PersonId),
                    Shares = people.Exists(p => p.ShareCents != null) ? people.ConvertAll(p => p.ShareCents ?? 0) : null,
                };
            });
        }

        // Grubun ayları (UTC): kaç kayıt var ve içeriğin özeti ne. İstemci yalnız özeti değişen ayların harcamalarını ister; yıllarca
        // biriken liste her değişiklikte baştan inmez, ama cihazda hepsi bulunur: bakiye, istatistik ve arama eksiksizdir.
        async Task<IEnumerable<object>> Months(Guid groupId, AppDb db) =>
            (await db.Expenses.Where(e => e.GroupId == groupId).Select(e => new
            {
                e.Id, e.Date, e.Version, HasReceipt = e.Receipt!.Bytes != null, e.DisputedAt,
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
            var (from, to) = (DateTime.MaxValue, DateTime.MinValue); // indeks aralığı: bütün geçmiş taranmasın
            foreach (var m in (months ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries))
                if (DateTime.TryParseExact(m, "yyyy-MM", System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.None, out var d)) 
                {
                    d = DateTime.SpecifyKind(d, DateTimeKind.Utc);
                    wanted.Add(d.Year * 100 + d.Month);
                    (from, to) = (d < from ? d : from, d > to ? d : to);
                }
                else return Error("Ay 2026-12 biçiminde olmalı");
            if (wanted.Count is 0 or > 120) return Error("1 ile 120 arasında ay istenebilir");
            to = to.Year == 9999 ? DateTime.MaxValue : to.AddMonths(1);
            var tag = await Tag(groupId, db);
            var list = db.Expenses.Where(e => e.GroupId == groupId && e.Date >= from && e.Date < to);
            if (wanted.Distinct().Count() != (to.Year - from.Year) * 12 + to.Month - from.Month) list = list.Where(e => wanted.Contains(e.Date.Year * 100 + e.Date.Month)); // arada istenmeyen ay var
            return Results.Ok(new { tag, expenses = await ExpenseList(list, db) });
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
        grp.MapPost("/invite", (Guid groupId, bool? renew, ClaimsPrincipal u, AppDb db) => MembershipService.Invite(groupId, renew, UserId(u), db));

        grp.MapPut("", (Guid groupId, NameReq r, ClaimsPrincipal u, AppDb db) => MembershipService.Rename(groupId, r, UserId(u), db));
        grp.MapPut("/budget", (Guid groupId, AmountReq r, ClaimsPrincipal u, AppDb db) => MembershipService.SetBudget(groupId, r, UserId(u), db));
        grp.MapPost("/leave", (Guid groupId, bool? deleteGroup, ClaimsPrincipal u, AppDb db) => MembershipService.Leave(groupId, deleteGroup, UserId(u), db));
    }
}
