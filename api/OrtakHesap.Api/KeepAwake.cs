namespace OrtakHesap.Api;

// Render ücretsiz planda 15 dakika istek gelmezse sunucuyu uyutur, ilk açılış yarım dakikayı bulur.
// Sunucu kendi dış adresine istek atarak uyanık kalır. /health veritabanına dokunmaz, Neon uyumaya devam eder.
// shortcut: ayda 750 ücretsiz saat tek servise yeter (en çok 744); ikinci ücretsiz servis açılırsa kapatın.
public class KeepAwake(IConfiguration config, ILogger<KeepAwake> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        // Adresi Render verir; başka yerde ve testlerde yoktur, hiçbir şey yapılmaz.
        if (config["RENDER_EXTERNAL_URL"] is not { Length: > 0 } url) return;
        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(30) };
        using var timer = new PeriodicTimer(TimeSpan.FromMinutes(10));
        while (await timer.WaitForNextTickAsync(stop))
        {
            try { (await http.GetAsync($"{url}/api/health", stop)).Dispose(); }
            catch (Exception e) when (!stop.IsCancellationRequested) { log.LogWarning("Uyanık tutma isteği başarısız: {Hata}", e.Message); }
        }
    }
}
