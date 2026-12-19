using System.Net;
using System.Net.Mail;
using System.Threading.RateLimiting;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;
using OrtakHesap.Api;

var builder = WebApplication.CreateBuilder(args);

// Anahtar kodda değil: geliştirmede user-secrets (README), testte test ayarı, yayında ortam değişkeni Jwt__Key.
var jwtKey = builder.Configuration["Jwt:Key"];
if (string.IsNullOrEmpty(jwtKey) || Encoding.UTF8.GetByteCount(jwtKey) < 32)
    throw new InvalidOperationException("Jwt:Key ayarı yok veya 32 bayttan kısa. README'deki user-secrets adımına bakın.");
var signingKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtKey));

const int ActivityPage = 100;
const string Issuer = "ortakhesap-api", Audience = "ortakhesap-app", AuthCookie = "oh_token";

// Yayında ConnectionStrings__Postgres verilir (PostgreSQL); verilmezse geliştirmedeki gibi SQLite dosyası.
var pg = builder.Configuration.GetConnectionString("Postgres");
// Yayında konteyner dosyaları silinir; SQLite'a sessizce düşüp veriyi kaybetme.
if (string.IsNullOrEmpty(pg) && builder.Environment.IsProduction())
    throw new InvalidOperationException("Yayında ConnectionStrings__Postgres ortam değişkeni gerekli (README, Yayına alma).");
if (!string.IsNullOrEmpty(pg))
    builder.Services.AddDbContext<AppDb, PgDb>(o => o.UseNpgsql(Db.NpgsqlConnectionString(pg)));
else
    builder.Services.AddDbContext<AppDb>(o => o.UseSqlite(builder.Configuration.GetConnectionString("Db") ?? "Data Source=ortakhesap.db"));
builder.Services.AddAuthentication().AddJwtBearer(o =>
{
    o.MapInboundClaims = false; // "sub" adıyla kalsın
    o.TokenValidationParameters = new()
    {
        IssuerSigningKey = signingKey, ValidIssuer = Issuer, ValidAudience = Audience,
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
builder.Services.AddAuthorization();
builder.Services.AddSingleton<Mailer>();
builder.Services.AddHostedService<KeepAwake>();

// Origin listesi verilmezse (geliştirme) her kaynak açık: token çerezde değil Authorization başlığında,
// bu yüzden başka site kullanıcının adına istek atamaz. Yayında Cors:Origins ile daraltılır.
var origins = builder.Configuration.GetSection("Cors:Origins").Get<string[]>() ?? [];
builder.Services.AddCors(o => o.AddDefaultPolicy(p =>
    (origins.Length > 0 ? p.WithOrigins(origins) : p.AllowAnyOrigin()).AllowAnyHeader().AllowAnyMethod()));

// Deneme yanılmaya karşı: giriş/kayıt IP başına, davet koduyla katılma kullanıcı başına dakikada sınırlı.
// Ters proxy arkasında gerçek IP'yi X-Forwarded-For'dan okumak için Dockerfile ASPNETCORE_FORWARDEDHEADERS_ENABLED=true verir.
var authPerMinute = builder.Configuration.GetValue("RateLimit:AuthPerMinute", 10);
var joinPerMinute = builder.Configuration.GetValue("RateLimit:JoinPerMinute", 10);
// Her yazma isteği kullanıcı başına sınırlı: tek hesap ücretsiz (küçük) veritabanını dolduramasın.
var writesPerMinute = builder.Configuration.GetValue("RateLimit:WritesPerMinute", 60);
var writesPerDay = builder.Configuration.GetValue("RateLimit:WritesPerDay", 1000);
builder.Services.AddRateLimiter(o =>
{
    o.GlobalLimiter = PartitionedRateLimiter.Create<HttpContext, string>(http =>
        HttpMethods.IsGet(http.Request.Method) || http.User.FindFirstValue("sub") is not { } uid
            ? RateLimitPartition.GetNoLimiter("")
            : RateLimitPartition.GetFixedWindowLimiter(uid, _ => new FixedWindowRateLimiterOptions { PermitLimit = writesPerMinute, Window = TimeSpan.FromMinutes(1) }));
    o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    o.OnRejected = (ctx, ct) => new ValueTask(ctx.HttpContext.Response.WriteAsJsonAsync(new { error = "Çok fazla deneme. Bir dakika sonra tekrar deneyin." }, ct));
    o.AddPolicy("auth", http => RateLimitPartition.GetFixedWindowLimiter(ClientIp.Key(http.Connection.RemoteIpAddress),
        _ => new FixedWindowRateLimiterOptions { PermitLimit = authPerMinute, Window = TimeSpan.FromMinutes(1) }));
    o.AddPolicy("join", http => RateLimitPartition.GetFixedWindowLimiter(http.User.FindFirstValue("sub") ?? "?",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = joinPerMinute, Window = TimeSpan.FromMinutes(1) }));
});
// Fiş 5 MB; geri kalan her istek küçük JSON. Daha büyük gövde baştan reddedilir.
builder.WebHost.ConfigureKestrel(k => k.Limits.MaxRequestBodySize = 6 * 1024 * 1024);

var app = builder.Build();

// Şema EF migrations ile kurulur ve güncellenir: SQLite için Migrations/, PostgreSQL için Migrations/Postgres.
using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<AppDb>();
    db.Database.Migrate();
    // Eski sürümde son üyesi ayrılan grup sahipsiz kalıyordu. Geçerli davet kodu da yoksa ona bir daha kimse erişemez.
    var now = DateTime.UtcNow;
    await DeleteGroups(db, db.Groups.Where(g => !g.Members.Any() && !db.Invites.Any(i => i.GroupId == g.Id && i.ExpiresAt > now)));
}

// Barındırıcının önünde birden çok proxy varsa X-Forwarded-For'un son adresi kullanıcı değil proxy'dir: herkes aynı
// deneme sınırını paylaşır. Gerçek adresi koyan, dışarıdan taklit edilemeyen başlığın adı ayarla verilir (render.yaml).
if (app.Configuration["RateLimit:IpHeader"] is { Length: > 0 } ipHeader)
    app.Use((ctx, next) =>
    {
        if (IPAddress.TryParse(ctx.Request.Headers[ipHeader], out var ip)) ctx.Connection.RemoteIpAddress = ip;
        return next();
    });
if (!app.Environment.IsDevelopment())
{
    app.UseHsts();
    app.UseHttpsRedirection();
}
app.Use((ctx, next) =>
{
    var h = ctx.Response.Headers;
    h.XContentTypeOptions = "nosniff";
    h.XFrameOptions = "DENY";
    h["Referrer-Policy"] = "no-referrer";
    h.CacheControl = "no-store"; // kişisel veri ara belleklerde kalmasın
    return next();
});
// Yayında tek servis: API /api altında, geri kalan her adres web uygulaması (wwwroot, Dockerfile koyar).
// Geliştirmede wwwroot yok; API kök adreste de cevap verir (telefon uygulaması ve testler böyle çağırır).
app.UsePathBase("/api");
var web = Path.Combine(app.Environment.ContentRootPath, "wwwroot");
if (File.Exists(Path.Combine(web, "index.html")))
    app.MapWhen(c => !c.Request.PathBase.HasValue, w =>
    {
        // Adında içerik özeti olan dosyalar değişmez, bir kez iner. Diğerleri (index.html, sw.js) her açılışta sorulur.
        // Sayfa yalnız kendi adresimizden kod çalıştırır: araya girmiş bir betik yüklenmez. style: react-native-web stilleri satır içi yazar.
        w.Use((c, next) =>
        {
            c.Response.Headers.ContentSecurityPolicy = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";
            return next();
        });
        static string Cache(string path) => path.StartsWith("/_expo/static/") || path.StartsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache";
        w.UseDefaultFiles();
        w.UseStaticFiles(new StaticFileOptions { OnPrepareResponse = c => c.Context.Response.Headers.CacheControl = Cache(c.Context.Request.Path) });
        w.Run(c => // /groups gibi uygulama adresleri
        {
            c.Response.Headers.CacheControl = "no-cache";
            // Olmayan paket dosyası yerine sayfa dönerse service worker onu paket diye saklar, site boş açılır.
            if (Cache(c.Request.Path) != "no-cache") { c.Response.StatusCode = 404; return Task.CompletedTask; }
            c.Response.ContentType = "text/html; charset=utf-8";
            return c.Response.SendFileAsync(Path.Combine(web, "index.html"));
        });
    });
app.UseRouting(); // UsePathBase'den sonra: yollar /api öneki olmadan eşleşsin
app.UseCors();
app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();
// Günlük sınır bellekte değil veritabanında sayılır: ücretsiz sunucu uyuyup uyanınca sıfırlanmasın. Yer kaplayan her
// işlem geçmişe (Activities) yazıldığı için son 24 saatin geçmiş kayıtları sayılır.
app.Use(async (ctx, next) =>
{
    if (!HttpMethods.IsGet(ctx.Request.Method) && ctx.Request.Path.StartsWithSegments("/groups") && ctx.User.FindFirstValue("sub") is { } sub)
    {
        var (uid, since) = (Guid.Parse(sub), DateTime.UtcNow.AddDays(-1));
        if (await ctx.RequestServices.GetRequiredService<AppDb>().Activities.CountAsync(a => a.UserId == uid && a.At > since) >= writesPerDay)
        {
            await Error("Günlük işlem sınırına ulaştınız. Yarın tekrar deneyin.", 429).ExecuteAsync(ctx);
            return;
        }
    }
    await next();
});

var hasher = new PasswordHasher<User>();
var dummyUser = new User { Email = "", Name = "" };
var dummyHash = hasher.HashPassword(dummyUser, "zamanlama-icin-sahte-sifre");
string[] commonPasswords = ["12345678", "123456789", "1234567890", "password", "password1", "qwertyui", "qwerty123", "11111111",
    "00000000", "87654321", "abcd1234", "iloveyou", "sifre123", "parola123", "asdfghjk", "galatasaray", "fenerbahce", "besiktas"];

// Boyut sınırı: çok uzun şifre hash'i sunucuyu yorar. Yaygın/tahmin edilir şifreler reddedilir.
string? PasswordProblem(string? p, string email)
{
    if (p is null || p.Length < 8) return "Şifre en az 8 karakter olmalı";
    if (p.Length > 128) return "Şifre en fazla 128 karakter olabilir";
    if (p.Distinct().Count() < 4 || commonPasswords.Contains(p.ToLowerInvariant()) || p.Equals(email, StringComparison.OrdinalIgnoreCase)
        || p.Equals(email.Split('@')[0], StringComparison.OrdinalIgnoreCase))
        return "Bu şifre çok kolay tahmin edilir; başka bir şifre seçin";
    return null;
}
var label = new Dictionary<string, string>
{
    ["card"] = "Kart", ["cash"] = "Nakit", ["transfer"] = "Havale",
    ["market"] = "Market", ["food"] = "Yemek", ["bills"] = "Fatura", ["rent"] = "Kira", ["transport"] = "Ulaşım", ["fun"] = "Eğlence", ["other"] = "Diğer",
};
string[] kinds = ["expense", "settlement"], methods = ["card", "cash", "transfer"],
    categories = ["market", "food", "bills", "rent", "transport", "fun", "other"],
    imageTypes = ["image/jpeg", "image/png", "image/webp", "image/heic"];
const string RenamedPrefix = "Yeni ad: ";
const int MaxReceiptBytes = 5 * 1024 * 1024;
const string RemovedName = "Silinen üye";
const int MaxPeople = 50; // gruptaki kişi; sınırsız olursa tek harcama binlerce satır yazar ve küçük veritabanını doldurur
const long MaxAmountCents = 100_000_000_000; // 1 milyar ₺; JS'in güvenli tam sayı sınırının çok altında

// Grupları bütün kayıtları ve fişleriyle siler.
static async Task DeleteGroups(AppDb db, IQueryable<Group> groups)
{
    var ids = await groups.Select(g => g.Id).ToListAsync();
    await db.Expenses.Where(e => ids.Contains(e.GroupId)).ExecuteDeleteAsync(); // önce: harcamadaki kişi silinemez
    await db.Groups.Where(g => ids.Contains(g.Id)).ExecuteDeleteAsync();
}

static bool SameName(string a, string b) =>
    string.Compare(a, b, System.Globalization.CultureInfo.GetCultureInfo("tr-TR"), System.Globalization.CompareOptions.IgnoreCase) == 0;

// Aynı adlı iki kişi ayırt edilemez, ödeme yanlış kişiye yazılır: ikincisi "Mehmet (2)" olur.
static string FreeName(IReadOnlyCollection<string> taken, string name)
{
    var free = name;
    for (var n = 2; taken.Any(t => SameName(t, free)); n++) free = $"{(name.Length > 45 ? name[..45] : name)} ({n})";
    return free;
}

static Task<List<string>> PeopleNames(AppDb db, Guid groupId) => db.People.Where(p => p.GroupId == groupId).Select(p => p.Name).ToListAsync();
static IResult TooManyPeople() => Error($"Bir grupta en fazla {MaxPeople} kişi olabilir", 409);

static IResult Error(string message, int status = 400) => Results.Json(new { error = message }, statusCode: status);
static Guid UserId(ClaimsPrincipal u) => Guid.Parse(u.FindFirstValue("sub")!);
static Guid SessionId(ClaimsPrincipal u) => Guid.Parse(u.FindFirstValue("sid")!);

// Aynı anahtarla gelen işler sırayla yapılır; kilit veritabanında olduğu için birden çok sunucuda da geçerlidir ve işlem
// bitince kendiliğinden bırakılır. SQLite'ta (geliştirme) yazma işlemi zaten bütün veritabanını kilitler (BEGIN IMMEDIATE).
static async Task<IDbContextTransaction> OneAtATime(AppDb db, string key)
{
    var tx = await db.Database.BeginTransactionAsync();
    if (db.Database.IsNpgsql()) await db.Database.ExecuteSqlAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key}, 0))");
    return tx;
}

string Token(Session s) => new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
{
    Claims = new Dictionary<string, object> { ["sub"] = s.UserId.ToString(), ["sid"] = s.Id.ToString() },
    Issuer = Issuer, Audience = Audience,
    Expires = s.ExpiresAt,
    SigningCredentials = new(signingKey, SecurityAlgorithms.HmacSha256),
});

// Yeni cihaz oturumu açar. Süresi geçmiş oturumlar listede birikmesin.
async Task<IResult> SignIn(HttpContext http, AppDb db, User u, bool shared = false)
{
    var now = DateTime.UtcNow;
    await db.Sessions.Where(s => s.UserId == u.Id && s.ExpiresAt < now).ExecuteDeleteAsync();
    var session = new Session { UserId = u.Id, Shared = shared, Device = Session.DeviceName(http.Request.Headers.UserAgent.ToString()) };
    session.ExpiresAt = now + session.Lifetime;
    db.Sessions.Add(session);
    await db.SaveChangesAsync();
    return SendToken(http, session);
}

// Giriş: token gövdede (telefon uygulaması saklar) ve httpOnly çerezde (web; JavaScript okuyamaz, XSS'te çalınamaz).
// SameSite=Strict: başka siteden gelen istekte çerez gitmez, CSRF olmaz. Path=/api: yalnız API isteklerine gider.
// Ortak cihazda çerezin süresi yoktur: tarayıcı kapanınca silinir.
IResult SendToken(HttpContext http, Session session)
{
    var token = Token(session);
    http.Response.Cookies.Append(AuthCookie, token, new CookieOptions
    {
        HttpOnly = true, SameSite = SameSiteMode.Strict, Path = "/api", MaxAge = session.Shared ? null : session.Lifetime,
        Secure = http.Request.IsHttps || !app.Environment.IsDevelopment(),
    });
    return Results.Ok(new { token, userId = session.UserId });
}

// ---- Hesap ----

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

// Barındırıcının sağlık denetimi (Render healthCheckPath). Veritabanına bakmaz: sürekli sorulur, Neon hiç uyumaz ve ücretsiz
// aylık süresi biter. Veritabanı yoksa sunucu zaten açılmaz (yukarıda Migrate).
// version: yayındaki kodun commit'i (Render verir); yeni sürümün gerçekten açıldığı buradan anlaşılır.
app.MapGet("/health", () => new { status = "ok", version = app.Configuration["RENDER_GIT_COMMIT"]?[..7] });

// Son başarılı yedeğin zamanı; yedek betiği veritabanının açıklamasına yazar, nabiz.yml eskiyse uyarır.
app.MapGet("/health/backup", async (AppDb db) =>
{
    if (!db.Database.IsNpgsql()) return Results.NotFound();
    var note = await db.Database.SqlQueryRaw<string>("SELECT coalesce(shobj_description(oid, 'pg_database'), '') AS \"Value\" FROM pg_database WHERE datname = current_database()").SingleAsync();
    return note.StartsWith("son-yedek ") ? Results.Ok(new { lastBackup = note["son-yedek ".Length..] }) : Results.NotFound();
}).RequireRateLimiting("auth");

static bool ValidEmail(string email) => email.Length <= 254 && MailAddress.TryCreate(email, out var addr) && addr.Address == email && email.Contains('.');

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
    await db.SaveChangesAsync();
    await LoginGuard.Succeeded(db, user.Id, IpHash(user.Id, http));
    return await SignIn(http, db, user, r.Shared);
}).RequireRateLimiting("auth");

string IpHash(Guid userId, HttpContext http) => LoginGuard.IpHash(signingKey.Key, userId, ClientIp.Key(http.Connection.RemoteIpAddress));

static IResult TooManyTries(TimeSpan wait) =>
    Error($"Çok fazla hatalı deneme. {Math.Ceiling(wait.TotalMinutes)} dakika sonra tekrar dene ya da şifreni sıfırla.", 429);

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
        var key = LoginGuard.IpHash(signingKey.Key, Guid.Empty, $"{email}|{ClientIp.Key(http.Connection.RemoteIpAddress)}");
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
    return await SignIn(http, db, user, r.Shared);
}).RequireRateLimiting("auth");

// Şifre sıfırlama. Bağlantıdaki token 30 dakika geçerli, ayrı audience taşır (giriş token'ı yerine geçemez)
// ve şifre hash'i ile e-postadan bir damga içerir: biri değişince (sıfırlama dahil) eski bağlantılar kendiliğinden geçersiz olur.
const string ResetAudience = "ortakhesap-reset";
static string Stamp(User u) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(u.PasswordHash + u.Email)))[..16];

// Sıfırlama e-postası: kişi başına dakikada 1, günde 5 (başkasının kutusu doldurulamasın); IP başına günde 20 ve toplam
// günde 250 (çok hesap açan biri ücretsiz gönderim hakkını, günde 300, bitiremesin).
// shortcut: sayaç bellekte, sunucu yeniden başlayınca sıfırlanır; yetmezse veritabanına taşınır.
static PartitionedRateLimiter<(Guid User, string Ip)> MailLimit(Func<(Guid User, string Ip), string> key, int count, TimeSpan window) =>
    PartitionedRateLimiter.Create<(Guid User, string Ip), string>(x => RateLimitPartition.GetFixedWindowLimiter(key(x), _ => new FixedWindowRateLimiterOptions { PermitLimit = count, Window = window }));
var resetMails = PartitionedRateLimiter.CreateChained(
    MailLimit(x => x.User.ToString(), 1, TimeSpan.FromMinutes(1)), MailLimit(x => x.User.ToString(), 5, TimeSpan.FromDays(1)),
    MailLimit(x => x.Ip, app.Configuration.GetValue("ResetMails:PerIpPerDay", 20), TimeSpan.FromDays(1)), MailLimit(_ => "", 250, TimeSpan.FromDays(1)));

app.MapPost("/auth/forgot", async (EmailReq r, AppDb db, Mailer mailer, ILogger<Program> log, HttpContext http) =>
{
    // Hesaptan bağımsız yanıt: gönderim kurulmadıysa "gönderildi" deyip kullanıcıyı boşuna bekletme.
    if (!mailer.Ready) return Error("Şifre sıfırlama e-postası şu an gönderilemiyor. Daha sonra tekrar dene.", 503);
    var email = r.Email?.Trim().ToLowerInvariant() ?? "";
    var user = email.Contains('@') && email.Length <= 254 ? await db.Users.FirstOrDefaultAsync(u => u.Email == email) : null;
    // Bağlantının adresi istekten (Host başlığı) alınmaz: saldırgan kendi sitesine giden bağlantı ürettiremesin.
    var site = (app.Configuration["App:Url"] ?? app.Configuration["RENDER_EXTERNAL_URL"] ?? "http://localhost:8081").TrimEnd('/');
    if (user is not null && resetMails.AttemptAcquire((user.Id, ClientIp.Key(http.Connection.RemoteIpAddress))).IsAcquired) // sınır aşılınca da yanıt aynı
    {
        var token = new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
        {
            Claims = new Dictionary<string, object> { ["sub"] = user.Id.ToString(), ["stamp"] = Stamp(user) },
            Issuer = Issuer, Audience = ResetAudience, Expires = DateTime.UtcNow.AddMinutes(30),
            SigningCredentials = new(signingKey, SecurityAlgorithms.HmacSha256),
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
        IssuerSigningKey = signingKey, ValidIssuer = Issuer, ValidAudience = ResetAudience,
        ValidAlgorithms = [SecurityAlgorithms.HmacSha256], ClockSkew = TimeSpan.FromMinutes(1),
    });
    const string expired = "Bağlantı geçersiz ya da süresi dolmuş. Yeniden şifre sıfırlama iste.";
    if (!check.IsValid || !Guid.TryParse(check.ClaimsIdentity.FindFirst("sub")?.Value, out var uid)) return Error(expired);
    var user = await db.Users.FindAsync(uid);
    if (user is null || check.ClaimsIdentity.FindFirst("stamp")?.Value != Stamp(user)) return Error(expired);
    if (PasswordProblem(r.Password, user.Email) is { } problem) return Error(problem);
    user.PasswordHash = hasher.HashPassword(user, r.Password!);
    user.TokensValidAfter = DateTime.UtcNow; // açık oturumlar kapanır: şifreyi ele geçiren biri içeride kalmasın
    user.FailedLogins = 0;
    user.LockedUntil = null;
    await db.SaveChangesAsync();
    await db.Sessions.Where(s => s.UserId == uid).ExecuteDeleteAsync();
    await db.LoginTries.Where(t => t.UserId == uid).ExecuteDeleteAsync(); // şifresini yenileyen kişi beklemesin
    return Results.NoContent();
}).RequireRateLimiting("auth");

// Tek dokunuşla deneme: her istekte ziyaretçiye özel bir hesap ve örnek verili "Demo Ev" grubu açılır; kimse başkasının
// demosunu görmez ya da bozmaz. Yalnız Demo:Enabled açıkken vardır. 24 saati geçen demolar yeni demo açılırken silinir.
if (app.Configuration.GetValue("Demo:Enabled", false))
{
    app.MapPost("/auth/demo", async (AppDb db, HttpContext http) =>
    {
        var now = DateTime.UtcNow;
        await Demo.DeleteOlderThan(db, now.AddHours(-24));
        // Ücretsiz veritabanı küçük: demo düğmesine art arda basan biri onu dolduramasın.
        if (await Demo.Users(db).CountAsync() >= 500) return Error("Demo şu an çok yoğun. Ücretsiz kayıt olup deneyebilirsin.", 503);
        const string DemoName = "Deniz";
        var user = new User { Email = Demo.NewEmail(now), Name = DemoName };
        user.PasswordHash = hasher.HashPassword(user, Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)));
        var group = new Group { Name = "Demo Ev" };
        group.Members.Add(new GroupMember { UserId = user.Id });
        Person me = new() { GroupId = group.Id, UserId = user.Id, Name = DemoName },
            ayse = new() { GroupId = group.Id, Name = "Ayşe", CreatedAt = me.CreatedAt.AddSeconds(1) },
            bora = new() { GroupId = group.Id, Name = "Bora", CreatedAt = me.CreatedAt.AddSeconds(2) };
        db.Users.Add(user);
        db.Groups.Add(group);
        db.People.AddRange(me, ayse, bora);
        db.Expenses.AddRange(
            DemoSample(group.Id, "Market", 45_000, me, "card", "market", now.AddDays(-1), me, ayse, bora),
            DemoSample(group.Id, "Elektrik faturası", 30_000, ayse, "transfer", "bills", now.AddDays(-4), me, ayse, bora),
            DemoSample(group.Id, "Pizza", 18_000, bora, "cash", "food", now.AddDays(-2), me, bora),
            DemoSample(group.Id, "Taksi", 12_000, me, "card", "transport", now.AddDays(-9), me, ayse));
        AddDemoPast(db, group.Id, now, me, ayse, bora);
        // Değişiklik geçmişi boş görünmesin: demo harcamaları, demo kullanıcısı eklemiş gibi kaydedilir.
        var list = db.Expenses.Local.ToList();
        db.Activities.Add(new Activity { GroupId = group.Id, UserId = user.Id, Kind = "group_created", Title = group.Name, At = list.Min(e => e.Date).AddDays(-1) });
        db.Activities.AddRange(list.Select(e => new Activity { GroupId = group.Id, UserId = user.Id, Kind = "expense_added", Title = e.Title, AmountCents = e.AmountCents, At = e.Date }));
        await db.SaveChangesAsync();
        return await SignIn(http, db, user);
    }).RequireRateLimiting("auth");
}

static Expense DemoSample(Guid groupId, string title, long cents, Person payer, string method, string category, DateTime date, params Person[] who) => new()
{
    GroupId = groupId, Title = title, AmountCents = cents, PayerId = payer.Id, Kind = "expense", Method = method, Category = category, Date = date,
    Participants = who.Select((p, pos) => new ExpenseParticipant { PersonId = p.Id, Pos = pos }).ToList(),
};

// İstatistik grafiği boş görünmesin: demo grubuna önceki 5 aydan örnek harcamalar.
static void AddDemoPast(AppDb db, Guid groupId, DateTime now, Person me, Person ayse, Person bora)
{
    DateTime At(int monthsAgo, int day, int hour) => new DateTime(now.Year, now.Month, 1, hour, 15, 0, DateTimeKind.Utc).AddMonths(-monthsAgo).AddDays(day - 1);
    db.Expenses.AddRange(
        DemoSample(groupId, "Market", 38_000, me, "card", "market", At(5, 6, 18), me, ayse, bora),
        DemoSample(groupId, "Doğalgaz faturası", 26_000, ayse, "transfer", "bills", At(5, 14, 10), me, ayse, bora),
        DemoSample(groupId, "Kahvaltı", 15_000, bora, "cash", "food", At(5, 22, 11), me, ayse, bora),
        DemoSample(groupId, "Market", 42_000, ayse, "card", "market", At(4, 3, 19), me, ayse, bora),
        DemoSample(groupId, "İnternet faturası", 31_000, me, "transfer", "bills", At(4, 12, 9), me, ayse, bora),
        DemoSample(groupId, "Sinema", 24_000, bora, "card", "fun", At(4, 18, 21), me, ayse, bora),
        DemoSample(groupId, "Otobüs bileti", 9_000, me, "cash", "transport", At(4, 25, 8), me, bora),
        DemoSample(groupId, "Market", 51_000, bora, "card", "market", At(3, 5, 17), me, ayse, bora),
        DemoSample(groupId, "Elektrik faturası", 29_000, ayse, "transfer", "bills", At(3, 13, 12), me, ayse, bora),
        DemoSample(groupId, "Akşam yemeği", 32_000, me, "card", "food", At(3, 20, 20), me, ayse, bora),
        DemoSample(groupId, "Market", 36_000, me, "card", "market", At(2, 4, 18), me, ayse, bora),
        DemoSample(groupId, "Su faturası", 28_000, bora, "transfer", "bills", At(2, 11, 10), me, ayse, bora),
        DemoSample(groupId, "Konser", 45_000, ayse, "card", "fun", At(2, 17, 22), me, ayse),
        DemoSample(groupId, "Taksi", 14_000, bora, "cash", "transport", At(2, 24, 23), me, bora),
        DemoSample(groupId, "Market", 47_000, ayse, "card", "market", At(1, 2, 19), me, ayse, bora),
        DemoSample(groupId, "Doğalgaz faturası", 33_000, me, "transfer", "bills", At(1, 10, 9), me, ayse, bora),
        DemoSample(groupId, "Pide", 21_000, bora, "cash", "food", At(1, 16, 20), me, ayse, bora),
        DemoSample(groupId, "Taksi", 11_000, ayse, "card", "transport", At(1, 23, 1), ayse, bora));
}


app.MapGet("/me", async (ClaimsPrincipal u, AppDb db) =>
{
    var uid = UserId(u);
    var me = await db.Users.Where(x => x.Id == uid).Select(x => new { x.Id, x.Email, x.Name }).FirstOrDefaultAsync();
    return me is null ? Results.Unauthorized() : Results.Ok(me);
}).RequireAuthorization();

// Uygulamayı kullanan kişi 7 günde bir yeniden giriş yapmasın: istemci günde bir yeni token alır. Şifre değişirse eski
// token buraya da giremez (OnTokenValidated), çalınmış oturum kendini yenileyemez.
app.MapPost("/auth/renew", async (ClaimsPrincipal u, AppDb db, HttpContext http) =>
{
    if (await db.Sessions.FindAsync(SessionId(u)) is not { } session) return Results.Unauthorized();
    session.ExpiresAt = DateTime.UtcNow + session.Lifetime;
    await db.SaveChangesAsync();
    return SendToken(http, session);
}).RequireAuthorization();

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
    if ((r.Current ?? "").Length > 128 || hasher.VerifyHashedPassword(user, user.PasswordHash, r.Current ?? "") == PasswordVerificationResult.Failed)
        return Error("Mevcut şifre hatalı");
    if (PasswordProblem(r.New, user.Email) is { } problem) return Error(problem);
    user.PasswordHash = hasher.HashPassword(user, r.New!);
    user.TokensValidAfter = NowSeconds();
    await db.SaveChangesAsync();
    var sid = SessionId(u);
    var shared = await db.Sessions.Where(s => s.Id == sid).Select(s => s.Shared).FirstOrDefaultAsync();
    await db.Sessions.Where(s => s.UserId == uid).ExecuteDeleteAsync();
    return await SignIn(http, db, user, shared);
}).RequireAuthorization().RequireRateLimiting("auth");

// Kayıtta yanlış yazılan e-posta düzeltilebilsin; yoksa şifresini unutan kişi hesabına giremez. Şifre ister.
app.MapPost("/me/email", async (LoginReq r, ClaimsPrincipal u, AppDb db) =>
{
    var uid = UserId(u);
    if (await Demo.Users(db).AnyAsync(x => x.Id == uid)) return Error("Demo hesabının e-postası değiştirilemez", 403);
    var user = await db.Users.FirstAsync(x => x.Id == uid);
    if ((r.Password ?? "").Length > 128 || hasher.VerifyHashedPassword(user, user.PasswordHash, r.Password ?? "") == PasswordVerificationResult.Failed)
        return Error("Şifre hatalı");
    var email = r.Email?.Trim().ToLowerInvariant() ?? "";
    if (!ValidEmail(email)) return Error("Geçerli bir e-posta girin");
    if (await db.Users.AnyAsync(x => x.Email == email && x.Id != uid)) return Error("Bu e-posta zaten kayıtlı", 409);
    user.Email = email;
    await db.SaveChangesAsync();
    return Results.NoContent();
}).RequireAuthorization().RequireRateLimiting("auth");

// Hesabı sil (KVKK / mağaza kuralı). Kişisel bilgiler silinir, hesap bir daha açılamaz; grubun hesabı bozulmasın diye
// harcamalar kalır, kişi artık hiçbir hesaba bağlı değildir. removeName: gruplardaki adı da "Silinen üye" olur, geçmiş
// kayıtlarının içindekiler dahil (göndermeyen eski uygulamada ad kalır, ekranında öyle yazıyor). Başka üyesi kalmayan grup
// bütün kayıtları ve fişleriyle silinir: ona bir daha kimse erişemezdi. Tüm oturumlar kapanır.
app.MapPost("/me/delete", async (DeleteReq r, ClaimsPrincipal u, AppDb db, HttpContext http) =>
{
    var uid = UserId(u);
    var user = await db.Users.FirstAsync(x => x.Id == uid);
    if ((r.Password ?? "").Length > 128 || hasher.VerifyHashedPassword(user, user.PasswordHash, r.Password ?? "") == PasswordVerificationResult.Failed)
        return Error("Şifre hatalı");
    var memberships = await db.Members.Where(m => m.UserId == uid).ToListAsync();
    foreach (var m in memberships) Log(db, m.GroupId, uid, "member_left");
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
    (user.Email, user.Name, user.PasswordHash) = ($"silindi-{uid:N}@silindi.invalid", "Silinmiş kullanıcı", "");
    user.TokensValidAfter = DateTime.UtcNow.AddYears(100);
    await db.SaveChangesAsync();
    await db.Sessions.Where(s => s.UserId == uid).ExecuteDeleteAsync();
    await db.LoginTries.Where(t => t.UserId == uid).ExecuteDeleteAsync();
    var left = memberships.Select(m => m.GroupId).ToList();
    await DeleteGroups(db, db.Groups.Where(g => left.Contains(g.Id) && !g.Members.Any()));
    await tx.CommitAsync();
    http.Response.Cookies.Delete(AuthCookie, new CookieOptions { Path = "/api" });
    return Results.NoContent();
}).RequireAuthorization().RequireRateLimiting("auth");

// ---- Gruplar ----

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

// Hesapsız kişiyi kullanıcıya bağlar; aynı anda iki kişi aynı adı seçerse yalnız ilki alır. Hata yoksa null.
static async Task<IResult?> Claim(AppDb db, Guid groupId, Guid personId, Guid userId)
{
    var person = await db.People.AsNoTracking().FirstOrDefaultAsync(p => p.Id == personId && p.GroupId == groupId);
    if (person is null || await db.People.Where(p => p.Id == personId && p.UserId == null)
        .ExecuteUpdateAsync(s => s.SetProperty(p => p.UserId, (Guid?)userId)) == 0)
        return Error("Bu kişi artık seçilemiyor. Listeyi yenileyip yeniden dene.", 409);
    Log(db, groupId, userId, "person_claimed", person.Name);
    return null;
}

// old kişisinin bütün kayıtlarını target'a geçirir ve old'u siler. Fişler belleğe alınmasın diye harcamalar yüklenmez.
static async Task Merge(AppDb db, Guid groupId, Guid old, Guid target, Guid userId)
{
    // İkisi arasındaki ödeme, kişinin kendine ödemesi olurdu; birleşince etkisi sıfırdır.
    var self = await db.Expenses.Where(e => e.Kind == "settlement" && (e.PayerId == old && e.Participants.Any(p => p.PersonId == target)
        || e.PayerId == target && e.Participants.Any(p => p.PersonId == old))).Select(e => new { e.Id, e.Title, e.AmountCents }).ToListAsync();
    var selfIds = self.Select(x => x.Id).ToList();
    foreach (var x in self) Log(db, groupId, userId, "settlement_deleted", x.Title, x.AmountCents, id: x.Id);
    await db.Participants.Where(p => selfIds.Contains(p.ExpenseId)).ExecuteDeleteAsync();
    await db.Expenses.Where(e => selfIds.Contains(e.Id)).ExecuteDeleteAsync();

    // Açık kalmış düzenleme formları eski kişiyi geri yazmasın: sürüm artar.
    await db.Expenses.Where(e => e.PayerId == old || e.Participants.Any(p => p.PersonId == old)).ExecuteUpdateAsync(s => s.SetProperty(e => e.Version, e => e.Version + 1));
    await db.Expenses.Where(e => e.PayerId == old).ExecuteUpdateAsync(s => s.SetProperty(e => e.PayerId, target));

    // İkisi de aynı harcamadaysa paylar toplanır. Eşit bölüşümde önce herkesin bugünkü payı yazılır (istemcideki splitCents ile aynı).
    var both = await db.Expenses.Where(e => e.Participants.Any(p => p.PersonId == old) && e.Participants.Any(p => p.PersonId == target))
        .Select(e => new { e.Id, e.AmountCents }).ToListAsync();
    var bothIds = both.Select(x => x.Id).ToList();
    var parts = (await db.Participants.Where(p => bothIds.Contains(p.ExpenseId)).ToListAsync()).ToLookup(p => p.ExpenseId);
    foreach (var e in both)
    {
        var list = parts[e.Id].OrderBy(p => p.Pos).ToList();
        if (list.All(p => p.ShareCents is null))
            for (var i = 0; i < list.Count; i++) list[i].ShareCents = e.AmountCents / list.Count + (i < e.AmountCents % list.Count ? 1 : 0);
        var (from, to) = (list.First(p => p.PersonId == old), list.First(p => p.PersonId == target));
        to.ShareCents = (to.ShareCents ?? 0) + (from.ShareCents ?? 0);
        db.Participants.Remove(from);
    }
    await db.SaveChangesAsync();
    await db.Participants.Where(p => p.PersonId == old).ExecuteUpdateAsync(s => s.SetProperty(p => p.PersonId, target));
    await db.People.Where(p => p.Id == old).ExecuteDeleteAsync();
}

// Grubun yöneticisi: en eski üye (grubu kuran; ayrılırsa sıradaki). Üyeyi yalnız o çıkarabilir.
static Task<Guid?> Owner(AppDb db, Guid groupId) => db.Activities
    .Where(a => a.GroupId == groupId && (a.Kind == "group_created" || a.Kind == "member_joined") && db.Members.Any(m => m.GroupId == groupId && m.UserId == a.UserId))
    .OrderBy(a => a.At).Select(a => (Guid?)a.UserId).FirstOrDefaultAsync();

// Bu yolun altındaki her uç nokta: kullanıcı grubun üyesi değilse 403.
const string changedMeanwhile = "Bu kayıt sen düzenlerken değişti. Geri dönüp güncel hâlini açın, sonra yeniden deneyin.";
var grp = app.MapGroup("/groups/{groupId:guid}").RequireAuthorization().AddEndpointFilter(async (ctx, next) =>
{
    var http = ctx.HttpContext;
    var groupId = Guid.Parse((string)http.Request.RouteValues["groupId"]!);
    var uid = UserId(http.User);
    var db = http.RequestServices.GetRequiredService<AppDb>();
    if (!await db.Members.AnyAsync(m => m.GroupId == groupId && m.UserId == uid)) return Results.Forbid();
    try { return await next(ctx); }
    catch (DbUpdateConcurrencyException) { return Error(changedMeanwhile, 409); } // iki kişi aynı anda kaydetti
});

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
        .Select(p => new { p.Id, p.Name, p.UserId, Active = p.UserId == null ? !p.Left : db.Members.Any(m => m.GroupId == groupId && m.UserId == p.UserId) }).ToListAsync();
    if (byMonth == true) return Results.Ok(new { group!.Id, group.Name, ownerId, tag, people, months = await Months(groupId, db) });
    return Results.Ok(new { group!.Id, group.Name, ownerId, tag, people, expenses = await ExpenseList(db.Expenses.Where(e => e.GroupId == groupId), db) });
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

// Dışa aktar: Excel'de açılan CSV (Türkçe Excel için ';' ayraç, UTF-8 BOM, ondalık virgül).
// Formül enjeksiyonu: = + - @ ile başlayan metin hücresinin başına ' konur (CSV injection).
grp.MapGet("/export.csv", async (Guid groupId, string? tz, AppDb db) =>
{
    var people = await db.People.Where(p => p.GroupId == groupId).ToDictionaryAsync(p => p.Id, p => p.Name);
    var rows = await db.Expenses.Where(e => e.GroupId == groupId).OrderBy(e => e.Date)
        .Select(e => new { e.Date, e.Title, e.AmountCents, e.PayerId, e.Kind, e.Method, e.Category, Parts = e.Participants.OrderBy(p => p.Pos).Select(p => new { p.PersonId, p.ShareCents }).ToList() })
        .ToListAsync();
    // Saat istemcinin diliminde (ör. Europe/Istanbul); tanınmazsa UTC.
    var zone = tz is not null && TimeZoneInfo.TryFindSystemTimeZoneById(tz, out var z) ? z : TimeZoneInfo.Utc;
    static string Cell(string v)
    {
        if (v.Length > 0 && "=+-@\t\r".Contains(v[0])) v = "'" + v;
        return v.Contains(';') || v.Contains('"') || v.Contains('\n') ? $"\"{v.Replace("\"", "\"\"")}\"" : v;
    }
    var tr = System.Globalization.CultureInfo.GetCultureInfo("tr-TR");
    var sb = new StringBuilder($"Tarih ({(zone == TimeZoneInfo.Utc ? "UTC" : zone.Id)});Tür;Açıklama;Tutar (TL);Ödeyen;Yöntem;Kategori;Kimler arasında\r\n");
    foreach (var e in rows)
        sb.AppendJoin(';', [
            TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(e.Date, DateTimeKind.Utc), zone).ToString("yyyy-MM-dd HH:mm", tr),
            e.Kind == "settlement" ? "Ödeme" : "Harcama",
            Cell(e.Title),
            (e.AmountCents / 100m).ToString("0.00", tr),
            Cell(people.GetValueOrDefault(e.PayerId, "?")),
            label.GetValueOrDefault(e.Method, e.Method), label.GetValueOrDefault(e.Category, e.Category),
            // Tutarla bölmede kişinin payı parantez içinde.
            Cell(string.Join(", ", e.Parts.Select(p => people.GetValueOrDefault(p.PersonId, "?") + (p.ShareCents is { } c ? $" ({(c / 100m).ToString("0.00", tr)})" : "")))),
        ]).Append("\r\n");
    return Results.File(Encoding.UTF8.GetPreamble().Concat(Encoding.UTF8.GetBytes(sb.ToString())).ToArray(), "text/csv; charset=utf-8", "ortak-hesap.csv");
});

// ---- Kişiler ----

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

// ---- Harcamalar ----

// Geçmişte görünecek ayrıntı: sonradan silinse ya da değişse de kimin ödediği ve kimin ne kadar payı olduğu okunur.
// Sondaki Paylar/Alan, düzenlemede neyin değiştiğini bulmak için karşılaştırılır.
List<(string Name, string Value)> Describe(Expense e, AppDb db, Dictionary<Guid, string> names)
{
    var tr = System.Globalization.CultureInfo.GetCultureInfo("tr-TR");
    string Tl(long cents) => (cents / 100m).ToString("#,##0.00", tr) + "\u00a0₺";
    var parts = e.Participants.Where(p => db.Entry(p).State != EntityState.Deleted).OrderBy(p => p.Pos).ToList();
    var who = string.Join(", ", parts.Select(p => names.GetValueOrDefault(p.PersonId, "?") + (p.ShareCents is { } c ? $" {Tl(c)}" : "")));
    var zone = TimeZoneInfo.TryFindSystemTimeZoneById("Europe/Istanbul", out var z) ? z : TimeZoneInfo.Utc;
    return
    [
        ("Ad", e.Title), ("Tutar", Tl(e.AmountCents)), ("Ödeyen", names.GetValueOrDefault(e.PayerId, "?")),
        e.Kind == "settlement" ? ("Alan", who) : ("Paylar", who + (parts.Any(p => p.ShareCents != null) ? "" : " (eşit)")),
        ("Yöntem", label[e.Method]), ("Kategori", label[e.Category]),
        ("Tarih", TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(e.Date, DateTimeKind.Utc), zone).ToString("d MMMM yyyy", tr)),
    ];
}
async Task<string> Detail(Expense e, AppDb db) =>
    Lines(Describe(e, db, await Names(db, e.GroupId)).Where(x => x.Name is "Ödeyen" or "Alan" or "Paylar" or "Tarih").Select(x => $"{x.Name}: {x.Value}"));
static Task<Dictionary<Guid, string>> Names(AppDb db, Guid groupId) => db.People.Where(p => p.GroupId == groupId).ToDictionaryAsync(p => p.Id, p => p.Name);
static string Lines(IEnumerable<string> lines) => string.Join('\n', lines) is { Length: > 2000 } s ? s[..2000] + "…" : string.Join('\n', lines);

// Ekleme ve düzenleme aynı kurallardan geçer; hata yoksa null.
async Task<IResult?> Invalid(Guid groupId, ExpenseReq r, AppDb db)
{
    var ids = r.ParticipantIds ?? [];
    if ((r.Title?.Trim() ?? "").Length is 0 or > 100) return Error("Açıklama girin");
    if (r.AmountCents is <= 0 or > MaxAmountCents) return Error("Tutar 0'dan büyük olmalı");
    if (!kinds.Contains(r.Kind) || !methods.Contains(r.Method) || !categories.Contains(r.Category)) return Error("Geçersiz tür, yöntem veya kategori");
    if (ids.Length == 0 || ids.Distinct().Count() != ids.Length) return Error("Katılımcılar boş veya tekrarlı");
    if (r.Kind == "settlement" && (ids.Length != 1 || ids[0] == r.PayerId)) return Error("Ödeme tek bir başka kişiye yapılır");
    var groupPeople = await db.People.Where(p => p.GroupId == groupId).Select(p => p.Id).ToListAsync();
    if (!groupPeople.Contains(r.PayerId) || ids.Any(id => !groupPeople.Contains(id))) return Error("Ödeyen ve katılımcılar bu grubun kişileri olmalı");
    if (r.Shares is { } sh && (r.Kind != "expense" || sh.Length != ids.Length || sh.Any(x => x < 0) || sh.Sum() != r.AmountCents))
        return Error("Kişi başı tutarların toplamı harcama tutarına eşit olmalı");
    return null;
}

// Ödeyen ve alan aynı anda "Ödendi"ye basarsa ödeme iki kez kaydedilip bakiye ters dönmesin: kontrol ve kayıt sırayla yapılır.
var sameSettlement = TimeSpan.FromMinutes(10);

grp.MapPost("/expenses", async (Guid groupId, ExpenseReq r, ClaimsPrincipal u, AppDb db) =>
{
    if (await Invalid(groupId, r, db) is { } bad) return bad;
    if (r.Kind != "settlement") return await AddExpense(groupId, r, u, db);
    await using var tx = await OneAtATime(db, $"odeme-{groupId}");
    var result = await AddExpense(groupId, r, u, db);
    await tx.CommitAsync();
    return result;
});

static bool ValidDate(DateTime utc) => utc <= DateTime.UtcNow.AddMinutes(5) && utc >= DateTime.UtcNow.AddDays(-366);

async Task<IResult> AddExpense(Guid groupId, ExpenseReq r, ClaimsPrincipal u, AppDb db)
{
    // Kimliği istemci üretebilir (internetsiz eklenen harcama). Aynı kimlik tekrar gelirse (bağlantı koptu,
    // istemci yeniden denedi) ikinci kayıt açılmaz: idempotent.
    if (r.Id is { } cid && await db.Expenses.Where(x => x.Id == cid).Select(x => (Guid?)x.GroupId).FirstOrDefaultAsync() is { } owner)
        return owner == groupId ? Results.Ok(new { Id = cid }) : Error("Bu kimlik kullanılıyor", 409);
    // Silinen kaydın kimliği geçmişte durur (Delete): cevabı kaybolan ekleme yeniden gelirse, arada silinen harcama geri gelmesin.
    if (r.Id is { } old && await db.Activities.Where(a => a.Id == old).Select(a => (Guid?)a.GroupId).FirstOrDefaultAsync() is { } where)
        return where == groupId ? Results.Ok(new { Id = old }) : Error("Bu kimlik kullanılıyor", 409);
    var title = r.Title!.Trim();
    var ids = r.ParticipantIds!;
    var e = new Expense
    {
        Id = r.Id ?? Guid.NewGuid(),
        // İnternetsiz eklenen harcama kendi saatini taşır; gelecek ya da bir yıldan eski tarih yerine şimdi yazılır.
        Date = r.Date is { } d && d.ToUniversalTime() is var du && ValidDate(du) ? du : DateTime.UtcNow,
        GroupId = groupId, Title = title, AmountCents = r.AmountCents, PayerId = r.PayerId,
        Kind = r.Kind!, Method = r.Method!, Category = r.Category!, // yukarıda listelerle doğrulandı
        Participants = ids.Select((id, pos) => new ExpenseParticipant { PersonId = id, Pos = pos, ShareCents = r.Shares?[pos] }).ToList(),
    };
    if (e.Kind == "settlement")
    {
        var (from, to, receiver) = (e.Date - sameSettlement, e.Date + sameSettlement, ids[0]);
        if (await db.Expenses.AnyAsync(x => x.GroupId == groupId && x.Kind == "settlement" && x.PayerId == e.PayerId && x.AmountCents == e.AmountCents
            && x.Date > from && x.Date < to && x.Participants.Any(p => p.PersonId == receiver)))
            return Error("Bu ödeme az önce zaten kaydedildi. Aynı tutarda ikinci bir ödemeyse 10 dakika sonra ekleyin.", 409);
    }
    db.Expenses.Add(e);
    Log(db, groupId, UserId(u), e.Kind == "settlement" ? "settlement_added" : "expense_added", e.Title, e.AmountCents, await Detail(e, db));
    await db.SaveChangesAsync();
    return Results.Ok(new { e.Id });
}

// Düzenleme: fiş ve itiraz korunur, tarih yalnız gönderilirse değişir; tür değişmez (harcama ödemeye dönüşmez). Eski hâl geçmişte kalır.
grp.MapPut("/expenses/{id:guid}", async (Guid groupId, Guid id, ExpenseReq r, ClaimsPrincipal u, AppDb db) =>
{
    var e = await db.Expenses.Include(x => x.Participants).FirstOrDefaultAsync(x => x.Id == id && x.GroupId == groupId);
    if (e is null) return Results.NotFound();
    if (r.Kind != e.Kind) return Error("Kaydın türü değiştirilemez");
    if (await Invalid(groupId, r, db) is { } bad) return bad;
    var names = await Names(db, groupId);
    var (before, oldTitle, oldAmount) = (Describe(e, db, names), e.Title, e.AmountCents);
    if (r.Date is { } date)
    {
        if (!ValidDate(date.ToUniversalTime())) return Error("Tarih bugün ya da son bir yıl içinde olmalı");
        e.Date = date.ToUniversalTime();
    }
    (e.Title, e.AmountCents, e.PayerId, e.Method, e.Category) = (r.Title!.Trim(), r.AmountCents, r.PayerId, r.Method!, r.Category!);
    // Aynı (harcama, kişi) anahtarını silip yeniden eklemek EF'te çakışır; kalanı güncelle, gideni sil, geleni ekle.
    var ids = r.ParticipantIds!;
    db.Participants.RemoveRange(e.Participants.Where(p => !ids.Contains(p.PersonId)));
    for (var pos = 0; pos < ids.Length; pos++)
    {
        var p = e.Participants.FirstOrDefault(x => x.PersonId == ids[pos]);
        if (p is null) e.Participants.Add(new ExpenseParticipant { PersonId = ids[pos], Pos = pos, ShareCents = r.Shares?[pos] });
        else (p.Pos, p.ShareCents) = (pos, r.Shares?[pos]);
    }
    var changes = before.Zip(Describe(e, db, names)).Where(x => x.First.Value != x.Second.Value).Select(x => $"{x.First.Name}: {x.First.Value} → {x.Second.Value}").ToList();
    // Form eski hâlden doldurulmuş. Fark yoksa bu, cevabı kaybolan düzenlemenin yeniden gönderimidir: zaten uygulanmış.
    // Sürüm göndermeyen eski uygulama (APK) eskisi gibi kaydeder.
    if (r.Version is { } v && v != e.Version) return changes.Count == 0 ? Results.NoContent() : Error(changedMeanwhile, 409);
    e.Version++;
    // Eski ad ve tutar; ayrıntıda yalnız değişen alanlar.
    Log(db, groupId, UserId(u), "expense_edited", oldTitle, oldAmount, Lines(changes));
    await db.SaveChangesAsync();
    return Results.NoContent();
});

grp.MapDelete("/expenses/{id:guid}", async (Guid groupId, Guid id, ClaimsPrincipal u, AppDb db) =>
{
    var e = await db.Expenses.Include(x => x.Participants).FirstOrDefaultAsync(x => x.Id == id && x.GroupId == groupId);
    if (e is null) return Results.NotFound();
    var detail = await Detail(e, db); // silinmeden önce
    db.Expenses.Remove(e);
    Log(db, groupId, UserId(u), e.Kind == "settlement" ? "settlement_deleted" : "expense_deleted", e.Title, e.AmountCents, detail, e.Id);
    try { await db.SaveChangesAsync(); }
    catch (DbUpdateException) when (!db.Expenses.Any(x => x.Id == id)) { } // aynı anda başkası da sildi: iş olmuş
    return Results.NoContent();
});

// ---- İtiraz ----

grp.MapPost("/expenses/{id:guid}/dispute", async (Guid groupId, Guid id, NoteReq r, ClaimsPrincipal u, AppDb db) =>
{
    var note = r.Note?.Trim() ?? "";
    if (note.Length is 0 or > 200) return Error("İtiraz nedenini yazın (en fazla 200 karakter)");
    var e = await db.Expenses.FirstOrDefaultAsync(x => x.Id == id && x.GroupId == groupId);
    if (e is null) return Results.NotFound();
    if (e.DisputedBy is not null) return Error("Bu kayda zaten itiraz edilmiş", 409);
    (e.DisputedBy, e.DisputeNote, e.DisputedAt) = (UserId(u), note, DateTime.UtcNow);
    Log(db, groupId, UserId(u), "expense_disputed", e.Title, e.AmountCents);
    await db.SaveChangesAsync();
    return Results.NoContent();
});

// Her üye kaldırabilir (ör. ödeyen düzeltip sildi/yeniden ekledi ya da anlaşıldı); kim kaldırdığı geçmişte görünür.
grp.MapDelete("/expenses/{id:guid}/dispute", async (Guid groupId, Guid id, ClaimsPrincipal u, AppDb db) =>
{
    var e = await db.Expenses.FirstOrDefaultAsync(x => x.Id == id && x.GroupId == groupId);
    if (e?.DisputedBy is null) return Results.NotFound();
    (e.DisputedBy, e.DisputeNote, e.DisputedAt) = (null, null, null);
    Log(db, groupId, UserId(u), "dispute_resolved", e.Title, e.AmountCents);
    await db.SaveChangesAsync();
    return Results.NoContent();
});

// ---- Değişiklik geçmişi ----

// Sayfalı: en yeni 100 kayıt; ?before=<son kaydın zamanı>&beforeId=<kimliği> ile daha eskiler. Kimlik, aynı anda yazılmış
// kayıtlar sayfa sınırına düşünce atlanmasın ya da iki kez gelmesin diye (göndermeyen eski uygulamada yalnız zamana bakılır).
grp.MapGet("/activity", async (Guid groupId, DateTime? before, Guid? beforeId, AppDb db) =>
    await (from a in db.Activities
           where a.GroupId == groupId && (before == null || a.At < before.Value.ToUniversalTime()
               || beforeId != null && a.At == before.Value.ToUniversalTime() && a.Id.CompareTo(beforeId.Value) < 0)
           orderby a.At descending, a.Id descending
           join usr in db.Users on a.UserId equals usr.Id
           select new { a.Id, a.Kind, At = DateTime.SpecifyKind(a.At, DateTimeKind.Utc), a.UserId, Actor = db.People.Where(p => p.GroupId == groupId && p.UserId == a.UserId).Select(p => p.Name).FirstOrDefault() ?? usr.Name, a.Title, a.AmountCents, a.Detail })
        .Take(ActivityPage).ToListAsync());

// ---- Fiş ----

// Fişler veritabanında durur, ücretsiz planda toplam yer 512 MB: fişler dolunca harcama kaydı durmasın diye yer ayrılır.
var receiptTotal = app.Configuration.GetValue("Receipts:TotalBytes", 250L * 1024 * 1024);
var receiptPerGroup = app.Configuration.GetValue("Receipts:GroupBytes", 50L * 1024 * 1024);
var receiptPerDemo = app.Configuration.GetValue("Receipts:DemoBytes", 5L * 1024 * 1024);

grp.MapPut("/expenses/{id:guid}/receipt", async (Guid groupId, Guid id, HttpRequest req, ClaimsPrincipal u, AppDb db) =>
{
    var e = await db.Expenses.FirstOrDefaultAsync(x => x.Id == id && x.GroupId == groupId);
    if (e is null) return Results.NotFound();
    var type = req.ContentType?.Split(';')[0].Trim().ToLowerInvariant();
    if (type is null || !imageTypes.Contains(type)) return Error("Fiş JPEG, PNG, WEBP veya HEIC olmalı");
    if (req.ContentLength > MaxReceiptBytes) return Error("Fiş en fazla 5 MB olabilir", 413);
    using var ms = new MemoryStream();
    await req.Body.CopyToAsync(ms);
    if (ms.Length is 0 or > MaxReceiptBytes) return Error("Fiş boş veya 5 MB'tan büyük", 413);
    var bytes = ms.ToArray();
    // Tür içerikten belirlenir: telefon PNG'yi de image/jpeg diye gönderebiliyor, bildirilen türe güvenilmez.
    type = imageTypes.FirstOrDefault(t => MatchesType(bytes, t));
    if (type is null) return Error("Dosya geçerli bir resim değil");
    await using (var tx = await OneAtATime(db, "fis")) // aynı anda gelen yüklemeler sınırı birlikte aşmasın
    {
        var others = db.Expenses.Where(x => x.Receipt != null && x.Id != id); // değiştirilen fişin eskisi sayılmaz
        var demo = await Demo.Users(db).AnyAsync(x => db.Members.Any(m => m.GroupId == groupId && m.UserId == x.Id));
        if (await others.Where(x => x.GroupId == groupId).SumAsync(x => (long)x.Receipt!.Length) + bytes.Length > (demo ? receiptPerDemo : receiptPerGroup))
            return Error(demo ? "Demo grubunun fiş alanı doldu." : "Grubun fiş alanı doldu. Yeni fiş için eski bir kaydı silin.", 413);
        if (await others.SumAsync(x => (long)x.Receipt!.Length) + bytes.Length > receiptTotal)
            return Error("Fiş alanı şu an dolu. Harcamalar kaydedilmeye devam eder.", 413);
        // Kanıt sessizce değişmesin: eski fişin yerine yenisi konunca geçmişe yazılır (ilk ekleme listede zaten görünür).
        if (e.Receipt is not null) Log(db, groupId, UserId(u), "receipt_changed", e.Title);
        e.Receipt = bytes;
        e.ReceiptType = type;
        await db.SaveChangesAsync();
        await tx.CommitAsync();
    }
    return Results.NoContent();
});

grp.MapGet("/expenses/{id:guid}/receipt", async (Guid groupId, Guid id, HttpResponse res, AppDb db) =>
{
    var e = await db.Expenses.FirstOrDefaultAsync(x => x.Id == id && x.GroupId == groupId);
    if (e?.Receipt is null) return Results.NotFound();
    res.Headers.XContentTypeOptions = "nosniff";
    return Results.File(e.Receipt, e.ReceiptType);
});

app.Run();

static void Log(AppDb db, Guid groupId, Guid userId, string kind, string? title = null, long? cents = null, string? detail = null, Guid? id = null) =>
    db.Activities.Add(new Activity { Id = id ?? Guid.NewGuid(), GroupId = groupId, UserId = userId, Kind = kind, Title = title, AmountCents = cents, Detail = detail });

// Content-Type istemcinin beyanı; dosyanın ilk baytları gerçekten o resim türü mü?
static bool MatchesType(byte[] b, string type) => type switch
{
    "image/jpeg" => b is [0xFF, 0xD8, 0xFF, ..],
    "image/png" => b is [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, ..],
    "image/webp" => b.Length >= 12 && b.AsSpan(0, 4).SequenceEqual("RIFF"u8) && b.AsSpan(8, 4).SequenceEqual("WEBP"u8),
    "image/heic" => b.Length >= 12 && b.AsSpan(4, 4).SequenceEqual("ftyp"u8),
    _ => false,
};

record RegisterReq(string? Email, string? Password, string? Name, bool Shared = false);
record LoginReq(string? Email, string? Password, bool Shared = false);
record LeftReq(bool Left);
record PasswordReq(string? Current, string? New);
record DeleteReq(string? Password, bool RemoveName = false);
record NameReq(string? Name);
record CodeReq(string? Code, Guid? PersonId = null);
record EmailReq(string? Email);
record ResetReq(string? Token, string? Password);
record NoteReq(string? Note);
record ExpenseReq(string? Title, long AmountCents, Guid PayerId, Guid[]? ParticipantIds, string? Kind, string? Method, string? Category, Guid? Id = null, DateTime? Date = null, long[]? Shares = null, int? Version = null);

public partial class Program;
