using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.Identity;
using static OrtakHesap.Api.Tokens;

namespace OrtakHesap.Api;

// Hesabım: açık cihazlar, şifre, e-posta, hesabı silme.
public static class AccountEndpoints
{
    public static void MapAccount(this WebApplication app)
    {
        var tokens = app.Services.GetRequiredService<Tokens>();
        var verification = app.Services.GetRequiredService<EmailVerification>();
        // Şifre soran hesap işlemleri girişteki koruma altında: ele geçmiş bir oturumla şifre denenemesin. Şifre doğruysa null.
        async Task<IResult?> WrongPassword(User user, string? password, string message, AppDb db, HttpContext http)
        {
            var ip = LoginGuard.IpHash(tokens.Key.Key, user.Id, http);
            if (await LoginGuard.Wait(db, user, ip) is { } wait) return LoginGuard.TooManyTries(wait);
            if ((password ?? "").Length <= 128 && hasher.VerifyHashedPassword(user, user.PasswordHash, password ?? "") != PasswordVerificationResult.Failed)
            {
                await LoginGuard.Succeeded(db, user.Id, ip);
                return null;
            }
            await LoginGuard.Failed(db, user, ip, app.Logger);
            return Error(message);
        }

        app.MapGet("/me", async (ClaimsPrincipal u, AppDb db) =>
        {
            var uid = UserId(u);
            var me = await db.Users.Where(x => x.Id == uid).Select(x => new { x.Id, x.Email, x.Name }).FirstOrDefaultAsync();
            return me is null ? Results.Unauthorized() : Results.Ok(new { me.Id, me.Email, me.Name, VerifyEmail = await verification.Missing(uid, db) });
        }).RequireAuthorization();

        app.MapPost("/me/verify", verification.Resend).RequireAuthorization().RequireRateLimiting("auth");

        // ---- Oturumlar: hangi cihazlarda açık, istenen kapatılır ----

        app.MapGet("/me/sessions", async (ClaimsPrincipal u, AppDb db) =>
        {
            var (uid, sid, now) = (UserId(u), SessionId(u), DateTime.UtcNow);
            return (await db.Sessions.Where(s => s.UserId == uid && s.ExpiresAt > now).OrderByDescending(s => s.LastSeenAt).ToListAsync())
                .Select(s => new { s.Id, s.Device, s.Shared, Current = s.Id == sid, LastSeenAt = DateTime.SpecifyKind(s.LastSeenAt, DateTimeKind.Utc), CreatedAt = DateTime.SpecifyKind(s.CreatedAt, DateTimeKind.Utc) });
        }).RequireAuthorization();

        app.MapDelete("/me/sessions/{id:guid}", async (Guid id, ClaimsPrincipal u, AppDb db) =>
        {
            var uid = UserId(u);
            return await db.Sessions.Where(s => s.Id == id && s.UserId == uid).ExecuteDeleteAsync() == 0 ? Results.NotFound() : Results.NoContent();
        }).RequireAuthorization();

        // Bu cihaz dışındaki bütün oturumlar.
        app.MapDelete("/me/sessions", async (ClaimsPrincipal u, AppDb db) =>
        {
            var (uid, sid) = (UserId(u), SessionId(u));
            await db.Sessions.Where(s => s.UserId == uid && s.Id != sid).ExecuteDeleteAsync();
            return Results.NoContent();
        }).RequireAuthorization();

        DateTime NowSeconds() { var n = DateTime.UtcNow; return n.AddTicks(-(n.Ticks % TimeSpan.TicksPerSecond)); }

        // Şifre değiştir: mevcut şifre şart; diğer cihazlardaki oturumlar kapanır, bu cihaz yeni token alır.
        app.MapPost("/me/password", async (PasswordReq r, ClaimsPrincipal u, AppDb db, HttpContext http) =>
        {
            var uid = UserId(u);
            var user = await db.Users.FirstAsync(x => x.Id == uid);
            if (await WrongPassword(user, r.Current, "Mevcut şifre hatalı", db, http) is { } bad) return bad;
            if (PasswordProblem(r.New, user.Email) is { } problem) return Error(problem);
            user.PasswordHash = hasher.HashPassword(user, r.New!);
            user.TokensValidAfter = NowSeconds();
            await db.SaveChangesAsync();
            var sid = SessionId(u);
            var shared = await db.Sessions.Where(s => s.Id == sid).Select(s => s.Shared).FirstOrDefaultAsync();
            await db.Sessions.Where(s => s.UserId == uid).ExecuteDeleteAsync();
            return await tokens.SignIn(http, db, user, shared);
        }).RequireAuthorization().RequireRateLimiting("auth");

        // Kayıtta yanlış yazılan e-posta düzeltilebilsin; yoksa şifresini unutan kişi hesabına giremez. Şifre ister.
        app.MapPost("/me/email", async (LoginReq r, ClaimsPrincipal u, AppDb db, HttpContext http) =>
        {
            var uid = UserId(u);
            if (await Demo.Users(db).AnyAsync(x => x.Id == uid)) return Error("Demo hesabının e-postası değiştirilemez", 403);
            var user = await db.Users.FirstAsync(x => x.Id == uid);
            if (await WrongPassword(user, r.Password, "Şifre hatalı", db, http) is { } bad) return bad;
            var email = r.Email?.Trim().ToLowerInvariant() ?? "";
            if (!ValidEmail(email)) return Error("Geçerli bir e-posta girin");
            if (await db.Users.AnyAsync(x => x.Email == email && x.Id != uid)) return Error("Bu e-posta zaten kayıtlı", 409);
            if (user.Email == email) return Results.NoContent();
            (user.Email, user.EmailVerifiedAt) = (email, null);
            try { await db.SaveChangesAsync(); }
            catch (DbUpdateException e) when (Db.IsConstraint(e)) { return Error("Bu e-posta zaten kayıtlı", 409); } // aynı anda başkası aldı
            verification.Send(user, http);
            return Results.NoContent();
        }).RequireAuthorization().RequireRateLimiting("auth");

        // Hesabı sil (KVKK / mağaza kuralı). Kişisel bilgiler silinir, hesap bir daha açılamaz; grubun hesabı bozulmasın diye
        // harcamalar kalır, kişi artık hiçbir hesaba bağlı değildir. removeName: gruplardaki adı da "Silinen üye" olur, geçmiş
        // kayıtlarının içindekiler dahil (göndermeyen eski uygulamada ad kalır, ekranında öyle yazıyor). Başka üyesi kalmayan grup
        // bütün kayıtları ve fişleriyle silinir: ona bir daha kimse erişemezdi. Tüm oturumlar kapanır.
        app.MapPost("/me/delete", async (DeleteReq r, ClaimsPrincipal u, AppDb db, HttpContext http, Live live) =>
        {
            var uid = UserId(u);
            var user = await db.Users.FirstAsync(x => x.Id == uid);
            if (await WrongPassword(user, r.Password, "Şifre hatalı", db, http) is { } bad) return bad;
            var memberships = await db.Members.Where(m => m.UserId == uid).ToListAsync();
            // Adı değişecekse daha önce ayrıldığı gruplara da yazılır: geçmişe satır düşmezse diğer cihazlar eski adı göstermeyi sürdürür.
            var touched = memberships.Select(m => m.GroupId).ToHashSet();
            if (r.RemoveName) touched.UnionWith(await db.People.Where(p => p.UserId == uid).Select(p => p.GroupId).ToListAsync());
            foreach (var id in touched) Log(db, id, uid, "member_left");
            db.Members.RemoveRange(memberships);
            await using var tx = await db.Database.BeginTransactionAsync();
            if (r.RemoveName)
                foreach (var p in await db.People.Where(p => p.UserId == uid).ToListAsync())
                {
                    // Kişinin bu gruptaki bütün adları: şimdiki, hesabındaki ve adı değiştirildiyse öncekiler.
                    var names = new HashSet<string> { p.Name, user.Name };
                    foreach (var x in await db.Activities.Where(a => a.GroupId == p.GroupId && a.Kind == "person_renamed").OrderByDescending(a => a.At).ToListAsync())
                        if (x.Detail is { } to && names.Contains(to[RenamedPrefix.Length..])) names.Add(x.Title!);
                    // Başkasının adı değişmez: "Ali", "Ali (2)"nin ya da "Alişan"ın içinde; bugün aynı adı taşıyan başka biri varsa da.
                    var others = (await db.People.Where(x => x.GroupId == p.GroupId && x.Id != p.Id).Select(x => x.Name).ToListAsync()).ToHashSet();
                    var all = others.Union(names).OrderByDescending(n => n.Length).Select(System.Text.RegularExpressions.Regex.Escape);
                    var pattern = $@"(?<![\p{{L}}\d])({string.Join('|', all)})(?![\p{{L}}\d])";
                    p.Name = FreeName(others, RemovedName);
                    string Clean(string text) => System.Text.RegularExpressions.Regex.Replace(text, pattern, m => others.Contains(m.Value) ? m.Value : p.Name);
                    foreach (var a in await db.Activities.Where(a => a.GroupId == p.GroupId && (a.Detail != null || a.Kind.StartsWith("person_") || a.Kind == "member_removed")).ToListAsync())
                    {
                        if (a.Detail is not null) a.Detail = Clean(a.Detail);
                        if (a.Title is not null && (a.Kind.StartsWith("person_") || a.Kind == "member_removed")) a.Title = Clean(a.Title);
                    }
                }
            await db.SaveChangesAsync();
            await db.People.Where(p => p.UserId == uid).ExecuteUpdateAsync(s => s.SetProperty(p => p.UserId, (Guid?)null).SetProperty(p => p.Left, true));
            // Rastgele adres: tahmin edilebilseydi biri onunla kayıt olup hesabın silinmesini engellerdi.
            (user.Email, user.Name, user.PasswordHash) = ($"silindi-{Guid.NewGuid():N}@silindi.invalid", "Silinmiş kullanıcı", "");
            user.TokensValidAfter = DateTime.UtcNow.AddYears(100);
            await db.SaveChangesAsync();
            await db.Sessions.Where(s => s.UserId == uid).ExecuteDeleteAsync();
            await db.LoginTries.Where(t => t.UserId == uid).ExecuteDeleteAsync();
            var left = memberships.Select(m => m.GroupId).ToList();
            await DeleteGroups(db, db.Groups.Where(g => left.Contains(g.Id) && !g.Members.Any()));
            await tx.CommitAsync();
            foreach (var id in touched) live.Changed(id);
            http.Response.Cookies.Delete(AuthCookie, new CookieOptions { Path = "/api" });
            return Results.NoContent();
        }).RequireAuthorization().RequireRateLimiting("auth");
    }
}
