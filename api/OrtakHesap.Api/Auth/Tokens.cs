using System.Security.Claims;
using System.Text;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;

namespace OrtakHesap.Api;

// Giriş token'ı ve çerezi: üretir, istekte doğrular.
public class Tokens
{
    public const string Issuer = "ortakhesap-api", Audience = "ortakhesap-app", AuthCookie = "oh_token";
    public readonly SymmetricSecurityKey Key;
    readonly bool development;

    // Anahtar kodda değil: geliştirmede user-secrets (docs/gelistirme.md), testte test ayarı, yayında ortam değişkeni Jwt__Key.
    public Tokens(IConfiguration config, IHostEnvironment env)
    {
        var jwtKey = config["Jwt:Key"];
        if (string.IsNullOrEmpty(jwtKey) || Encoding.UTF8.GetByteCount(jwtKey) < 32)
            throw new InvalidOperationException("Jwt:Key ayarı yok veya 32 bayttan kısa. docs/gelistirme.md içindeki user-secrets adımına bakın.");
        Key = new(Encoding.UTF8.GetBytes(jwtKey));
        development = env.IsDevelopment();
    }

    string Token(Session s) => new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
    {
        Claims = new Dictionary<string, object> { ["sub"] = s.UserId.ToString(), ["sid"] = s.Id.ToString() },
        Issuer = Issuer, Audience = Audience,
        Expires = s.ExpiresAt,
        SigningCredentials = new(Key, SecurityAlgorithms.HmacSha256),
    });

    // Yeni cihaz oturumu açar. Süresi geçmiş oturumlar listede birikmesin.
    public async Task<IResult> SignIn(HttpContext http, AppDb db, User u, bool shared = false)
    {
        var now = DateTime.UtcNow;
        await db.Sessions.Where(s => s.UserId == u.Id && s.ExpiresAt < now).ExecuteDeleteAsync();
        var session = new Session { UserId = u.Id, Shared = shared, Device = Session.DeviceName(http.Request.Headers.UserAgent.ToString()) };
        session.ExpiresAt = now + session.Lifetime;
        db.Sessions.Add(session);
        await db.SaveChangesAsync();
        return SendToken(http, session);
    }

    // Giriş: telefon uygulamasına token gövdede gider; tarayıcıya yalnız httpOnly çerezde (JavaScript okuyamaz, XSS'te çalınamaz).
    // Tarayıcı POST'ta Origin başlığını kendisi koyar, sayfadaki kod kaldıramaz; telefon uygulaması hiç göndermez.
    // SameSite=Strict: başka siteden gelen istekte çerez gitmez, CSRF olmaz. Path=/api: yalnız API isteklerine gider.
    // Ortak cihazda çerezin süresi yoktur: tarayıcı kapanınca silinir.
    public IResult SendToken(HttpContext http, Session session)
    {
        var token = Token(session);
        http.Response.Cookies.Append(AuthCookie, token, new CookieOptions
        {
            HttpOnly = true, SameSite = SameSiteMode.Strict, Path = "/api", MaxAge = session.Shared ? null : session.Lifetime,
            Secure = http.Request.IsHttps || !development,
        });
        return http.Request.Headers.Origin.Count > 0 ? Results.Ok(new { userId = session.UserId }) : Results.Ok(new { token, userId = session.UserId });
    }

    public static void AddTo(IServiceCollection services, Tokens tokens)
    {
        services.AddSingleton(tokens);
        services.AddAuthentication().AddJwtBearer(o =>
        {
            o.MapInboundClaims = false; // "sub" adıyla kalsın
            o.TokenValidationParameters = new()
            {
                IssuerSigningKey = tokens.Key, ValidIssuer = Issuer, ValidAudience = Audience,
                ValidAlgorithms = [SecurityAlgorithms.HmacSha256], ClockSkew = TimeSpan.FromMinutes(1),
            };
            // Web uygulaması token'ı hiç görmez: httpOnly çerezde gelir. Telefon uygulaması Authorization başlığı gönderir.
            o.Events = new()
            {
                OnMessageReceived = c => { c.Token ??= c.Request.Cookies[AuthCookie]; return Task.CompletedTask; },
                // İmza geçerli olsa da: kullanıcı silinmişse ya da token şifre değişikliğinden önce verilmişse reddet.
                // ValidFrom (nbf) token'ın verildiği saniye; TokensValidAfter da saniyeye yuvarlanır, yeni token geçerli kalır.
                OnTokenValidated = async c =>
                {
                    // Oturum (sid) silinmişse de reddet: çıkış yapılan ya da listeden kapatılan cihaz içeride kalmasın.
                    var db = c.HttpContext.RequestServices.GetRequiredService<AppDb>();
                    if (!Guid.TryParse(c.Principal!.FindFirstValue("sub"), out var uid) || !Guid.TryParse(c.Principal!.FindFirstValue("sid"), out var sid)) { c.Fail("Oturum yok"); return; }
                    var s = await db.Sessions.Where(x => x.Id == sid && x.UserId == uid)
                        .Join(db.Users, x => x.UserId, x => x.Id, (x, usr) => new { usr.TokensValidAfter, x.LastSeenAt }).FirstOrDefaultAsync();
                    if (s is null || (s.TokensValidAfter is { } after && c.SecurityToken.ValidFrom < after)) { c.Fail("Oturum kapatılmış"); return; }
                    var now = DateTime.UtcNow;
                    if (s.LastSeenAt < now.AddHours(-1)) // her istekte yazma
                        await db.Sessions.Where(x => x.Id == sid).ExecuteUpdateAsync(x => x.SetProperty(y => y.LastSeenAt, now));
                },
            };
        });
        services.AddAuthorization();
    }
}
