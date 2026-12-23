using System.Security.Claims;
using System.Threading.RateLimiting;
using Microsoft.EntityFrameworkCore;

namespace OrtakHesap.Api;

// İstek sınırları.
public static class Limits
{
    public static void AddLimits(this WebApplicationBuilder builder)
    {
        // Deneme yanılmaya karşı: giriş/kayıt IP başına, davet koduyla katılma kullanıcı başına dakikada sınırlı.
        // Ters proxy arkasında gerçek IP'yi X-Forwarded-For'dan okumak için Dockerfile ASPNETCORE_FORWARDEDHEADERS_ENABLED=true verir.
        var authPerMinute = builder.Configuration.GetValue("RateLimit:AuthPerMinute", 10);
        var joinPerMinute = builder.Configuration.GetValue("RateLimit:JoinPerMinute", 10);
        // Her yazma isteği kullanıcı başına sınırlı: tek hesap ücretsiz (küçük) veritabanını dolduramasın.
        var writesPerMinute = builder.Configuration.GetValue("RateLimit:WritesPerMinute", 60);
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
            o.AddPolicy("report", http => RateLimitPartition.GetFixedWindowLimiter(ClientIp.Key(http.Connection.RemoteIpAddress),
                _ => new FixedWindowRateLimiterOptions { PermitLimit = 5, Window = TimeSpan.FromMinutes(1) }));
            o.AddPolicy("join", http => RateLimitPartition.GetFixedWindowLimiter(http.User.FindFirstValue("sub") ?? "?",
                _ => new FixedWindowRateLimiterOptions { PermitLimit = joinPerMinute, Window = TimeSpan.FromMinutes(1) }));
        });
        // Fiş 5 MB; geri kalan her istek küçük JSON. Daha büyük gövde baştan reddedilir.
        builder.WebHost.ConfigureKestrel(k => k.Limits.MaxRequestBodySize = 6 * 1024 * 1024);
    }

    // Günlük sınır bellekte değil veritabanında sayılır: ücretsiz sunucu uyuyup uyanınca sıfırlanmasın.
    // İsteğin kendisi sayılır, sonucu değil: reddedilen istek ve geçmişe yazılmayan işlem (ör. ilk fiş) de sunucuyu yorar.
    public static void UseDailyWriteLimit(this WebApplication app)
    {
        var writesPerDay = app.Configuration.GetValue("RateLimit:WritesPerDay", 1000);
        app.Use(async (ctx, next) =>
        {
            if (!HttpMethods.IsGet(ctx.Request.Method) && ctx.Request.Path.StartsWithSegments("/groups") && ctx.User.FindFirstValue("sub") is { } sub
                && await CountWrite(ctx.RequestServices.GetRequiredService<AppDb>(), Guid.Parse(sub)) > writesPerDay)
            {
                await Error("Günlük işlem sınırına ulaştınız. Yarın tekrar deneyin.", 429).ExecuteAsync(ctx);
                return;
            }
            await next();
        });
    }

    // Tek komutta artırıp okur: aynı anda gelen istekler birbirinin sayısını ezmez.
    static async Task<int> CountWrite(AppDb db, Guid uid)
    {
        var day = DateOnly.FromDateTime(DateTime.UtcNow);
        return (await db.Database.SqlQuery<int>($"""
            INSERT INTO "DailyWrites" ("UserId", "Day", "Count") VALUES ({uid}, {day}, 1)
            ON CONFLICT ("UserId", "Day") DO UPDATE SET "Count" = "DailyWrites"."Count" + 1 RETURNING "Count"
            """).ToListAsync())[0];
    }

    public static Task DeleteOldCounts(AppDb db)
    {
        var day = DateOnly.FromDateTime(DateTime.UtcNow);
        return db.DailyWrites.Where(x => x.Day < day).ExecuteDeleteAsync();
    }
}
