using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;
using static OrtakHesap.Api.Tokens;

namespace OrtakHesap.Api;

// Kayıt, giriş, çıkış, şifre sıfırlama, oturum yenileme.
public static class AuthEndpoints
{
    public static void MapAuth(this WebApplication app)
    {
        var tokens = app.Services.GetRequiredService<Tokens>();
        var verification = app.Services.GetRequiredService<EmailVerification>();
        // Oturum sunucuda da kapanır: kopyalanmış bir token çıkıştan sonra işe yaramaz.
        app.MapPost("/auth/logout", async (HttpContext http, AppDb db) =>
        {
            if (http.User.FindFirstValue("sid") is not null)
            {
                var sid = SessionId(http.User);
                await db.Sessions.Where(s => s.Id == sid).ExecuteDeleteAsync();
            }
            http.Response.Cookies.Delete(AuthCookie, new CookieOptions { Path = "/api" });
            return Results.NoContent();
        });

        app.MapPost("/auth/register", async (RegisterReq r, AppDb db, HttpContext http) =>
        {
            var email = r.Email?.Trim().ToLowerInvariant() ?? "";
            var name = r.Name?.Trim() ?? "";
            if (!ValidEmail(email)) return Error("Geçerli bir e-posta girin");
            if (PasswordProblem(r.Password, email) is { } problem) return Error(problem);
            if (name.Length is 0 or > 50) return Error("İsim girin");
            if (await db.Users.AnyAsync(u => u.Email == email)) return Error("Bu e-posta zaten kayıtlı", 409);
            var user = new User { Email = email, Name = name };
            user.PasswordHash = hasher.HashPassword(user, r.Password!);
            db.Users.Add(user);
            try { await db.SaveChangesAsync(); }
            catch (DbUpdateException e) when (Db.IsConstraint(e)) { return Error("Bu e-posta zaten kayıtlı", 409); } // aynı anda iki kayıt
            verification.Send(user, http);
            await LoginGuard.Succeeded(db, user.Id, IpHash(user.Id, http));
            return await tokens.SignIn(http, db, user, r.Shared);
        }).RequireRateLimiting("auth");

        string IpHash(Guid userId, HttpContext http) => LoginGuard.IpHash(tokens.Key.Key, userId, ClientIp.Key(http.Connection.RemoteIpAddress));

        static IResult TooManyTries(TimeSpan wait) =>
            Error("Çok fazla hatalı deneme. {0} dakika sonra tekrar dene ya da şifreni sıfırla.", 429, Math.Ceiling(wait.TotalMinutes));

        // Kayıtlı olmayan e-postaya yapılan denemeler de kayıtlı olan gibi bekletilir: bekletmeden hesap varlığı anlaşılmasın.
        // shortcut: sayaç bellekte, sunucu yeniden başlayınca sıfırlanır; korunacak hesap olmadığı için yeter.
        var unknownTries = new MemoryCache(new MemoryCacheOptions { SizeLimit = 10_000 });

        app.MapPost("/auth/login", async (LoginReq r, AppDb db, ILogger<Program> log, HttpContext http) =>
        {
            var email = r.Email?.Trim().ToLowerInvariant() ?? "";
            var password = r.Password ?? "";
            if (password.Length > 128) return Error("E-posta veya şifre hatalı", 401);
            var user = await db.Users.FirstOrDefaultAsync(u => u.Email == email);
            if (user is null)
            {
                var key = LoginGuard.IpHash(tokens.Key.Key, Guid.Empty, $"{email}|{ClientIp.Key(http.Connection.RemoteIpAddress)}");
                var (now, tries) = (DateTime.UtcNow, unknownTries.Get(key) as (int Fails, DateTime Until)? ?? default);
                if (tries.Until > now) return TooManyTries(tries.Until - now);
                // Kayıtlı olmayan e-postada da aynı süre harcanır: yanıt süresinden hesap varlığı anlaşılmasın.
                hasher.VerifyHashedPassword(dummyUser, dummyHash, password);
                unknownTries.Set(key, (tries.Fails + 1, now + LoginGuard.Delay(tries.Fails + 1, LoginGuard.PerIp)),
                    new MemoryCacheEntryOptions { Size = 1, AbsoluteExpirationRelativeToNow = TimeSpan.FromDays(1) });
                return Error("E-posta veya şifre hatalı", 401);
            }
            var ip = IpHash(user.Id, http);
            if (await LoginGuard.Wait(db, user, ip) is { } wait)
                return TooManyTries(wait);
            var result = hasher.VerifyHashedPassword(user, user.PasswordHash, password);
            if (result == PasswordVerificationResult.Failed)
            {
                await LoginGuard.Failed(db, user, ip, log);
                return Error("E-posta veya şifre hatalı", 401);
            }
            // Hasher eski bir algoritma sürümü bildirirse şifre güncel ayarla yeniden saklanır.
            if (result == PasswordVerificationResult.SuccessRehashNeeded) user.PasswordHash = hasher.HashPassword(user, password);
            user.FailedLogins = 0;
            user.LockedUntil = null;
            await db.SaveChangesAsync();
            await LoginGuard.Succeeded(db, user.Id, ip);
            return await tokens.SignIn(http, db, user, r.Shared);
        }).RequireRateLimiting("auth");

        // Şifre sıfırlama. Bağlantıdaki token 30 dakika geçerli, ayrı audience taşır (giriş token'ı yerine geçemez)
        // ve şifre hash'i ile e-postadan bir damga içerir: biri değişince (sıfırlama dahil) eski bağlantılar kendiliğinden geçersiz olur.
        const string ResetAudience = "ortakhesap-reset";
        static string Stamp(User u) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(u.PasswordHash + u.Email)))[..16];

        // Sıfırlama e-postası: kişi başına dakikada 1, günde 5 (başkasının kutusu doldurulamasın); IP başına günde 20 ve toplam
        // günde 200 (çok hesap açan biri ücretsiz gönderim hakkını, günde 300, bitiremesin; kalanı doğrulama e-postalarına).
        // shortcut: sayaç bellekte, sunucu yeniden başlayınca sıfırlanır; yetmezse veritabanına taşınır.
        var resetMails = PartitionedRateLimiter.CreateChained(
            EmailVerification.MailLimit(x => x.User.ToString(), 1, TimeSpan.FromMinutes(1)), EmailVerification.MailLimit(x => x.User.ToString(), 5, TimeSpan.FromDays(1)),
            EmailVerification.MailLimit(x => x.Ip, app.Configuration.GetValue("ResetMails:PerIpPerDay", 20), TimeSpan.FromDays(1)), EmailVerification.MailLimit(_ => "", 200, TimeSpan.FromDays(1)));

        app.MapPost("/auth/forgot", async (EmailReq r, AppDb db, Mailer mailer, ILogger<Program> log, HttpContext http) =>
        {
            // Hesaptan bağımsız yanıt: gönderim kurulmadıysa "gönderildi" deyip kullanıcıyı boşuna bekletme.
            if (!mailer.Ready) return Error("Şifre sıfırlama e-postası şu an gönderilemiyor. Daha sonra tekrar dene.", 503);
            var email = r.Email?.Trim().ToLowerInvariant() ?? "";
            var user = email.Contains('@') && email.Length <= 254 ? await db.Users.FirstOrDefaultAsync(u => u.Email == email) : null;
            var site = EmailVerification.Site(app.Configuration);
            if (user is not null && resetMails.AttemptAcquire((user.Id, ClientIp.Key(http.Connection.RemoteIpAddress))).IsAcquired) // sınır aşılınca da yanıt aynı
            {
                var token = new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
                {
                    Claims = new Dictionary<string, object> { ["sub"] = user.Id.ToString(), ["stamp"] = Stamp(user) },
                    Issuer = Issuer, Audience = ResetAudience, Expires = DateTime.UtcNow.AddMinutes(30),
                    SigningCredentials = new(tokens.Key, SecurityAlgorithms.HmacSha256),
                });
                // Kullanıcının yazdığı hiçbir şey (adı dahil) e-postaya girmez: başkasının adresiyle kayıt olan biri, adına koyduğu
                // bağlantıyı bizim adımızla gönderemesin.
                var text = $"Merhaba,\n\nOrtak Hesap şifreni sıfırlamak için bu bağlantıyı aç (30 dakika geçerli):\n{site}/reset?token={token}\n\n"
                    + "Bu isteği sen yapmadıysan bu e-postayı yok say; şifren değişmez.";
                // Arka planda: yanıt süresi e-postanın kayıtlı olup olmadığını ele vermesin.
                _ = Task.Run(async () =>
                {
                    try { await mailer.Send(user.Email, "Ortak Hesap şifre sıfırlama", text); }
                    catch (Exception e) { log.LogError(e, "Sıfırlama e-postası gönderilemedi"); }
                });
            }
            // Kayıtlı olsun olmasın aynı yanıt: e-postanın kayıtlı olup olmadığı buradan öğrenilemez.
            return Results.NoContent();
        }).RequireRateLimiting("auth");

        app.MapPost("/auth/reset", async (ResetReq r, AppDb db) =>
        {
            var check = await new JsonWebTokenHandler().ValidateTokenAsync(r.Token ?? "", new TokenValidationParameters
            {
                IssuerSigningKey = tokens.Key, ValidIssuer = Issuer, ValidAudience = ResetAudience,
                ValidAlgorithms = [SecurityAlgorithms.HmacSha256], ClockSkew = TimeSpan.FromMinutes(1),
            });
            const string expired = "Bağlantı geçersiz ya da süresi dolmuş. Yeniden şifre sıfırlama iste.";
            if (!check.IsValid || !Guid.TryParse(check.ClaimsIdentity.FindFirst("sub")?.Value, out var uid)) return Error(expired);
            var user = await db.Users.FindAsync(uid);
            if (user is null || check.ClaimsIdentity.FindFirst("stamp")?.Value != Stamp(user)) return Error(expired);
            if (PasswordProblem(r.Password, user.Email) is { } problem) return Error(problem);
            user.PasswordHash = hasher.HashPassword(user, r.Password!);
            user.EmailVerifiedAt ??= DateTime.UtcNow; // bağlantı bu adrese gitmişti
            user.TokensValidAfter = DateTime.UtcNow; // açık oturumlar kapanır: şifreyi ele geçiren biri içeride kalmasın
            user.FailedLogins = 0;
            user.LockedUntil = null;
            await db.SaveChangesAsync();
            await db.Sessions.Where(s => s.UserId == uid).ExecuteDeleteAsync();
            await db.LoginTries.Where(t => t.UserId == uid).ExecuteDeleteAsync(); // şifresini yenileyen kişi beklemesin
            return Results.NoContent();
        }).RequireRateLimiting("auth");

        app.MapPost("/auth/verify", (VerifyReq r, AppDb db) => verification.Verify(r.Token, db)).RequireRateLimiting("auth");

        // Uygulamayı kullanan kişi 7 günde bir yeniden giriş yapmasın: istemci günde bir yeni token alır. Şifre değişirse eski
        // token buraya da giremez (OnTokenValidated), çalınmış oturum kendini yenileyemez.
        app.MapPost("/auth/renew", async (ClaimsPrincipal u, AppDb db, HttpContext http) =>
        {
            if (await db.Sessions.FindAsync(SessionId(u)) is not { } session) return Results.Unauthorized();
            session.ExpiresAt = DateTime.UtcNow + session.Lifetime;
            await db.SaveChangesAsync();
            return tokens.SendToken(http, session);
        }).RequireAuthorization();
    }
}
