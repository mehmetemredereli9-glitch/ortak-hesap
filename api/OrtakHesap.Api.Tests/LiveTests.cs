using System.Collections.Concurrent;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Http.Connections;
using Microsoft.AspNetCore.SignalR.Client;

namespace OrtakHesap.Api.Tests;

// Anlık haber (SignalR): yalnız o anda grubun üyesi olan ve oturumu açık cihaz alır.
public class LiveTests(Factory f) : IClassFixture<Factory>
{
    sealed record User(HttpClient Http, string Token);
    sealed class Listener(HubConnection hub) : IAsyncDisposable
    {
        public readonly ConcurrentQueue<Guid> Heard = new();
        public HubConnection Hub => hub;
        public ValueTask DisposeAsync() => hub.DisposeAsync();
    }

    async Task<User> NewUser()
    {
        var http = f.CreateClient();
        var r = await (await http.PostAsJsonAsync("/auth/register", new { email = $"{Guid.NewGuid():N}@test.com", password = "gizli-sifre-1", name = "Ada" })).Content.ReadFromJsonAsync<JsonElement>();
        var token = r.GetProperty("token").GetString()!;
        http.DefaultRequestHeaders.Authorization = new("Bearer", token);
        return new(http, token);
    }

    async Task<Listener> Listen(User u)
    {
        var hub = new HubConnectionBuilder().WithUrl(new Uri(f.Server.BaseAddress, "live"), o =>
        {
            o.HttpMessageHandlerFactory = _ => f.Server.CreateHandler();
            o.Transports = HttpTransportType.LongPolling;
            o.AccessTokenProvider = () => Task.FromResult<string?>(u.Token);
        }).Build();
        var l = new Listener(hub);
        hub.On<Guid>("changed", l.Heard.Enqueue);
        await hub.StartAsync();
        return l;
    }

    static async Task<Guid> Id(HttpResponseMessage r) => (await r.EnsureSuccessStatusCode().Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
    static async Task<string> Code(User u, Guid g) => (await (await u.Http.PostAsync($"/groups/{g}/invite", null)).Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString()!;
    static Task Rename(User u, Guid g) => u.Http.PutAsJsonAsync($"/groups/{g}", new { name = Guid.NewGuid().ToString("N")[..8] });
    static async Task<bool> Hears(Listener l, Guid g, Func<Task> change)
    {
        await Task.Delay(300); // önceki değişikliğin geç gelen haberi bununki sanılmasın
        l.Heard.Clear();
        await change();
        for (var i = 0; i < 60 && !l.Heard.Contains(g); i++) await Task.Delay(50);
        return l.Heard.Contains(g);
    }

    [Fact]
    public async Task Only_current_members_with_an_open_session_hear_changes()
    {
        var (owner, member, stranger) = (await NewUser(), await NewUser(), await NewUser());
        var g = await Id(await owner.Http.PostAsJsonAsync("/groups", new { name = "Ev" }));
        await using var o = await Listen(owner);
        await using var m = await Listen(member);
        await using var s = await Listen(stranger);

        Assert.True(await Hears(o, g, async () => await member.Http.PostAsJsonAsync("/groups/join", new { code = await Code(owner, g) }))); // katılma da haber verilir
        Assert.True(await Hears(m, g, () => Rename(owner, g)));
        Assert.Empty(s.Heard);
        Assert.False(await Hears(m, g, async () => await owner.Http.PutAsJsonAsync($"/groups/{g}", new { name = "" }))); // reddedilen istek değişiklik değildir

        // Gruptan çıkarılan, bağlantısı açık kalsa da haber almaz.
        var person = (await owner.Http.GetFromJsonAsync<JsonElement>($"/groups/{g}")).GetProperty("people")[1].GetProperty("id").GetString();
        Assert.Equal(HttpStatusCode.NoContent, (await owner.Http.PostAsync($"/groups/{g}/people/{person}/remove", null)).StatusCode);
        await Task.Delay(300);
        Assert.False(await Hears(m, g, () => Rename(owner, g)));
        Assert.True(await Hears(o, g, () => Rename(owner, g)));
    }

    [Fact]
    public async Task Closed_session_hears_nothing_and_anonymous_cannot_connect()
    {
        var owner = await NewUser();
        var g = await Id(await owner.Http.PostAsJsonAsync("/groups", new { name = "Ev" }));
        var other = await NewUser();
        await other.Http.PostAsJsonAsync("/groups/join", new { code = await Code(owner, g) });
        await using var l = await Listen(other);
        Assert.True(await Hears(l, g, () => Rename(owner, g)));
        await other.Http.PostAsync("/auth/logout", null);
        Assert.False(await Hears(l, g, () => Rename(owner, g)));

        Assert.Equal(HttpStatusCode.Unauthorized, (await f.CreateClient().PostAsync("/live/negotiate?negotiateVersion=1", null)).StatusCode);
        await Assert.ThrowsAnyAsync<Exception>(() => Listen(other)); // kapatılan oturum yeniden bağlanamaz
    }

    [Fact]
    public async Task One_account_cannot_use_up_the_connections()
    {
        var u = await NewUser();
        var g = await Id(await u.Http.PostAsJsonAsync("/groups", new { name = "Ev" }));
        var all = new List<Listener>();
        for (var i = 0; i < 12; i++) try { all.Add(await Listen(u)); } catch { /* sınırdan sonrası reddedilir */ }
        await Task.Delay(500);
        await Rename(u, g);
        await Task.Delay(1000);
        Assert.Equal(10, all.Count(l => l.Heard.Contains(g)));
        foreach (var l in all) await l.DisposeAsync();
    }
}
