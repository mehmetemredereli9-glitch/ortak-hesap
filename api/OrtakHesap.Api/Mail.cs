using System.Net.Http.Json;

// E-posta gönderimi: Brevo (brevo.com). Kendi alan adı istemez; Email:From, Brevo'da doğrulanmış gönderen adresidir.
// Ayar yoksa geliştirmede iletiyi günlüğe yazar (bağlantıyı oradan açarsın); yayında Ready=false olur ve günlüğe yazılmaz,
// çünkü sıfırlama bağlantısı günlükte kalırsa günlüğü okuyan hesabı ele geçirebilir.
public class Mailer(IConfiguration config, IHostEnvironment env, ILogger<Mailer> log)
{
    static readonly HttpClient http = new() { Timeout = TimeSpan.FromSeconds(15) };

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
        if (!res.IsSuccessStatusCode) log.LogError("E-posta gönderilemedi: {Status} {Body}", (int)res.StatusCode, await res.Content.ReadAsStringAsync());
    }
}
