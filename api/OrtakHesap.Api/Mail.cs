using System.Net.Http.Json;

// E-posta gönderimi: Brevo (brevo.com). Kendi alan adı istemez; Email:From, Brevo'da doğrulanmış gönderen adresidir.
// Ayar yoksa geliştirmede iletiyi günlüğe yazar (bağlantıyı oradan açarsın); yayında Ready=false olur ve günlüğe yazılmaz,
// çünkü sıfırlama bağlantısı günlükte kalırsa günlüğü okuyan hesabı ele geçirebilir.
public class Mailer(IConfiguration config, IHostEnvironment env, ILogger<Mailer> log)
{
    static readonly HttpClient http = new() { Timeout = TimeSpan.FromSeconds(15) };
    readonly SemaphoreSlim checking = new(1);
    (DateTime At, string Status) last;
    DateTime selfTest;

    bool Configured => !string.IsNullOrEmpty(config["Email:BrevoApiKey"]) && !string.IsNullOrEmpty(config["Email:From"]);
    public bool Ready => Configured || env.IsDevelopment();

    public virtual async Task Send(string to, string subject, string text)
    {
        if (!Configured)
        {
            if (env.IsDevelopment()) log.LogInformation("E-posta (gönderilmedi, geliştirme): {To} | {Subject}\n{Text}", to, subject, text);
            return;
        }
        using var req = new HttpRequestMessage(HttpMethod.Post, "https://api.brevo.com/v3/smtp/email")
        {
            Content = JsonContent.Create(new { sender = new { name = "Ortak Hesap", email = config["Email:From"] }, to = new[] { new { email = to } }, subject, textContent = text }),
        };
        req.Headers.Add("api-key", config["Email:BrevoApiKey"]);
        using var res = await http.SendAsync(req);
        if (!res.IsSuccessStatusCode) log.LogError("E-posta gönderilemedi: {Status} {Body}", (int)res.StatusCode, OrtakHesap.Api.Observability.Scrub(await res.Content.ReadAsStringAsync()));
    }

    // E-postalar gerçekten ulaşıyor mu: Brevo'nun son 30 günlük teslim sayıları. Hiç gönderim yoksa gönderen adrese bir deneme e-postası
    // gider, sonucu sonraki bakışta görünür. Uç herkese açık olduğu için sonuç 5 dakika saklanır, deneme günde birden fazla gitmez.
    // shortcut: ikisi de bellekte, sunucu yeniden başlayınca sıfırlanır; Brevo'daki gönderim sayısı yine de tekrarı önler.
    public async Task<string> Status()
    {
        if (!Configured) return "off";
        await checking.WaitAsync();
        try
        {
            if (DateTime.UtcNow - last.At < TimeSpan.FromMinutes(5)) return last.Status;
            var status = "failed";
            try
            {
                using var req = new HttpRequestMessage(HttpMethod.Get, "https://api.brevo.com/v3/smtp/statistics/aggregatedReport?days=30");
                req.Headers.Add("api-key", config["Email:BrevoApiKey"]);
                using var res = await http.SendAsync(req);
                if (!res.IsSuccessStatusCode) log.LogWarning("E-posta raporu alınamadı: {Status} {Body}", (int)res.StatusCode, OrtakHesap.Api.Observability.Scrub(await res.Content.ReadAsStringAsync()));
                else
                {
                    var r = (await res.Content.ReadFromJsonAsync<MailReport>())!;
                    status = Verdict(r);
                    if (r.Requests == 0 && DateTime.UtcNow - selfTest > TimeSpan.FromDays(1))
                    {
                        selfTest = DateTime.UtcNow;
                        await Send(config["Email:From"]!, "Ortak Hesap e-posta denemesi", "Bu e-postayı Ortak Hesap sunucusu, gönderimin çalıştığını denetlemek için kendisi yolladı. Bir şey yapman gerekmez.");
                    }
                }
            }
            catch (Exception e) { log.LogWarning(e, "E-posta raporu alınamadı"); }
            last = (DateTime.UtcNow, status);
            return status;
        }
        finally { checking.Release(); }
    }

    public static string Verdict(MailReport r) =>
        r.Delivered > 0 ? "ok" : r.HardBounces + r.SoftBounces + r.Blocked + r.Invalid > 0 ? "failed" : "pending";
}

public record MailReport(long Requests, long Delivered, long HardBounces, long SoftBounces, long Blocked, long Invalid);
