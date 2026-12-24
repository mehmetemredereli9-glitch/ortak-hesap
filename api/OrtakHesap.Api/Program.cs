using System.Net;
using Microsoft.EntityFrameworkCore;
using OrtakHesap.Api;

var builder = WebApplication.CreateBuilder(args);
var tokens = new Tokens(builder.Configuration, builder.Environment); // anahtar yoksa burada durur

// Yayında ConnectionStrings__Postgres verilir (PostgreSQL); verilmezse geliştirmedeki gibi SQLite dosyası.
var pg = builder.Configuration.GetConnectionString("Postgres");
// Yayında konteyner dosyaları silinir; SQLite'a sessizce düşüp veriyi kaybetme.
if (string.IsNullOrEmpty(pg) && builder.Environment.IsProduction())
    throw new InvalidOperationException("Yayında ConnectionStrings__Postgres ortam değişkeni gerekli (docs/yayin.md).");
if (!string.IsNullOrEmpty(pg))
    builder.Services.AddDbContext<AppDb, PgDb>((sp, o) => o.UseNpgsql(Db.NpgsqlConnectionString(pg)).AddInterceptors(sp.GetRequiredService<QueryTimer>()));
else
    builder.Services.AddDbContext<AppDb>((sp, o) => o.UseSqlite(builder.Configuration.GetConnectionString("Db") ?? "Data Source=ortakhesap.db").AddInterceptors(sp.GetRequiredService<QueryTimer>()));
Tokens.AddTo(builder.Services, tokens);
builder.Services.ConfigureHttpJsonOptions(o => o.SerializerOptions.Converters.Add(new RequestText()));
builder.Services.AddSingleton<Mailer>();
builder.Services.AddSingleton<EmailVerification>();
builder.Services.AddSingleton<Push>();
builder.Services.AddSingleton<Live>();
builder.Services.AddSignalR(o => o.MaximumReceiveMessageSize = 1024); // istemci yalnız el sıkışma ve canlılık iletisi gönderir
builder.Services.AddHostedService<KeepAwake>();

// Yayında site ile API aynı adrestedir, başka siteye izin gerekmez; gereken adres Cors:Origins ile verilir. Geliştirmede her kaynak açık.
var origins = builder.Configuration.GetSection("Cors:Origins").Get<string[]>() ?? [];
builder.Services.AddCors(o => o.AddDefaultPolicy(p =>
    (origins.Length > 0 || !builder.Environment.IsDevelopment() ? p.WithOrigins(origins) : p.AllowAnyOrigin()).AllowAnyHeader().AllowAnyMethod()));
builder.AddLimits();
builder.AddObservability();

var app = builder.Build();

// Şema EF migrations ile kurulur ve güncellenir: SQLite için Migrations/, PostgreSQL için Migrations/Postgres.
using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<AppDb>();
    db.Database.Migrate();
    await Limits.DeleteOldCounts(db);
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
app.UseObservability();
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
app.UseWebApp();
app.UseRouting(); // UsePathBase'den sonra: yollar /api öneki olmadan eşleşsin
app.UseCors();
app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();
app.UseDailyWriteLimit();

app.MapHealth();
app.MapAuth();
app.MapDemo();
app.MapAccount();
app.MapPush();
app.MapClientErrors();
app.MapHub<LiveHub>("/live", o => o.CloseOnAuthenticationExpiration = true);

// Bu yolun altındaki her uç nokta: kullanıcı grubun üyesi değilse 403.
var grp = app.MapGroup("/groups/{groupId:guid}").RequireAuthorization().AddEndpointFilter(async (ctx, next) =>
{
    var http = ctx.HttpContext;
    var groupId = Guid.Parse((string)http.Request.RouteValues["groupId"]!);
    var uid = UserId(http.User);
    var db = http.RequestServices.GetRequiredService<AppDb>();
    if (!await db.Members.AnyAsync(m => m.GroupId == groupId && m.UserId == uid)) return Results.Forbid();
    try
    {
        var result = Http(await next(ctx));
        // Başarılı her değişiklik gruptaki açık uygulamalara haber verilir.
        if (!HttpMethods.IsGet(http.Request.Method) && result is IStatusCodeHttpResult { StatusCode: null or < 400 }) http.RequestServices.GetRequiredService<Live>().Changed(groupId);
        return result;
    }
    catch (DbUpdateConcurrencyException) { return Error(changedMeanwhile, 409); } // iki kişi aynı anda kaydetti
    catch (DbUpdateException e) when (Db.IsConstraint(e)) { return Error("Bu sırada grupta bir şey değişti. Yenileyip yeniden deneyin.", 409); }
});
app.MapGroups(grp);
grp.MapPeople();
grp.MapActivity();
grp.MapExpenses();
grp.MapReceipts(app.Configuration);
grp.MapExport();

app.Run();

public partial class Program;
