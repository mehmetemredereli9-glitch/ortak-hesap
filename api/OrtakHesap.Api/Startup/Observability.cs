using System.Data.Common;
using System.Diagnostics;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using OpenTelemetry.Resources;
using OpenTelemetry.Trace;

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

    // Son 24 saat, 10 dakikalık dilimler: durum sayfasındaki grafikler (app/status.tsx) ve hata bütçesi (docs/isletim.md).
    static readonly TimeSpan Slot = TimeSpan.FromMinutes(10);
    const int Slots = 144;
    sealed class Bucket(DateTime at) { public readonly DateTime At = at; public int Requests, Errors; public readonly double[] Ms = new double[200]; }
    readonly Queue<Bucket> history = new();
    Bucket? current;

    // Açılıştan beri: süre dağılımı, uç başına yük ve veritabanı.
    static readonly int[] Steps = [10, 50, 100, 250, 500, 1000];
    readonly int[] spread = new int[Steps.Length + 1];
    sealed class Tally { public long Count, Errors; public double Total, Max; public void Add(double ms, bool failed) { Count++; Total += ms; Max = Math.Max(Max, ms); if (failed) Errors++; } }
    readonly Dictionary<string, Tally> routes = []; // uçların sayısı kadar büyür: anahtar adres değil, kalıbıdır
    readonly Tally queries = new();
    readonly double[] lastQueries = new double[1000];
    long slowQueries;
    public const int SlowQueryMs = 200;

    void Note(double ms, bool failed)
    {
        var at = new DateTime(DateTime.UtcNow.Ticks / Slot.Ticks * Slot.Ticks, DateTimeKind.Utc);
        if (current?.At != at) { history.Enqueue(current = new(at)); if (history.Count > Slots) history.Dequeue(); }
        current.Ms[current.Requests++ % current.Ms.Length] = ms;
        if (failed) current.Errors++;
    }
    static double P(double[] sorted, double p) => sorted.Length == 0 ? 0 : Math.Round(sorted[(int)((sorted.Length - 1) * p)], 1);

    public void Request(string route, double ms, bool failed)
    {
        lock (gate)
        {
            last[requests++ % last.Length] = ms;
            if (failed) Add(server);
            Note(ms, failed);
            var i = Array.FindIndex(Steps, x => ms < x);
            spread[i < 0 ? Steps.Length : i]++;
            if (!routes.TryGetValue(route, out var tally)) routes[route] = tally = new();
            tally.Add(ms, failed);
        }
    }
    public void Query(double ms, bool failed)
    {
        lock (gate)
        {
            lastQueries[queries.Count % lastQueries.Length] = ms;
            queries.Add(ms, failed);
            if (ms >= SlowQueryMs) slowQueries++;
        }
    }
    public void ClientError() { lock (gate) Add(client); }
    static void Add(Queue<DateTime> q) { q.Enqueue(DateTime.UtcNow); if (q.Count > 1000) q.Dequeue(); }

    public object Snapshot()
    {
        // Her istek bu kilidi bekler: içeride yalnız kopyalanır, sıralama ve süreç bilgisi dışarıda.
        double[] times, queryTimes;
        (DateTime At, int Requests, int Errors, double[] Ms)[] slots;
        lock (gate)
        {
            times = last[..(int)Math.Min(requests, last.Length)];
            queryTimes = lastQueries[..(int)Math.Min(queries.Count, lastQueries.Length)];
            slots = history.Select(b => (b.At, b.Requests, b.Errors, b.Ms[..Math.Min(b.Requests, b.Ms.Length)])).ToArray();
        }
        Array.Sort(times);
        Array.Sort(queryTimes);
        foreach (var b in slots) Array.Sort(b.Ms);
        using var self = Process.GetCurrentProcess();
        var (memory, cpu) = (self.WorkingSet64 / 1048576, Math.Round(self.TotalProcessorTime / (DateTime.Now - self.StartTime) / Environment.ProcessorCount * 100, 1));
        lock (gate)
        {
            var since = DateTime.UtcNow - Window;
            return new { uptimeMinutes = (int)(DateTime.UtcNow - started).TotalMinutes, requests, p50Ms = P(times, .5), p95Ms = P(times, .95),
                recentServerErrors = server.Count(t => t > since), recentClientErrors = client.Count(t => t > since),
                spread = spread.Select((count, i) => new { underMs = i < Steps.Length ? Steps[i] : (int?)null, count }).ToList(),
                routes = routes.OrderByDescending(r => r.Value.Count).Take(8).Select(r => new { route = r.Key, count = r.Value.Count, errors = r.Value.Errors, avgMs = Math.Round(r.Value.Total / r.Value.Count, 1), maxMs = Math.Round(r.Value.Max, 1) }).ToList(),
                database = new { queries = queries.Count, errors = queries.Errors, p50Ms = P(queryTimes, .5), p95Ms = P(queryTimes, .95), maxMs = Math.Round(queries.Max, 1), slow = slowQueries, slowMs = SlowQueryMs },
                process = new { memoryMb = memory, cpuPercent = cpu },
                history = slots.Where(b => b.At > DateTime.UtcNow.AddDays(-1)).Select(b => new { b.At, b.Requests, b.Errors, p50Ms = P(b.Ms, .5), p95Ms = P(b.Ms, .95) }).ToList() };
        }
    }
}

// Her sorgunun süresini sayar. Yavaş sorgunun metni günlüğe yazılır; metinde yalnız parametre adları vardır, değerleri yoktur.
public class QueryTimer(Metrics metrics, ILogger<QueryTimer> log) : DbCommandInterceptor
{
    void Note(CommandEndEventData e, bool failed = false)
    {
        metrics.Query(e.Duration.TotalMilliseconds, failed);
        if (e.Duration.TotalMilliseconds >= Metrics.SlowQueryMs) log.LogWarning("Yavaş sorgu: {Ms} ms {Sql}", (int)e.Duration.TotalMilliseconds, e.Command.CommandText);
    }
    public override DbDataReader ReaderExecuted(DbCommand c, CommandExecutedEventData e, DbDataReader r) { Note(e); return r; }
    public override ValueTask<DbDataReader> ReaderExecutedAsync(DbCommand c, CommandExecutedEventData e, DbDataReader r, CancellationToken t = default) { Note(e); return new(r); }
    public override int NonQueryExecuted(DbCommand c, CommandExecutedEventData e, int r) { Note(e); return r; }
    public override ValueTask<int> NonQueryExecutedAsync(DbCommand c, CommandExecutedEventData e, int r, CancellationToken t = default) { Note(e); return new(r); }
    public override void CommandFailed(DbCommand c, CommandErrorEventData e) => Note(e, true);
    public override Task CommandFailedAsync(DbCommand c, CommandErrorEventData e, CancellationToken t = default) { Note(e, true); return Task.CompletedTask; }
}

public static class Observability
{
    public static void AddObservability(this WebApplicationBuilder builder)
    {
        builder.Services.AddSingleton<Metrics>().AddSingleton<QueryTimer>();
        // OpenTelemetry: istek ve sorgu izleri, OTEL_EXPORTER_OTLP_ENDPOINT verilirse o toplayıcıya gider; verilmezse hiç kurulmaz.
        if (!string.IsNullOrEmpty(builder.Configuration["OTEL_EXPORTER_OTLP_ENDPOINT"]))
            builder.Services.AddOpenTelemetry().ConfigureResource(r => r.AddService("ortakhesap-api")).WithTracing(t => t
                .AddAspNetCoreInstrumentation(o =>
                {
                    o.Filter = ctx => !ctx.Request.Path.StartsWithSegments("/health") && !ctx.Request.Path.StartsWithSegments("/api/health");
                    // Adresin kendisi (kimlik, davet kodu, sorgu) dışarı çıkmaz, kalıbı çıkar.
                    o.EnrichWithHttpResponse = (activity, res) => { activity.SetTag("url.path", (res.HttpContext.GetEndpoint() as RouteEndpoint)?.RoutePattern.RawText); activity.SetTag("url.query", null); };
                })
                .AddSource("Npgsql").AddOtlpExporter());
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
            // Yoklamalar milisaniyenin altında, canlı bağlantı dakikalarca sürer: ikisi de kullanıcının gördüğü süreyi ve hata oranını bozar.
            // Adrese değil kalıba bakılır: UsePathBase dönüşte /api önekini geri koyar.
            if (e.RoutePattern.RawText is { } path && (path.StartsWith("/health") || path.StartsWith("/live"))) return;
            var (ms, status) = (clock.Elapsed.TotalMilliseconds, ctx.Response.StatusCode);
            var route = $"{ctx.Request.Method} {e.RoutePattern.RawText}";
            metrics.Request(route, ms, status == 500 || status == 503 && ctx.Features.Get<IExceptionHandlerFeature>() is not null); // demo doluluğu da 503 verir, o arıza değil
            // Adresin kalıbı yazılır, kendisi değil: davet kodu ya da kimlik günlüğe girmesin.
            app.Logger.Log(ms > 1000 ? LogLevel.Warning : LogLevel.Information, "İstek: {Route} {Status} {Ms} ms {TraceId}", route, status, (int)ms, System.Diagnostics.Activity.Current?.TraceId.ToString() ?? ctx.TraceIdentifier);
        });
        // Beklenmeyen hata tek yerde yakalanır: ayrıntı günlüğe, kullanıcıya yalnız bulmaya yarayan kod.
        app.UseExceptionHandler(new ExceptionHandlerOptions
        {
            ExceptionHandler = async ctx =>
            {
                var error = ctx.Features.Get<IExceptionHandlerFeature>()!.Error;
                if (error is BadHttpRequestException bad) { await Error("İstek okunamadı", bad.StatusCode).ExecuteAsync(ctx); return; }
                // Gövdesiz 503: uygulama bunu "sunucuya ulaşılamadı" sayar, kaydı cihazda bekletir ve sonra gönderir. Hata kaydı da yazılamaz.
                if (Db.IsUnavailable(error)) { app.Logger.LogError("Veritabanına ulaşılamıyor: {Hata}", error.GetBaseException().Message); ctx.Response.StatusCode = 503; return; }
                var code = Guid.NewGuid().ToString("N")[..8];
                app.Logger.LogError("Hata kodu {Code}", code); // hatanın kendisini hemen önce ara katman yazar
                var route = (ctx.Features.Get<IExceptionHandlerFeature>()!.Endpoint as RouteEndpoint)?.RoutePattern.RawText;
                await Save(app, new() { Source = "server", Code = code, Message = Cut(Scrub($"{ctx.Request.Method} {route}: {error.Message}"), 300), Detail = Cut(Scrub(error.ToString()), 4000) });
                await Error("Beklenmeyen bir hata oldu. Sürerse bize bu kodu yaz: {0}", 500, code).ExecuteAsync(ctx);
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
