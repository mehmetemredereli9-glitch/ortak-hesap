using System.Collections.Concurrent;
using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;

namespace OrtakHesap.Api;

// Anlık haber (SignalR, docs/adr/0008): "bu grupta bir şey değişti". Veri taşımaz; uygulama değişen ayları her zamanki yoldan, yetki
// denetimiyle ister. İstemciden çağrılabilen yöntem yoktur. Bağlanamayan ve eski sürüm uygulama 15 saniyede bir sormaya devam eder.
[Authorize]
public class LiveHub(Live live) : Hub
{
    public override Task OnConnectedAsync()
    {
        if (!live.Add(Context.ConnectionId, UserId(Context.User!), SessionId(Context.User!))) Context.Abort();
        return base.OnConnectedAsync();
    }

    public override Task OnDisconnectedAsync(Exception? e)
    {
        live.Remove(Context.ConnectionId);
        return base.OnDisconnectedAsync(e);
    }
}

// shortcut: bağlantılar bu sunucunun belleğinde; ikinci sunucu açılırsa SignalR'a Redis gibi bir ara katman gerekir.
public class Live(IServiceScopeFactory scopes, IHubContext<LiveHub> hub, ILogger<Live> log)
{
    const int MaxPerUser = 10; // birkaç cihaz ve sekme; bir hesap sunucunun bağlantılarını tüketemesin
    readonly ConcurrentDictionary<string, (Guid User, Guid Session)> connections = new();
    readonly Lock gate = new();

    public bool Add(string id, Guid user, Guid session)
    {
        lock (gate) return connections.Values.Count(c => c.User == user) < MaxPerUser && connections.TryAdd(id, (user, session));
    }
    public void Remove(string id) => connections.TryRemove(id, out _);

    // Yetkiye haber anında, veritabanından bakılır: gruptan çıkarılan ya da oturumu kapatılan cihaz bağlı kalsa da haber almaz.
    // Arka planda: kayıt isteği bunu beklemez.
    public void Changed(Guid groupId)
    {
        if (connections.IsEmpty) return;
        _ = Task.Run(async () =>
        {
            try
            {
                using var scope = scopes.CreateScope();
                var db = scope.ServiceProvider.GetRequiredService<AppDb>();
                var now = DateTime.UtcNow;
                var online = connections.Values.Select(c => c.Session).Distinct().ToList();
                var allowed = (await db.Sessions.Where(s => online.Contains(s.Id) && s.ExpiresAt > now && db.Members.Any(m => m.GroupId == groupId && m.UserId == s.UserId))
                    .Select(s => s.Id).ToListAsync()).ToHashSet();
                await hub.Clients.Clients(connections.Where(c => allowed.Contains(c.Value.Session)).Select(c => c.Key).ToList()).SendAsync("changed", groupId);
            }
            catch (Exception e) { log.LogWarning("Anlık haber gönderilemedi: {Hata}", e.Message); } // yoklama tamamlar
        });
    }
}
