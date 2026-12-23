using System.Security.Claims;
using System.Threading.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;
using static OrtakHesap.Api.Tokens;

namespace OrtakHesap.Api;

// E-posta doğrulama. Doğrulanmamış hesap da çalışır, yalnız uyarı görür: adresini yanlış yazan kişi, şifresini unutup
// hesabını kaybetmeden önce fark etsin. Bağlantı 3 gün geçerli ve yalnız gönderildiği adresi doğrular.
public class EmailVerification(IConfiguration config, Tokens tokens, Mailer mailer, ILogger<EmailVerification> log)
{
    const string Audience = "ortakhesap-verify";

    // Şifre sıfırlamanın günlük hakkından ayrı (AuthEndpoints, 200): çok hesap açan biri başkalarının sıfırlama e-postasını engelleyemesin.
    // shortcut: sayaç bellekte, sunucu yeniden başlayınca sıfırlanır; yetmezse veritabanına taşınır.
    readonly PartitionedRateLimiter<(Guid User, string Ip)> limit = PartitionedRateLimiter.CreateChained(
        MailLimit(x => x.User.ToString(), 1, TimeSpan.FromMinutes(1)), MailLimit(x => x.User.ToString(), 5, TimeSpan.FromDays(1)),
        MailLimit(x => x.Ip, config.GetValue("VerifyMails:PerIpPerDay", 10), TimeSpan.FromDays(1)), MailLimit(_ => "", config.GetValue("VerifyMails:PerDay", 80), TimeSpan.FromDays(1)));

    internal static PartitionedRateLimiter<(Guid User, string Ip)> MailLimit(Func<(Guid User, string Ip), string> key, int count, TimeSpan window) =>
        PartitionedRateLimiter.Create<(Guid User, string Ip), string>(x => RateLimitPartition.GetFixedWindowLimiter(key(x), _ => new FixedWindowRateLimiterOptions { PermitLimit = count, Window = window }));

    // Bağlantının adresi istekten (Host başlığı) alınmaz: saldırgan kendi sitesine giden bağlantı ürettiremesin.
    internal static string Site(IConfiguration config) => (config["App:Url"] ?? config["RENDER_EXTERNAL_URL"] ?? "http://localhost:8081").TrimEnd('/');

    // false: gönderim kurulu değil ya da sınır doldu. E-posta arka planda gider, kayıt onu beklemez.
    public bool Send(User user, HttpContext http)
    {
        if (!mailer.Ready || !limit.AttemptAcquire((user.Id, ClientIp.Key(http.Connection.RemoteIpAddress))).IsAcquired) return false;
        var token = new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
        {
            Claims = new Dictionary<string, object> { ["sub"] = user.Id.ToString(), ["mail"] = user.Email },
            Issuer = Issuer, Audience = Audience, Expires = DateTime.UtcNow.AddDays(3),
            SigningCredentials = new(tokens.Key, SecurityAlgorithms.HmacSha256),
        });
        var to = user.Email;
        // Kullanıcının yazdığı ad e-postaya girmez (AuthEndpoints, sıfırlama).
        var text = $"Merhaba,\n\nOrtak Hesap'ta bu e-posta adresiyle bir hesap var. Adresin senin olduğunu doğrulamak için bu bağlantıyı aç (3 gün geçerli):\n{Site(config)}/verify?token={token}\n\n"
            + "Bu hesabı sen açmadıysan bu e-postayı yok say.";
        _ = Task.Run(async () =>
        {
            try { await mailer.Send(to, "Ortak Hesap e-posta doğrulama", text); }
            catch (Exception e) { log.LogError(e, "Doğrulama e-postası gönderilemedi"); }
        });
        return true;
    }

    public async Task<IResult> Verify(string? token, AppDb db)
    {
        var check = await new JsonWebTokenHandler().ValidateTokenAsync(token ?? "", new TokenValidationParameters
        {
            IssuerSigningKey = tokens.Key, ValidIssuer = Issuer, ValidAudience = Audience,
            ValidAlgorithms = [SecurityAlgorithms.HmacSha256], ClockSkew = TimeSpan.FromMinutes(1),
        });
        var mail = check.IsValid ? check.ClaimsIdentity.FindFirst("mail")?.Value : null;
        if (mail is null || !Guid.TryParse(check.ClaimsIdentity.FindFirst("sub")?.Value, out var uid)
            || await db.Users.FirstOrDefaultAsync(u => u.Id == uid && u.Email == mail) is not { } user) // adres sonradan değiştiyse eski bağlantı geçmez
            return Error("Bağlantı geçersiz ya da süresi dolmuş. Gruplar ekranından yeniden doğrulama iste.");
        user.EmailVerifiedAt ??= DateTime.UtcNow;
        await db.SaveChangesAsync();
        return Results.NoContent();
    }

    public async Task<IResult> Resend(ClaimsPrincipal u, AppDb db, HttpContext http)
    {
        var uid = UserId(u);
        var user = await db.Users.FirstAsync(x => x.Id == uid);
        if (user.EmailVerifiedAt is not null || await Demo.Users(db).AnyAsync(x => x.Id == uid)) return Results.NoContent();
        if (!mailer.Ready) return Error("Doğrulama e-postası şu an gönderilemiyor. Daha sonra tekrar dene.", 503);
        return Send(user, http) ? Results.NoContent() : Error("Az önce gönderildi ya da günlük sınır doldu. İstenmeyen (spam) klasörüne de bak.", 429);
    }

    // Uyarı gösterilsin mi: e-posta gönderilemiyorsa kullanıcının yapabileceği bir şey yok.
    public async Task<bool> Missing(Guid uid, AppDb db) =>
        mailer.Ready && await db.Users.AnyAsync(x => x.Id == uid && x.EmailVerifiedAt == null) && !await Demo.Users(db).AnyAsync(x => x.Id == uid);
}
