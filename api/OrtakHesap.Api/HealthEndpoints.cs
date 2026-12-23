using Microsoft.EntityFrameworkCore;

namespace OrtakHesap.Api;

// Barındırıcı ve nabiz.yml için durum.
public static class HealthEndpoints
{
    public static void MapHealth(this WebApplication app)
    {
        // Barındırıcının sağlık denetimi (Render healthCheckPath). Veritabanına bakmaz: sürekli sorulur, Neon hiç uyumaz ve ücretsiz
        // aylık süresi biter. Veritabanı yoksa sunucu zaten açılmaz (yukarıda Migrate).
        // version: yayındaki kodun commit'i (Render verir); yeni sürümün gerçekten açıldığı buradan anlaşılır.
        app.MapGet("/health", () => new { status = "ok", version = app.Configuration["RENDER_GIT_COMMIT"]?[..7] });

        // Veritabanına gerçekten sorar. Barındırıcı bunu değil /health'i yoklar (Neon uyuyabilsin); arıza ararken elle bakılır.
        app.MapGet("/health/ready", async (AppDb db) => await db.Database.CanConnectAsync() ? Results.Ok(new { status = "ok" }) : Error("Veritabanına ulaşılamıyor", 503))
            .RequireRateLimiting("report");

        // Toplam sayılar; adres, kullanıcı ya da grup bilgisi yok.
        app.MapGet("/health/metrics", (Metrics m) => m.Snapshot());

        // ok: son 30 günde ulaşan e-posta var · pending: sonuç henüz yok · failed: ulaşmıyor · off: gönderim kurulu değil. Adres ve sayı vermez.
        app.MapGet("/health/mail", async (Mailer m) => new { status = await m.Status() }).RequireRateLimiting("report");

        // Son başarılı yedeğin zamanı; yedek betiği veritabanının açıklamasına yazar, nabiz.yml eskiyse uyarır.
        app.MapGet("/health/backup", async (AppDb db) =>
        {
            if (!db.Database.IsNpgsql()) return Results.NotFound();
            var note = await db.Database.SqlQueryRaw<string>("SELECT coalesce(shobj_description(oid, 'pg_database'), '') AS \"Value\" FROM pg_database WHERE datname = current_database()").SingleAsync();
            return note.StartsWith("son-yedek ") ? Results.Ok(new { lastBackup = note["son-yedek ".Length..] }) : Results.NotFound();
        }).RequireRateLimiting("auth");
    }
}
