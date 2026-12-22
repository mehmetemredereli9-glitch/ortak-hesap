
namespace OrtakHesap.Api;

// Yayında aynı serviste duran web uygulaması (wwwroot, Dockerfile koyar).
public static class WebApp
{
    public static void UseWebApp(this WebApplication app)
    {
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
    }
}
