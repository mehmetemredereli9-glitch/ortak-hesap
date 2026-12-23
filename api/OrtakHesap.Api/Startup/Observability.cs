using System.Diagnostics;
using Microsoft.AspNetCore.Diagnostics;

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
            ExceptionHandler = ctx =>
            {
                var error = ctx.Features.Get<IExceptionHandlerFeature>()!.Error;
                if (error is BadHttpRequestException bad) return Error("İstek okunamadı", bad.StatusCode).ExecuteAsync(ctx);
                var code = Guid.NewGuid().ToString("N")[..8];
                app.Logger.LogError("Hata kodu {Code}", code); // hatanın kendisini hemen önce ara katman yazar
                return Error($"Beklenmeyen bir hata oldu. Sürerse bize bu kodu yaz: {code}", 500).ExecuteAsync(ctx);
            },
        });
    }

    // Uygulamada oluşan hata. Kişisel bilgi istenmez: istemci yalnız mesajı, yığını ve sayfa yolunu (sorgusuz) gönderir.
    public static void MapClientErrors(this WebApplication app) =>
        app.MapPost("/client-errors", (ClientErrorReq r, Metrics metrics) =>
        {
            static string Cut(string? s, int n) => s is null ? "" : s.Length > n ? s[..n] : s;
            metrics.ClientError();
            app.Logger.LogError("Uygulama hatası: {Message} {Page} {Stack}", Cut(r.Message, 300), Cut(r.Page?.Split('?')[0], 100), Cut(r.Stack, 2000));
            return Results.NoContent();
        }).RequireRateLimiting("report");
}
