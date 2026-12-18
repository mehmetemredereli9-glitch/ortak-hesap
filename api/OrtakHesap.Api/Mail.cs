using System.Net.Http.Json;

// E-posta gönderimi. Email:ResendApiKey verilirse Resend (resend.com) ile gönderir.
// Anahtar yoksa geliştirmede iletiyi günlüğe yazar (bağlantıyı oradan açarsın); yayında yalnız uyarı yazar,
// çünkü sıfırlama bağlantısı günlükte kalırsa günlüğü okuyan hesabı ele geçirebilir.
public class Mailer(IConfiguration config, IHostEnvironment env, ILogger<Mailer> log)
{
    static readonly HttpClient http = new() { Timeout = TimeSpan.FromSeconds(15) };

    public virtual async Task Send(string to, string subject, string text)
    {
        var key = config["Email:ResendApiKey"];
        if (string.IsNullOrEmpty(key))
        {
            if (env.IsDevelopment()) log.LogInformation("E-posta (gönderilmedi, geliştirme): {To} | {Subject}\n{Text}", to, subject, text);
            else log.LogWarning("Email:ResendApiKey yok; {Subject} e-postası gönderilemedi", subject);
            return;
        }
        using var req = new HttpRequestMessage(HttpMethod.Post, "https://api.resend.com/emails")
        {
            Content = JsonContent.Create(new { from = config["Email:From"] ?? "Ortak Hesap <onboarding@resend.dev>", to = new[] { to }, subject, text }),
        };
        req.Headers.Authorization = new("Bearer", key);
        using var res = await http.SendAsync(req);
        if (!res.IsSuccessStatusCode) log.LogError("E-posta gönderilemedi: {Status} {Body}", (int)res.StatusCode, await res.Content.ReadAsStringAsync());
    }
}
