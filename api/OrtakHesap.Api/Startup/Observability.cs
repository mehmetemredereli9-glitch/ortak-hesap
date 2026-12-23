using System.Diagnostics;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.EntityFrameworkCore;

namespace OrtakHesap.Api;

// Hata yakalama, istek ölçümü ve uygulamadan gelen hata bildirimi. Günlükler yayında JSON'dur, Render toplar.
// Sayaçlar bellekte: yeniden başlayınca sıfırlanır (docs/adr/0004).
public class Metrics
{
    static readonly TimeSpan Window = TimeSpan.FromHours(3); // nabiz.yml 3 saatte bir bakar
    readonly Lock gate = new();
    readonly DateTime started = DateTime.UtcNow;
    readonly double[] last = new double[1000];
    readonly Queue<DateTime> server = new(), client = new();
    long requests;

    public void Request(double ms, bool failed) { lock (gate) { last[requests++ % last.Length] = ms; if (failed) Add(server); } }
    public void ClientError() { lock (gate) Add(client); }
    static void Add(Queue<DateTime> q) { q.Enqueue(DateTime.UtcNow); if (q.Count > 1000) q.Dequeue(); }

    public object Snapshot()
    {
        lock (gate)
        {
            var since = DateTime.UtcNow - Window;
            var times = last.Take((int)Math.Min(requests, last.Length)).Order().ToArray();
            double P(double p) => times.Length == 0 ? 0 : Math.Round(times[(int)((times.Length - 1) * p)], 1);
            return new { uptimeMinutes = (int)(DateTime.UtcNow - started).TotalMinutes, requests, p50Ms = P(.5), p95Ms = P(.95),
                recentServerErrors = server.Count(t => t > since), recentClientErrors = client.Count(t => t > since) };
        }
    }
}

public static class Observability
{
    public static void AddObservability(this WebApplicationBuilder builder)
    {
        builder.Services.AddSingleton<Metrics>();
        if (builder.Environment.IsProduction()) builder.Logging.ClearProviders().AddJsonConsole(o => { o.UseUtcTimestamp = true; o.TimestampFormat = "O"; });
    }

    public static void UseObservability(this WebApplication app)
    {
        var metrics = app.Services.GetRequiredService<Metrics>();
        app.Use(async (ctx, next) =>
        {
            var clock = Stopwatch.StartNew();
            await next();
            // Hata yakalayıcı endpoint'i siler; oradan okunmazsa beklenmeyen hatalar hiç sayılmaz.
            if ((ctx.GetEndpoint() ?? ctx.Features.Get<IExceptionHandlerFeature>()?.Endpoint) is not RouteEndpoint e) return; // sayfa dosyaları sayılmaz
            var (ms, status) = (clock.Elapsed.TotalMilliseconds, ctx.Response.StatusCode);
            metrics.Request(ms, status == 500);
            // Adresin kalıbı yazılır, kendisi değil: davet kodu ya da kimlik günlüğe girmesin.
            if (ms > 1000) app.Logger.LogWarning("Yavaş istek: {Method} {Route} {Status} {Ms} ms", ctx.Request.Method, e.RoutePattern.RawText, status, (int)ms);
        });
        // Beklenmeyen hata tek yerde yakalanır: ayrıntı günlüğe, kullanıcıya yalnız bulmaya yarayan kod.
        app.UseExceptionHandler(new ExceptionHandlerOptions
        {
            ExceptionHandler = async ctx =>
            {
                var error = ctx.Features.Get<IExceptionHandlerFeature>()!.Error;
                if (error is BadHttpRequestException bad) { await Error("İstek okunamadı", bad.StatusCode).ExecuteAsync(ctx); return; }
                var code = Guid.NewGuid().ToString("N")[..8];
                app.Logger.LogError("Hata kodu {Code}", code); // hatanın kendisini hemen önce ara katman yazar
                var route = (ctx.Features.Get<IExceptionHandlerFeature>()!.Endpoint as RouteEndpoint)?.RoutePattern.RawText;
                await Save(app, new() { Source = "server", Code = code, Message = Cut(Scrub($"{ctx.Request.Method} {route}: {error.Message}"), 300), Detail = Cut(Scrub(error.ToString()), 4000) });
                await Error($"Beklenmeyen bir hata oldu. Sürerse bize bu kodu yaz: {code}", 500).ExecuteAsync(ctx);
            },
        });
    }

    // Uygulamada oluşan hata. Kişisel bilgi istenmez: istemci yalnız mesajı, yığını ve sayfa yolunu (sorgusuz) gönderir.
    public static void MapClientErrors(this WebApplication app) =>
        app.MapPost("/client-errors", async (ClientErrorReq r, Metrics metrics) =>
        {
            metrics.ClientError();
            var (message, page, stack) = (Cut(Scrub(r.Message), 300), Cut(Scrub(r.Page?.Split('?')[0]), 100), Cut(Scrub(r.Stack), 2000));
            app.Logger.LogError("Uygulama hatası: {Message} {Page} {Stack}", message, page, stack);
            await Save(app, new() { Source = "client", Message = message, Detail = $"{page}\n{stack}" });
            return Results.NoContent();
        }).RequireRateLimiting("report");

    // Hata metnine karışan e-posta, oturum anahtarı, adres sorgusu ve parola kayda girmez.
    public static string Scrub(string? s) => s is null ? "" : Regex.Replace(Regex.Replace(Regex.Replace(Regex.Replace(s,
        @"[\w.+-]+@[\w-]+(\.[\w-]+)+", "[e-posta]"),
        @"eyJ[\w-]+(\.[\w-]+)*", "[anahtar]"),
        @"\?[\w-]+=[^\s)""']+", "?[sorgu]"),
        @"(?i)(password|parola|token|secret|api-?key|authorization)(""?\s*[:=]\s*""?)(Bearer\s+)?[^\s"",;}]+", "$1$2[gizli]");

    static string Cut(string? s, int n) => s is null ? "" : s.Length > n ? s[..n] : s;

    // Render günlüğü birkaç gün sonra silinir; hata veritabanında 30 gün kalır (docs/isletim.md). Kayıt yazılamazsa asıl cevap bozulmaz.
    static async Task Save(WebApplication app, ErrorLog entry)
    {
        try
        {
            using var limit = new CancellationTokenSource(TimeSpan.FromSeconds(3)); // hata veritabanındansa kullanıcı bekletilmez
            using var scope = app.Services.CreateScope(); // isteğin kendi bağlamında yarım kalmış değişiklik olabilir
            var db = scope.ServiceProvider.GetRequiredService<AppDb>();
            var (old, day) = (DateTime.UtcNow.AddDays(-30), DateTime.UtcNow.AddDays(-1));
            await db.ErrorLogs.Where(e => e.At < old).ExecuteDeleteAsync(limit.Token);
            // Uygulama hatası ucu herkese açık: günde 200 kayıttan sonrası yalnız günlüğe yazılır, ücretsiz alan dolmaz.
            if (await db.ErrorLogs.CountAsync(e => e.Source == entry.Source && e.At > day, limit.Token) >= 200) return;
            db.ErrorLogs.Add(entry);
            await db.SaveChangesAsync(limit.Token);
        }
        catch (Exception e) { app.Logger.LogWarning(e, "Hata kaydı veritabanına yazılamadı"); }
    }
}
