using System.Net;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;

namespace OrtakHesap.Api;

// Tarayıcı bildirimi aboneliği. Oturuma bağlı: çıkış yapılınca ya da cihaz kapatılınca veritabanı bunu da siler.
public class PushSubscription
{
    public Guid SessionId { get; set; }
    public required string Endpoint { get; set; }
}

// Web Push. Mesajın içi boştur: tarayıcı üreticisinin sunucusuna (Google, Apple, Mozilla, Microsoft) harcama bilgisi gitmez,
// cihaz yalnız "grubunda yeni hareket var" gösterir.
public class Push : IDisposable
{
    static readonly string[] hosts = ["fcm.googleapis.com", ".push.apple.com", ".notify.windows.com", ".push.services.mozilla.com"];
    readonly ECDsa key;
    readonly HttpClient http;
    readonly IServiceScopeFactory scopes;
    readonly ILogger<Push> log;
    readonly string subject;
    public string PublicKey { get; }

    public Push(Tokens tokens, IServiceScopeFactory scopes, IConfiguration config, ILogger<Push> log)
    {
        // Anahtar Jwt:Key'den türetilir: ayrıca saklanacak bir sır çıkmaz. O değişirse bütün oturumlar kapanır, bildirim yeniden açılır.
        var d = HKDF.DeriveKey(HashAlgorithmName.SHA256, tokens.Key.Key, 32, info: Encoding.UTF8.GetBytes("ortakhesap-vapid"));
        d[0] &= 0x7F; // eğrinin mertebesinden küçük kalsın
        key = ECDsa.Create(new ECParameters { Curve = ECCurve.NamedCurves.nistP256, D = d });
        var q = key.ExportParameters(false).Q;
        PublicKey = Base64UrlEncoder.Encode([4, .. q.X!, .. q.Y!]);
        http = new(new SocketsHttpHandler { AllowAutoRedirect = false }) { Timeout = TimeSpan.FromSeconds(10) };
        (this.scopes, this.log, subject) = (scopes, log, config["App:Url"] ?? config["RENDER_EXTERNAL_URL"] ?? "https://ortak-hesap.onrender.com");
    }

    // Sunucu istemcinin verdiği adrese istek atar: yalnız bilinen bildirim sunucuları, yoksa iç ağa istek attırılabilirdi (SSRF).
    public static bool Allowed(string? endpoint) => endpoint is { Length: <= 1000 } && Uri.TryCreate(endpoint, UriKind.Absolute, out var u)
        && u.Scheme == "https" && u.IsDefaultPort && u.UserInfo == "" && hosts.Any(h => h[0] == '.' ? u.Host.EndsWith(h) : u.Host == h);

    public string Header(Uri endpoint)
    {
        static string Part(object o) => Base64UrlEncoder.Encode(JsonSerializer.SerializeToUtf8Bytes(o));
        var body = $"{Part(new { typ = "JWT", alg = "ES256" })}.{Part(new { aud = endpoint.GetLeftPart(UriPartial.Authority), exp = DateTimeOffset.UtcNow.AddHours(12).ToUnixTimeSeconds(), sub = subject })}";
        return $"vapid t={body}.{Base64UrlEncoder.Encode(key.SignData(Encoding.ASCII.GetBytes(body), HashAlgorithmName.SHA256))}, k={PublicKey}";
    }

    // Gruptaki diğer üyelere. Arka planda: kayıt isteği bildirimi beklemez, bildirim gitmezse kayıt yine durur.
    public void Notify(Guid groupId, Guid by) => _ = Task.Run(async () =>
    {
        try
        {
            using var scope = scopes.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDb>();
            var now = DateTime.UtcNow;
            var list = await db.PushSubscriptions.Where(p => db.Sessions.Any(s => s.Id == p.SessionId && s.ExpiresAt > now && s.UserId != by
                && db.Members.Any(m => m.GroupId == groupId && m.UserId == s.UserId))).ToListAsync();
            foreach (var p in list)
            {
                var to = new Uri(p.Endpoint);
                using var req = new HttpRequestMessage(HttpMethod.Post, to) { Content = new ByteArrayContent([]) };
                req.Headers.TryAddWithoutValidation("Authorization", Header(to));
                req.Headers.Add("TTL", "86400");
                try
                {
                    using var res = await http.SendAsync(req);
                    // Abonelik iptal edilmiş (tarayıcıdan kapatıldı).
                    if (res.StatusCode is HttpStatusCode.Gone or HttpStatusCode.NotFound) await db.PushSubscriptions.Where(x => x.SessionId == p.SessionId).ExecuteDeleteAsync();
                    else if (!res.IsSuccessStatusCode) log.LogWarning("Bildirim gönderilemedi: {Host} {Status}", to.Host, (int)res.StatusCode);
                }
                catch (Exception e) when (e is HttpRequestException or TaskCanceledException) { log.LogWarning("Bildirim gönderilemedi: {Host} {Hata}", to.Host, e.Message); }
            }
        }
        catch (Exception e) { log.LogError(e, "Bildirimler gönderilemedi"); }
    });

    public void Dispose() { key.Dispose(); http.Dispose(); GC.SuppressFinalize(this); }
}

public static class PushEndpoints
{
    public static void MapPush(this WebApplication app)
    {
        app.MapGet("/push/key", (Push push) => new { key = push.PublicKey });

        // Abonelik oturumla birlikte silinir; tarayıcı kendi aboneliğine bakarak "açık" sanmasın.
        app.MapGet("/me/push", async (ClaimsPrincipal u, AppDb db) =>
        {
            var sid = SessionId(u);
            return new { endpoint = await db.PushSubscriptions.Where(p => p.SessionId == sid).Select(p => p.Endpoint).FirstOrDefaultAsync() };
        }).RequireAuthorization();

        app.MapPost("/me/push", async (PushReq r, ClaimsPrincipal u, AppDb db) =>
        {
            if (!Push.Allowed(r.Endpoint)) return Error("Bu tarayıcının bildirimi desteklenmiyor");
            var sid = SessionId(u);
            // Aynı tarayıcıda başka hesapla girildiyse abonelik ona geçer.
            await db.PushSubscriptions.Where(p => p.SessionId == sid || p.Endpoint == r.Endpoint).ExecuteDeleteAsync();
            db.PushSubscriptions.Add(new PushSubscription { SessionId = sid, Endpoint = r.Endpoint! });
            await db.SaveChangesAsync();
            return Results.NoContent();
        }).RequireAuthorization();

        app.MapDelete("/me/push", async (ClaimsPrincipal u, AppDb db) =>
        {
            var sid = SessionId(u);
            await db.PushSubscriptions.Where(p => p.SessionId == sid).ExecuteDeleteAsync();
            return Results.NoContent();
        }).RequireAuthorization();
    }
}
