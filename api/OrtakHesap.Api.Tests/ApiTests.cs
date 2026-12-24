using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace OrtakHesap.Api.Tests;

public class Factory : WebApplicationFactory<Program>
{
    readonly string pgName = $"test_{Guid.NewGuid():N}"; // ikinci sunucu (WithWebHostBuilder) aynı veritabanını açsın
    readonly string dbPath = Path.Combine(Path.GetTempPath(), $"ortakhesap-test-{Guid.NewGuid()}.db");

    protected override void ConfigureWebHost(Microsoft.AspNetCore.Hosting.IWebHostBuilder builder)
    {
        builder.UseSetting("Jwt:Key", "test-anahtari-en-az-32-bayt-uzunlugunda-olmali");
        builder.UseSetting("ConnectionStrings:Db", $"Data Source={dbPath};Pooling=False");
        // CI'da testler yayındaki gibi PostgreSQL'de de koşar; her fabrika kendi boş veritabanını açar.
        if (Environment.GetEnvironmentVariable("TEST_POSTGRES") is { Length: > 0 } pg)
            builder.UseSetting("ConnectionStrings:Postgres", $"{pg};Database={pgName}");
        builder.UseSetting("RateLimit:AuthPerMinute", AuthPerMinute.ToString());
        builder.UseSetting("RateLimit:JoinPerMinute", "1000");
        builder.UseSetting("Demo:PerIpPerDay", "1000");
        builder.UseSetting("RateLimit:WritesPerMinute", "1000");
        builder.UseSetting("VerifyMails:PerIpPerDay", "100000");
        builder.UseSetting("VerifyMails:PerDay", "100000");
        builder.UseSetting("Demo:Enabled", DemoEnabled.ToString());
        builder.ConfigureTestServices(s => s.AddSingleton<Mailer, TestMailer>());
    }

    protected virtual int AuthPerMinute => 1000; // testler aynı "IP"den çok kayıt açar
    protected virtual bool DemoEnabled => false; // yayındaki gibi kapalı

    protected override void Dispose(bool disposing)
    {
        base.Dispose(disposing);
        File.Delete(dbPath);
    }
}


// Gönderilen e-postaları tutar; alıcılar her testte benzersiz olduğu için ortak sözlük yeter.
public class TestMailer(IConfiguration c, IHostEnvironment e, ILogger<Mailer> l) : Mailer(c, e, l)
{
    public static readonly System.Collections.Concurrent.ConcurrentDictionary<string, string> Sent = new();
    public override Task Send(string to, string subject, string text) { Sent[to] = text; return Task.CompletedTask; }
}

public class LowLimitFactory : Factory
{
    protected override int AuthPerMinute => 3;
}

public class SmallQuotaFactory : Factory
{
    protected override bool DemoEnabled => true;
    protected override void ConfigureWebHost(Microsoft.AspNetCore.Hosting.IWebHostBuilder builder)
    {
        base.ConfigureWebHost(builder);
        builder.UseSetting("RateLimit:WritesPerMinute", "12");
        builder.UseSetting("RateLimit:WritesPerDay", "40");
        builder.UseSetting("RateLimit:AuthPerMinute", "20");
        builder.UseSetting("RateLimit:IpHeader", "X-Test-Ip");
        builder.UseSetting("Receipts:GroupBytes", "100");
        builder.UseSetting("Receipts:DemoBytes", "50");
        builder.UseSetting("Receipts:TotalBytes", "180");
        builder.UseSetting("Receipts:UserBytes", "110");
    }
}

public class QuotaTests(SmallQuotaFactory f) : IClassFixture<SmallQuotaFactory>
{
    static int lastIp;

    // Her çağrı ayrı bir "IP"den yeni bir demo hesabı açar; grubunu ve harcamalarını döner.
    async Task<(HttpClient C, string Group, string[] Expenses)> Open(bool demo)
    {
        var c = f.CreateClient();
        c.DefaultRequestHeaders.Add("X-Test-Ip", $"10.0.0.{Interlocked.Increment(ref lastIp)}");
        var auth = demo ? await c.PostAsync("/auth/demo", null)
            : await c.PostAsJsonAsync("/auth/register", new { email = $"{Guid.NewGuid():N}@ornek.com", password = "Guclu-Sifre-2026", name = "Ali" });
        c.DefaultRequestHeaders.Authorization = new("Bearer", (await auth.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("token").GetString());
        if (!demo) await c.PostAsJsonAsync("/groups", new { name = "Ev" });
        var g = (await c.GetFromJsonAsync<JsonElement>("/groups"))[0].GetProperty("id").GetString()!;
        var me = (await c.GetFromJsonAsync<JsonElement>($"/groups/{g}")).GetProperty("people")[0].GetProperty("id").GetString()!;
        for (var i = 0; i < 2 && !demo; i++)
            Assert.True((await c.PostAsJsonAsync($"/groups/{g}/expenses", new { title = "Market", amountCents = 100, payerId = me, participantIds = new[] { me }, kind = "expense", method = "card", category = "market" })).IsSuccessStatusCode);
        var list = (await c.GetFromJsonAsync<JsonElement>($"/groups/{g}")).GetProperty("expenses").EnumerateArray().Select(e => e.GetProperty("id").GetString()!).ToArray();
        return (c, g, list);
    }

    static async Task<HttpStatusCode> Upload((HttpClient C, string Group, string[] Expenses) u, int expense, int size)
    {
        var body = new ByteArrayContent(Images.Jpeg(size));
        body.Headers.ContentType = new("image/jpeg");
        return (await u.C.PutAsync($"/groups/{u.Group}/expenses/{u.Expenses[expense]}/receipt", body)).StatusCode;
    }

    [Fact]
    public async Task Receipts_are_capped_per_demo_per_group_and_in_total()
    {
        var demo = await Open(demo: true);
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, await Upload(demo, 0, 60));
        Assert.Equal(HttpStatusCode.NoContent, await Upload(demo, 0, 40)); // toplam 40

        var a = await Open(demo: false);
        Assert.Equal(HttpStatusCode.NoContent, await Upload(a, 0, 80)); // toplam 120
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, await Upload(a, 1, 30)); // grup 110 > 100
        Assert.Equal(HttpStatusCode.NoContent, await Upload(a, 0, 100)); // aynı fişi değiştirmek: eskisi sayılmaz, toplam 140

        // İkinci grubun alanı boş, ama kişinin kendi payı doldu (100 + 30 > 110).
        var g2 = (await (await a.C.PostAsJsonAsync("/groups", new { name = "Yazlık" })).Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString()!;
        var me = (await a.C.GetFromJsonAsync<JsonElement>($"/groups/{g2}")).GetProperty("people")[0].GetProperty("id").GetString()!;
        var e2 = (await (await a.C.PostAsJsonAsync($"/groups/{g2}/expenses", new { title = "Market", amountCents = 100, payerId = me, participantIds = new[] { me }, kind = "expense", method = "card", category = "market" })).Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString()!;
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, await Upload((a.C, g2, [e2]), 0, 30));

        var b = await Open(demo: false);
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, await Upload(b, 0, 50)); // grup boş ama toplam 190 > 180
        Assert.Equal(HttpStatusCode.NoContent, await Upload(b, 0, 40));
    }

    [Fact]
    public async Task Writes_are_limited_per_user_but_reads_are_not()
    {
        var (a, b) = (await Open(demo: true), await Open(demo: true));
        for (var i = 0; i < 12; i++) Assert.Equal(HttpStatusCode.OK, (await a.C.PostAsync($"/groups/{a.Group}/invite", null)).StatusCode);
        Assert.Equal(HttpStatusCode.TooManyRequests, (await a.C.PostAsync($"/groups/{a.Group}/invite", null)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await a.C.GetAsync($"/groups/{a.Group}")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await b.C.PostAsync($"/groups/{b.Group}/invite", null)).StatusCode);
    }

    [Fact]
    public async Task Daily_limit_is_counted_from_the_database()
    {
        var (a, b) = (await Open(demo: false), await Open(demo: false));
        var me = (await a.C.GetFromJsonAsync<JsonElement>("/me")).GetProperty("id").GetGuid();
        using var scope = f.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDb>();
        // Kurulumdaki istekler (grup ve iki harcama) sayıldı. Sayı bellekte değil: dışarıdan yazılan da geçerlidir.
        Assert.Equal(3, await db.DailyWrites.Where(x => x.UserId == me).Select(x => x.Count).SingleAsync());
        await db.DailyWrites.Where(x => x.UserId == me).ExecuteUpdateAsync(s => s.SetProperty(x => x.Count, 37));

        // Geçmişe yazılmayan ve reddedilen istekler de sayılır; grubu silmek sayıyı sıfırlamaz.
        Assert.Equal(HttpStatusCode.NoContent, await Upload(a, 0, 40));
        Assert.Equal(HttpStatusCode.BadRequest, (await a.C.PostAsJsonAsync("/groups", new { name = "" })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await a.C.PostAsync($"/groups/{a.Group}/leave?deleteGroup=true", null)).StatusCode);
        Assert.False(await db.Activities.AnyAsync(x => x.UserId == me));

        var r = await a.C.PostAsJsonAsync("/groups", new { name = "Yeni" });
        Assert.Equal(HttpStatusCode.TooManyRequests, r.StatusCode);
        Assert.Contains("Günlük", await r.Content.ReadAsStringAsync());
        Assert.Equal(HttpStatusCode.OK, (await a.C.GetAsync("/groups")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await b.C.PostAsJsonAsync("/groups", new { name = "Yeni" })).StatusCode);

        // Dünün sayısı bugünü etkilemez, açılışta silinir.
        var yesterday = DateOnly.FromDateTime(DateTime.UtcNow).AddDays(-1);
        await db.DailyWrites.Where(x => x.UserId == me).ExecuteUpdateAsync(s => s.SetProperty(x => x.Day, yesterday));
        Assert.Equal(HttpStatusCode.OK, (await a.C.PostAsJsonAsync("/groups", new { name = "Yeni" })).StatusCode);
        await Limits.DeleteOldCounts(db);
        Assert.Equal(1, await db.DailyWrites.Where(x => x.UserId == me).Select(x => x.Count).SingleAsync());
    }

    [Fact]
    public async Task Auth_limit_uses_the_configured_ip_header()
    {
        async Task<HttpStatusCode> Login(string ip)
        {
            var c = f.CreateClient();
            c.DefaultRequestHeaders.Add("X-Test-Ip", ip);
            return (await c.PostAsJsonAsync("/auth/login", new { email = $"{Guid.NewGuid():N}@ornek.com", password = "Herhangi-1" })).StatusCode;
        }
        for (var i = 0; i < 20; i++) Assert.Equal(HttpStatusCode.Unauthorized, await Login($"2001:db8:1:1::{i + 1:x}")); // aynı /64
        Assert.Equal(HttpStatusCode.TooManyRequests, await Login("2001:db8:1:1:ffff::9"));
        Assert.Equal(HttpStatusCode.Unauthorized, await Login("2001:db8:1:2::1"));
    }

    [Fact]
    public async Task Attacker_cannot_lock_the_owner_out()
    {
        var email = $"{Guid.NewGuid():N}@ornek.com";
        async Task<HttpStatusCode> Login(string ip, string password)
        {
            var c = f.CreateClient();
            c.DefaultRequestHeaders.Add("X-Test-Ip", ip);
            return (await c.PostAsJsonAsync("/auth/login", new { email, password })).StatusCode;
        }
        var owner = f.CreateClient();
        owner.DefaultRequestHeaders.Add("X-Test-Ip", "10.9.0.1");
        Assert.Equal(HttpStatusCode.OK, (await owner.PostAsJsonAsync("/auth/register", new { email, password = "Guclu-Sifre-2026", name = "Ali" })).StatusCode);

        // Tek bağlantıdan 5 hata yalnız o bağlantıyı bekletir; sahibi başka bir yerden de girebilir.
        for (var i = 0; i < 5; i++) Assert.Equal(HttpStatusCode.Unauthorized, await Login("10.9.0.2", "Yanlis-Sifre-9"));
        Assert.Equal(HttpStatusCode.TooManyRequests, await Login("10.9.0.2", "Guclu-Sifre-2026"));
        Assert.Equal(HttpStatusCode.OK, await Login("10.9.0.3", "Guclu-Sifre-2026"));

        // Çok sayıda bağlantıdan gelen saldırı: tanınmayan bağlantı bekler, sahibinin önceden girdiği bağlantı beklemez.
        for (var ip = 10; ip < 15; ip++) for (var i = 0; i < 4; i++) Assert.Equal(HttpStatusCode.Unauthorized, await Login($"10.9.0.{ip}", "Yanlis-Sifre-9"));
        Assert.Equal(HttpStatusCode.TooManyRequests, await Login("10.9.0.99", "Guclu-Sifre-2026"));
        Assert.Equal(HttpStatusCode.OK, await Login("10.9.0.1", "Guclu-Sifre-2026"));
    }

    [Fact]
    public async Task Unknown_email_waits_like_a_registered_one()
    {
        var c = f.CreateClient();
        c.DefaultRequestHeaders.Add("X-Test-Ip", "10.9.1.1");
        var body = new { email = $"{Guid.NewGuid():N}@ornek.com", password = "Yanlis-Sifre-9" };
        for (var i = 0; i < 5; i++) Assert.Equal(HttpStatusCode.Unauthorized, (await c.PostAsJsonAsync("/auth/login", body)).StatusCode);
        Assert.Equal(HttpStatusCode.TooManyRequests, (await c.PostAsJsonAsync("/auth/login", body)).StatusCode);
    }

    [Theory]
    [InlineData(4, 0)]
    [InlineData(5, 1)]
    [InlineData(6, 2)]
    [InlineData(8, 8)]
    [InlineData(9, 15)]
    [InlineData(5000, 15)]
    public void Wait_doubles_up_to_fifteen_minutes(int fails, int minutes) => Assert.Equal(minutes, LoginGuard.Delay(fails, LoginGuard.PerIp).TotalMinutes);
}

public class DemoFactory : Factory
{
    protected override bool DemoEnabled => true;
}

public class DemoTests(DemoFactory f) : IClassFixture<DemoFactory>
{
    async Task<HttpClient> Demo()
    {
        var c = f.CreateClient();
        var r = await c.PostAsync("/auth/demo", null);
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        var token = (await r.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("token").GetString();
        c.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return c;
    }

    static async Task<string> OnlyGroup(HttpClient c)
    {
        var g = Assert.Single((await c.GetFromJsonAsync<JsonElement>("/groups")).EnumerateArray());
        Assert.Equal("Demo Ev", g.GetProperty("name").GetString());
        return g.GetProperty("id").GetString()!;
    }

    [Fact]
    public async Task Each_demo_visitor_gets_a_private_sample_group()
    {
        var (a, b) = (await Demo(), await Demo());
        var (ga, gb) = (await OnlyGroup(a), await OnlyGroup(b));
        Assert.NotEqual(ga, gb);
        Assert.Equal(HttpStatusCode.Forbidden, (await b.GetAsync($"/groups/{ga}")).StatusCode);
        var data = await a.GetFromJsonAsync<JsonElement>($"/groups/{ga}");
        Assert.Equal(3, data.GetProperty("people").GetArrayLength());
        Assert.Equal(22, data.GetProperty("expenses").GetArrayLength()); // 4 yakın + 18 geçmiş aylardan
        Assert.Equal(HttpStatusCode.Forbidden, (await a.PostAsJsonAsync("/groups/join", new { code = "ABCD123456" })).StatusCode);
    }

    [Fact]
    public async Task Old_demos_are_deleted_but_real_accounts_stay()
    {
        var (old, shared, fresh) = (await Demo(), await Demo(), await Demo());
        var (gOld, gShared, gFresh) = (Guid.Parse(await OnlyGroup(old)), Guid.Parse(await OnlyGroup(shared)), Guid.Parse(await OnlyGroup(fresh)));
        // Adı demo hesabına benzeyen gerçek kullanıcı, demo grubuna davetle girer: ne kendisi ne grup silinmeli.
        var real = f.CreateClient();
        var realEmail = $"demo-20200101000000-{Guid.NewGuid():N}@ornek.com";
        var reg = await real.PostAsJsonAsync("/auth/register", new { email = realEmail, password = "Guclu-Sifre-2026", name = "Ali" });
        real.DefaultRequestHeaders.Authorization = new("Bearer", (await reg.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("token").GetString());
        var code = (await (await shared.PostAsync($"/groups/{gShared}/invite", null)).Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString();
        Assert.True((await real.PostAsJsonAsync("/groups/join", new { code })).IsSuccessStatusCode);

        using var scope = f.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDb>();
        foreach (var g in new[] { gOld, gShared })
        {
            foreach (var demo in await db.Users.Where(u => !u.Email.Contains("@") && db.Members.Any(m => m.GroupId == g && m.UserId == u.Id)).ToListAsync())
                demo.Email = OrtakHesap.Api.Demo.NewEmail(DateTime.UtcNow.AddDays(-2));
        }
        await db.SaveChangesAsync();
        await Demo(); // temizlik yeni demo açılırken çalışır

        var left = await db.Groups.Select(g => g.Id).ToListAsync();
        Assert.DoesNotContain(gOld, left);
        Assert.Contains(gShared, left);
        // Kalan grubun demo hesabı artık demo yeri tutmaz ve oturumu kapanır.
        Assert.True(await db.Users.AnyAsync(u => u.Email.StartsWith("eski-") && db.Members.Any(m => m.GroupId == gShared && m.UserId == u.Id)));
        Assert.Equal(HttpStatusCode.Unauthorized, (await shared.GetAsync("/groups")).StatusCode);
        Assert.Contains(gFresh, left);
        Assert.True(await db.Users.AnyAsync(u => u.Email == realEmail));
        Assert.Equal(HttpStatusCode.Unauthorized, (await old.GetAsync("/groups")).StatusCode);
    }
}

public class RateLimitTests(LowLimitFactory f) : IClassFixture<LowLimitFactory>
{
    [Fact]
    public async Task Auth_endpoints_are_rate_limited_per_ip()
    {
        var c = f.CreateClient();
        for (var i = 0; i < 3; i++)
            Assert.Equal(HttpStatusCode.Unauthorized, (await c.PostAsJsonAsync("/auth/login", new { email = "yok@ornek.com", password = "Herhangi-1" })).StatusCode);
        var r = await c.PostAsJsonAsync("/auth/login", new { email = "yok@ornek.com", password = "Herhangi-1" });
        Assert.Equal(HttpStatusCode.TooManyRequests, r.StatusCode);
        Assert.Contains("Çok fazla deneme", await r.Content.ReadAsStringAsync());
    }
}

public class ApiTests(Factory f) : IClassFixture<Factory>
{
    const string Pw = "Guclu-Sifre-2026";

    async Task<HttpClient> User(string name = "Ali")
    {
        var c = f.CreateClient();
        var r = await c.PostAsJsonAsync("/auth/register", new { email = $"{Guid.NewGuid():N}@ornek.com", password = Pw, name });
        r.EnsureSuccessStatusCode();
        var token = (await r.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("token").GetString();
        c.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return c;
    }

    static async Task<JsonElement> Json(HttpResponseMessage r)
    {
        Assert.True(r.IsSuccessStatusCode, $"{(int)r.StatusCode} {await r.Content.ReadAsStringAsync()}");
        return await r.Content.ReadFromJsonAsync<JsonElement>();
    }

    static async Task<string> NewGroup(HttpClient c) => (await Json(await c.PostAsJsonAsync("/groups", new { name = "Ev" }))).GetProperty("id").GetString()!;
    static async Task<JsonElement> Group(HttpClient c, string g) => await Json(await c.GetAsync($"/groups/{g}"));
    static async Task<string> AddPerson(HttpClient c, string g, string name) =>
        (await Json(await c.PostAsJsonAsync($"/groups/{g}/people", new { name }))).GetProperty("id").GetString()!;
    static string FirstPerson(JsonElement group) => group.GetProperty("people")[0].GetProperty("id").GetString()!;

    static Task<HttpResponseMessage> AddExpense(HttpClient c, string g, string payer, string[] parts, long amount = 10000) =>
        c.PostAsJsonAsync($"/groups/{g}/expenses", new
        {
            title = "Market", amountCents = amount, payerId = payer, participantIds = parts, kind = "expense", method = "card", category = "market",
        });

    [Fact]
    public async Task Register_login_me()
    {
        var c = f.CreateClient();
        var email = $"{Guid.NewGuid():N}@ornek.com";
        Assert.Equal(HttpStatusCode.OK, (await c.PostAsJsonAsync("/auth/register", new { email, password = Pw, name = "Ayşe" })).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await c.PostAsJsonAsync("/auth/register", new { email = email.ToUpperInvariant(), password = Pw, name = "X" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await c.PostAsJsonAsync("/auth/register", new { email = "eposta-degil", password = Pw, name = "X" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await c.PostAsJsonAsync("/auth/register", new { email = "a@b.com", password = "Gucl-1", name = "X" })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await c.PostAsJsonAsync("/auth/login", new { email, password = "yanlis-sifre" })).StatusCode);

        var token = (await Json(await c.PostAsJsonAsync("/auth/login", new { email, password = Pw }))).GetProperty("token").GetString();
        Assert.Equal(HttpStatusCode.Unauthorized, (await c.GetAsync("/me")).StatusCode);
        c.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        var me = await Json(await c.GetAsync("/me"));
        Assert.Equal(email, me.GetProperty("email").GetString());
        Assert.Equal("Ayşe", me.GetProperty("name").GetString());
    }

    [Fact]
    public async Task Other_groups_data_is_denied()
    {
        var a = await User("A");
        var b = await User("B");
        var g = await NewGroup(a);
        var payer = FirstPerson(await Group(a, g));
        var e = (await Json(await AddExpense(a, g, payer, [payer]))).GetProperty("id").GetString();

        Assert.Equal(HttpStatusCode.Forbidden, (await b.GetAsync($"/groups/{g}")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await AddExpense(b, g, payer, [payer])).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await b.PostAsJsonAsync($"/groups/{g}/people", new { name = "X" })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await b.DeleteAsync($"/groups/{g}/expenses/{e}")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await b.PostAsync($"/groups/{g}/invite", null)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await b.GetAsync($"/groups/{g}/expenses/{e}/receipt")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await f.CreateClient().GetAsync($"/groups/{g}")).StatusCode);
        Assert.Empty((await Json(await b.GetAsync("/groups"))).EnumerateArray());

        // B kendi grubunun yolundan A'nın harcamasını silemez.
        var bg = await NewGroup(b);
        Assert.Equal(HttpStatusCode.NotFound, (await b.DeleteAsync($"/groups/{bg}/expenses/{e}")).StatusCode);
        Assert.Single((await Group(a, g)).GetProperty("expenses").EnumerateArray());
    }

    [Fact]
    public async Task Join_with_invite_code()
    {
        var a = await User("A");
        var b = await User("B");
        var g = await NewGroup(a);
        var code = (await Json(await a.PostAsync($"/groups/{g}/invite", null))).GetProperty("code").GetString()!;
        Assert.Equal(10, code.Length);
        Assert.Equal(code, (await Json(await a.PostAsync($"/groups/{g}/invite", null))).GetProperty("code").GetString());
        Assert.Equal(HttpStatusCode.NotFound, (await b.PostAsJsonAsync("/groups/join", new { code = "YANLISKOD1" })).StatusCode);

        var joined = await Json(await b.PostAsJsonAsync("/groups/join", new { code = code.ToLowerInvariant() }));
        Assert.Equal(g, joined.GetProperty("id").GetString());
        await Json(await b.PostAsJsonAsync("/groups/join", new { code })); // ikinci kez katılmak kişi çoğaltmaz

        var people = (await Group(b, g)).GetProperty("people").EnumerateArray().Select(p => p.GetProperty("name").GetString()).ToList();
        Assert.Equal(["A", "B"], people);

        // A'nın eklediği harcamayı B görür.
        var ids = (await Group(a, g)).GetProperty("people").EnumerateArray().Select(p => p.GetProperty("id").GetString()!).ToArray();
        await Json(await AddExpense(a, g, ids[0], ids, 10001));
        var seen = (await Group(b, g)).GetProperty("expenses")[0];
        Assert.Equal(10001, seen.GetProperty("amountCents").GetInt64());
        Assert.Equal(ids, seen.GetProperty("participantIds").EnumerateArray().Select(x => x.GetString()!).ToArray());
    }

    static async Task<string> Invite(HttpClient c, string g) => (await Json(await c.PostAsync($"/groups/{g}/invite", null))).GetProperty("code").GetString()!;
    static JsonElement[] People(JsonElement group) => group.GetProperty("people").EnumerateArray().ToArray();
    static string Id(JsonElement x) => x.GetProperty("id").GetString()!;

    [Fact]
    public async Task Joining_friend_can_take_over_the_person_added_by_name()
    {
        var a = await User("Ali");
        var g = await NewGroup(a);
        var ali = FirstPerson(await Group(a, g));
        var (ayse, cem) = (await AddPerson(a, g, "Ayşe"), await AddPerson(a, g, "Cem"));
        await Json(await AddExpense(a, g, ali, [ali, ayse]));
        var code = await Invite(a, g);

        var b = await User("Ayşe Y.");
        Assert.Equal(HttpStatusCode.NotFound, (await b.PostAsJsonAsync("/groups/join/people", new { code = "YANLISKOD1" })).StatusCode);
        var list = await Json(await b.PostAsJsonAsync("/groups/join/people", new { code }));
        Assert.Equal([ayse, cem], list.EnumerateArray().Select(Id));
        Assert.Equal(HttpStatusCode.Conflict, (await b.PostAsJsonAsync("/groups/join", new { code, personId = ali })).StatusCode); // hesabı olan kişi alınamaz
        Assert.Equal(HttpStatusCode.Forbidden, (await b.GetAsync($"/groups/{g}")).StatusCode); // reddedilen katılma üyelik açmaz
        await Json(await b.PostAsJsonAsync("/groups/join", new { code, personId = ayse }));
        var group = await Group(b, g);
        Assert.Equal(3, People(group).Length); // ikinci Ayşe açılmadı
        Assert.NotNull(People(group).Single(p => Id(p) == ayse).GetProperty("userId").GetString());

        // Yanlışlıkla yeni kişi açarak katılan, kaydı yokken sonradan sahiplenebilir; aynı kişiyi ikinci biri alamaz.
        var c = await User("Cem Z.");
        await Json(await c.PostAsJsonAsync("/groups/join", new { code }));
        Assert.Equal(HttpStatusCode.Conflict, (await c.PostAsync($"/groups/{g}/people/{ayse}/claim", null)).StatusCode);
        Assert.Equal(4, People(await Group(c, g)).Length); // başarısız deneme kendi kişisini silmedi
        Assert.Equal(HttpStatusCode.NoContent, (await c.PostAsync($"/groups/{g}/people/{cem}/claim", null)).StatusCode);
        Assert.Equal(3, People(await Group(c, g)).Length);
    }

    [Fact]
    public async Task Wrong_person_chosen_while_joining_can_be_undone()
    {
        var (a, cem, ayse, other) = (await User("Ali"), await User("Cem"), await User("Ayşe Y."), await User("Dora"));
        var g = await NewGroup(a);
        var ali = FirstPerson(await Group(a, g));
        var old = await AddPerson(a, g, "Ayşe");
        await Json(await AddExpense(a, g, ali, [ali, old]));
        var code = await Invite(a, g);
        await Json(await cem.PostAsJsonAsync("/groups/join", new { code, personId = old })); // yanlış ad
        await Json(await other.PostAsJsonAsync("/groups/join", new { code }));
        Assert.Equal(HttpStatusCode.Forbidden, (await other.PostAsync($"/groups/{g}/people/{old}/unlink", null)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await cem.PostAsync($"/groups/{g}/people/{ali}/unlink", null)).StatusCode);

        var twice = await Task.WhenAll(cem.PostAsync($"/groups/{g}/people/{old}/unlink", null), cem.PostAsync($"/groups/{g}/people/{old}/unlink", null));
        Assert.Single(twice, r => r.StatusCode == HttpStatusCode.NoContent);
        var people = People(await Group(cem, g));
        Assert.Equal(["Ali", "Ayşe", "Dora", "Cem"], people.Select(p => p.GetProperty("name").GetString()));
        Assert.Equal(JsonValueKind.Null, people[1].GetProperty("userId").ValueKind); // Ayşe borcuyla birlikte yine sahipsiz

        // Kuran da düzeltebilir; gerçek Ayşe artık adını alır.
        Assert.Equal(HttpStatusCode.NoContent, (await cem.PostAsync($"/groups/{g}/people/{old}/claim", null)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await a.PostAsync($"/groups/{g}/people/{old}/unlink", null)).StatusCode);
        await Json(await ayse.PostAsJsonAsync("/groups/join", new { code, personId = old }));
        Assert.Equal(5 - 1, People(await Group(a, g)).Length);
    }

    [Fact]
    public async Task Person_without_account_can_be_marked_as_left()
    {
        var (a, b) = (await User("Ali"), await User("Bora"));
        var g = await NewGroup(a);
        var ali = FirstPerson(await Group(a, g));
        var can = await AddPerson(a, g, "Can");
        await Json(await AddExpense(a, g, ali, [ali, can]));
        async Task<bool> Active(string id) => People(await Group(a, g)).Single(p => p.GetProperty("id").GetString() == id).GetProperty("active").GetBoolean();

        Assert.Equal(HttpStatusCode.Conflict, (await a.PostAsJsonAsync($"/groups/{g}/people/{ali}/left", new { left = true })).StatusCode);
        Assert.False((await b.PostAsJsonAsync($"/groups/{g}/people/{can}/left", new { left = true })).IsSuccessStatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await a.PostAsJsonAsync($"/groups/{g}/people/{can}/left", new { left = true })).StatusCode);
        Assert.False(await Active(can));
        Assert.Equal(HttpStatusCode.NoContent, (await a.PostAsJsonAsync($"/groups/{g}/people/{can}/left", new { left = false })).StatusCode);
        Assert.True(await Active(can));

        // Ayrılmış üyenin adı hesabından ayrılınca, hesabını silen de: yeni harcamada seçili gelmez.
        await Json(await b.PostAsJsonAsync("/groups/join", new { code = await Invite(a, g), personId = can }));
        await b.PostAsync($"/groups/{g}/leave", null);
        Assert.Equal(HttpStatusCode.NoContent, (await a.PostAsync($"/groups/{g}/people/{can}/unlink", null)).StatusCode);
        Assert.False(await Active(can));
        await a.PostAsJsonAsync($"/groups/{g}/people/{can}/left", new { left = false });
        await Json(await b.PostAsJsonAsync("/groups/join", new { code = await Invite(a, g), personId = can }));
        Assert.True(await Active(can));
        Assert.Equal(HttpStatusCode.NoContent, (await b.PostAsJsonAsync("/me/delete", new { password = Pw })).StatusCode);
        Assert.False(await Active(can));
    }

    [Fact]
    public async Task Email_can_be_corrected_with_password()
    {
        var (a, email) = await UserWithEmail();
        var (_, taken) = await UserWithEmail();
        var next = $"{Guid.NewGuid():N}@ornek.com";
        Assert.Equal(HttpStatusCode.BadRequest, (await a.PostAsJsonAsync("/me/email", new { email = next, password = "yanlis-sifre-1" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await a.PostAsJsonAsync("/me/email", new { email = "bozuk", password = Pw })).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await a.PostAsJsonAsync("/me/email", new { email = taken, password = Pw })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await a.PostAsJsonAsync("/me/email", new { email = next.ToUpperInvariant(), password = Pw })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await f.CreateClient().PostAsJsonAsync("/auth/login", new { email, password = Pw })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await f.CreateClient().PostAsJsonAsync("/auth/login", new { email = next, password = Pw })).StatusCode);
    }

    [Fact]
    public async Task Claiming_merges_the_records_of_both_persons()
    {
        var (a, b) = (await User("Ali"), await User("Ayşe Y."));
        var g = await NewGroup(a);
        var ali = FirstPerson(await Group(a, g));
        var old = await AddPerson(a, g, "Ayşe");
        await Json(await b.PostAsJsonAsync("/groups/join", new { code = await Invite(a, g) }));
        var mine = People(await Group(b, g)).Select(Id).Single(x => x != ali && x != old);
        Task<HttpResponseMessage> Add(string kind, string payer, string[] who, long cents, long[]? shares = null) => a.PostAsJsonAsync($"/groups/{g}/expenses",
            new { title = kind, amountCents = cents, payerId = payer, participantIds = who, kind, method = "cash", category = "other", shares });
        var equal = Id(await Json(await Add("expense", ali, [ali, old, mine], 10001)));      // 3334 + 3334 + 3333
        var byAmount = Id(await Json(await Add("expense", old, [mine, ali, old], 600, [100, 200, 300])));
        var onlyMine = Id(await Json(await Add("expense", mine, [ali, mine], 5000)));
        await Json(await Add("settlement", mine, [old], 700)); // kendi kendine ödeme olur: silinir
        var paid = Id(await Json(await Add("settlement", mine, [ali], 900)));

        Assert.Equal(HttpStatusCode.NoContent, (await b.PostAsync($"/groups/{g}/people/{old}/claim", null)).StatusCode);

        var group = await Group(b, g);
        Assert.Equal([ali, old], People(group).Select(Id));
        var e = group.GetProperty("expenses").EnumerateArray().ToDictionary(Id);
        Assert.Equal(4, e.Count);
        string[] Who(string id) => e[id].GetProperty("participantIds").EnumerateArray().Select(x => x.GetString()!).ToArray();
        long[] Shares(string id) => e[id].GetProperty("shares").EnumerateArray().Select(x => x.GetInt64()).ToArray();
        string Payer(string id) => e[id].GetProperty("payerId").GetString()!;
        Assert.Equal([ali, old], Who(equal));
        Assert.Equal([3334, 6667], Shares(equal));
        Assert.Equal([ali, old], Who(byAmount));
        Assert.Equal([200, 400], Shares(byAmount));
        Assert.Equal((old, JsonValueKind.Null), (Payer(onlyMine), e[onlyMine].GetProperty("shares").ValueKind)); // tek Ayşe vardı, eşit kalır
        Assert.Equal([ali, old], Who(onlyMine));
        Assert.Equal((old, 1), (Payer(paid), e[paid].GetProperty("version").GetInt32()));
    }

    [Fact]
    public async Task Only_the_founder_can_remove_a_member()
    {
        var (a, b, c) = (await User("Ali"), await User("Bora"), await User("Cem"));
        var g = await NewGroup(a);
        var code = await Invite(a, g);
        foreach (var x in new[] { b, c }) await Json(await x.PostAsJsonAsync("/groups/join", new { code }));
        var people = People(await Group(a, g)).ToDictionary(p => p.GetProperty("name").GetString()!, Id);
        await Json(await AddExpense(b, g, people["Bora"], [people["Ali"], people["Bora"]]));

        Assert.Equal(HttpStatusCode.Forbidden, (await b.PostAsync($"/groups/{g}/people/{people["Cem"]}/remove", null)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await a.PostAsync($"/groups/{g}/people/{people["Ali"]}/remove", null)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await a.PostAsync($"/groups/{g}/people/{people["Bora"]}/remove", null)).StatusCode);

        Assert.Equal(HttpStatusCode.Forbidden, (await b.GetAsync($"/groups/{g}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await b.PostAsJsonAsync("/groups/join", new { code })).StatusCode); // eski kod iptal
        var group = await Group(a, g);
        Assert.Equal(1, group.GetProperty("expenses").GetArrayLength());
        Assert.Equal([true, false, true], People(group).Select(p => p.GetProperty("active").GetBoolean()));

        // Kurucu ayrılınca yöneticilik en eski üyeye geçer; ayrılan ve kaydı olmayan kişi silinebilir.
        await a.PostAsync($"/groups/{g}/leave", null);
        Assert.Equal(People(group)[2].GetProperty("userId").GetString(), (await Group(c, g)).GetProperty("ownerId").GetString());
        // Dönünce geri almaz.
        await Json(await a.PostAsJsonAsync("/groups/join", new { code = await Invite(c, g) }));
        Assert.Equal(People(group)[2].GetProperty("userId").GetString(), (await Group(c, g)).GetProperty("ownerId").GetString());
        Assert.Equal(HttpStatusCode.Forbidden, (await a.PostAsync($"/groups/{g}/people/{people["Cem"]}/remove", null)).StatusCode);
        await a.PostAsync($"/groups/{g}/leave", null);
        Assert.Equal(HttpStatusCode.Conflict, (await c.DeleteAsync($"/groups/{g}/people/{people["Cem"]}")).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await c.DeleteAsync($"/groups/{g}/people/{people["Ali"]}")).StatusCode); // harcaması var
    }

    [Fact]
    public async Task Unchanged_group_is_not_sent_again()
    {
        var a = await User();
        var g = await NewGroup(a);
        async Task<string> Tag() => (await Group(a, g)).GetProperty("tag").GetString()!;
        async Task<HttpStatusCode> Since(string tag) => (await a.GetAsync($"/groups/{g}?since={Uri.EscapeDataString(tag)}")).StatusCode;

        var tag = await Tag();
        Assert.Equal(HttpStatusCode.NoContent, await Since(tag));
        var me = FirstPerson(await Group(a, g));
        var e = Id(await Json(await AddExpense(a, g, me, [me])));
        Assert.Equal(HttpStatusCode.OK, await Since(tag));
        tag = await Tag();
        var image = new ByteArrayContent(Images.Jpeg());
        image.Headers.ContentType = new("image/jpeg");
        Assert.Equal(HttpStatusCode.NoContent, (await a.PutAsync($"/groups/{g}/expenses/{e}/receipt", image)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, await Since(tag)); // ilk fiş geçmişe yazılmaz ama değişikliktir
        tag = await Tag();
        await a.DeleteAsync($"/groups/{g}/expenses/{e}");
        Assert.Equal(HttpStatusCode.OK, await Since(tag));
    }

    [Fact]
    public async Task Session_can_be_renewed_only_while_valid()
    {
        var a = await User();
        var fresh = (await Json(await a.PostAsync("/auth/renew", null))).GetProperty("token").GetString();
        var c = f.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await c.PostAsync("/auth/renew", null)).StatusCode);
        c.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", fresh);
        Assert.Equal(HttpStatusCode.OK, (await c.GetAsync("/me")).StatusCode);
    }

    [Fact]
    public async Task Expense_validation()
    {
        var a = await User();
        var g = await NewGroup(a);
        var payer = FirstPerson(await Group(a, g));
        var other = FirstPerson(await Group(a, await NewGroup(a)));

        Assert.Equal(HttpStatusCode.BadRequest, (await AddExpense(a, g, payer, [payer], 0)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await AddExpense(a, g, payer, [payer], -5)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await AddExpense(a, g, payer, [])).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await AddExpense(a, g, payer, [payer, payer])).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await AddExpense(a, g, payer, [other])).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await AddExpense(a, g, other, [payer])).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await a.PostAsJsonAsync($"/groups/{g}/expenses", new
        {
            title = "X", amountCents = 100, payerId = payer, participantIds = new[] { payer }, kind = "hediye", method = "card", category = "market",
        })).StatusCode);
        Assert.Empty((await Group(a, g)).GetProperty("expenses").EnumerateArray());
        Assert.Equal(HttpStatusCode.OK, (await AddExpense(a, g, payer, [payer])).StatusCode);
    }

    [Fact]
    public async Task Person_used_in_expense_cannot_be_deleted()
    {
        var a = await User();
        var g = await NewGroup(a);
        var me = FirstPerson(await Group(a, g));
        var veli = await AddPerson(a, g, "Veli");
        var free = await AddPerson(a, g, "Boşta");
        Assert.Equal(HttpStatusCode.Conflict, (await a.PostAsJsonAsync($"/groups/{g}/people", new { name = "VELİ" })).StatusCode);
        await Json(await AddExpense(a, g, me, [me, veli]));

        Assert.Equal(HttpStatusCode.Conflict, (await a.DeleteAsync($"/groups/{g}/people/{veli}")).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await a.DeleteAsync($"/groups/{g}/people/{me}")).StatusCode); // grup üyesi
        Assert.Equal(HttpStatusCode.NoContent, (await a.DeleteAsync($"/groups/{g}/people/{free}")).StatusCode);
        Assert.Equal(2, (await Group(a, g)).GetProperty("people").GetArrayLength());
    }

    [Fact]
    public async Task Activity_log_records_changes_and_is_members_only()
    {
        var a = await User("Ayşe");
        var g = await NewGroup(a);
        var me = FirstPerson(await Group(a, g));
        var veli = await AddPerson(a, g, "Veli");
        var e = (await Json(await AddExpense(a, g, me, [me, veli], 12345))).GetProperty("id").GetString();
        Assert.Equal(HttpStatusCode.NoContent, (await a.DeleteAsync($"/groups/{g}/expenses/{e}")).StatusCode);

        var log = (await Json(await a.GetAsync($"/groups/{g}/activity"))).EnumerateArray().ToList();
        Assert.Equal(["expense_deleted", "expense_added", "person_added", "group_created"], log.Select(x => x.GetProperty("kind").GetString()));
        Assert.Equal("Market", log[0].GetProperty("title").GetString()); // silinen kaydın adı ve tutarı geçmişte kalır
        Assert.Equal(12345, log[0].GetProperty("amountCents").GetInt64());
        Assert.Equal("Ayşe", log[0].GetProperty("actor").GetString());

        Assert.Equal(HttpStatusCode.Forbidden, (await (await User()).GetAsync($"/groups/{g}/activity")).StatusCode);
    }

    async Task<(HttpClient c, string email)> UserWithEmail(string name = "Ali")
    {
        var email = $"{Guid.NewGuid():N}@ornek.com";
        var c = f.CreateClient();
        var token = (await Json(await c.PostAsJsonAsync("/auth/register", new { email, password = Pw, name }))).GetProperty("token").GetString();
        c.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return (c, email);
    }

    [Fact]
    public async Task Health_is_public_and_checks_database()
    {
        var r = await f.CreateClient().GetAsync("/api/health");
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        Assert.Contains("ok", await r.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Activities_at_the_same_instant_are_neither_skipped_nor_repeated()
    {
        var a = await User();
        var g = await NewGroup(a);
        using (var scope = f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDb>();
            var (gid, at) = (Guid.Parse(g), DateTime.UtcNow.AddMinutes(-1));
            var uid = await db.Members.Where(m => m.GroupId == gid).Select(m => m.UserId).SingleAsync();
            for (var i = 0; i < 249; i++) db.Activities.Add(new Activity { GroupId = gid, UserId = uid, Kind = "person_added", At = at });
            await db.SaveChangesAsync();
        }
        var seen = new List<string>();
        for (var url = $"/groups/{g}/activity"; ;)
        {
            var page = (await Json(await a.GetAsync(url))).EnumerateArray().ToList();
            seen.AddRange(page.Select(x => x.GetProperty("id").GetString()!));
            if (page.Count < 100) break;
            url = $"/groups/{g}/activity?before={Uri.EscapeDataString(page[^1].GetProperty("at").GetString()!)}&beforeId={page[^1].GetProperty("id").GetString()}";
        }
        Assert.Equal(250, seen.Count);
        Assert.Equal(250, seen.Distinct().Count());
    }

    [Fact]
    public async Task Expenses_are_listed_by_month_and_only_the_changed_month_gets_a_new_hash()
    {
        var a = await User();
        var g = await NewGroup(a);
        var me = FirstPerson(await Group(a, g));
        var now = DateTime.UtcNow;
        string M(int back) => now.AddDays(-32 * back).ToString("yyyy-MM");
        for (var back = 0; back < 3; back++)
            for (var i = 0; i < 2; i++)
                await Json(await a.PostAsJsonAsync($"/groups/{g}/expenses", new { title = $"M{back}-{i}", amountCents = 100, payerId = me, participantIds = new[] { me }, kind = "expense", method = "card", category = "market", date = now.AddDays(-32 * back) }));
        async Task<JsonElement> Months() => await Json(await a.GetAsync($"/groups/{g}?byMonth=true"));
        static Dictionary<string, string> Hashes(JsonElement d) => d.GetProperty("months").EnumerateArray().ToDictionary(m => m.GetProperty("month").GetString()!, m => m.GetProperty("hash").GetString()!);

        var first = await Months();
        Assert.False(first.TryGetProperty("expenses", out _));
        Assert.Equal([M(0), M(1), M(2)], first.GetProperty("months").EnumerateArray().Select(m => m.GetProperty("month").GetString()));
        Assert.All(first.GetProperty("months").EnumerateArray(), m => Assert.Equal(2, m.GetProperty("count").GetInt32()));

        var old = await Json(await a.GetAsync($"/groups/{g}/expenses?months={M(1)}"));
        Assert.Equal(first.GetProperty("tag").GetString(), old.GetProperty("tag").GetString());
        Assert.All(old.GetProperty("expenses").EnumerateArray(), e => Assert.StartsWith("M1-", e.GetProperty("title").GetString()));
        var all = await Json(await a.GetAsync($"/groups/{g}/expenses?months={M(0)},{M(1)},{M(2)}"));
        Assert.Equal((await Group(a, g)).GetProperty("expenses").GetRawText(), all.GetProperty("expenses").GetRawText()); // bütün listeyle aynı

        // Orta aydaki bir kayıt düzenlenir, itiraz edilir, fişi eklenir: her seferinde yalnız o ayın özeti değişir.
        var id = old.GetProperty("expenses")[0].GetProperty("id").GetString();
        var receipt = new ByteArrayContent(Images.Jpeg());
        receipt.Headers.ContentType = new("image/jpeg");
        var before = Hashes(first);
        foreach (var change in new Func<Task<HttpResponseMessage>>[]
        {
            () => a.PutAsJsonAsync($"/groups/{g}/expenses/{id}", new { title = "M1-yeni", amountCents = 250, payerId = me, participantIds = new[] { me }, kind = "expense", method = "card", category = "market" }),
            () => a.PostAsJsonAsync($"/groups/{g}/expenses/{id}/dispute", new { note = "Yanlış" }),
            () => a.PutAsync($"/groups/{g}/expenses/{id}/receipt", receipt),
            () => a.DeleteAsync($"/groups/{g}/expenses/{id}"),
        })
        {
            Assert.Equal(HttpStatusCode.NoContent, (await change()).StatusCode);
            var after = Hashes(await Months());
            Assert.Equal([M(1)], after.Where(x => before[x.Key] != x.Value).Select(x => x.Key));
            before = after;
        }
        Assert.Equal(HttpStatusCode.BadRequest, (await a.GetAsync($"/groups/{g}/expenses?months=2026")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await a.GetAsync($"/groups/{g}/expenses")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await (await User("B")).GetAsync($"/groups/{g}/expenses?months={M(0)}")).StatusCode);
    }

    [Fact]
    public async Task Each_device_has_its_own_session_that_can_be_closed()
    {
        var (phone, email) = await UserWithEmail();
        async Task<HttpClient> SignIn(string agent)
        {
            var c = f.CreateClient();
            c.DefaultRequestHeaders.UserAgent.ParseAdd(agent);
            var token = (await Json(await c.PostAsJsonAsync("/auth/login", new { email, password = Pw }))).GetProperty("token").GetString();
            c.DefaultRequestHeaders.Authorization = new("Bearer", token);
            return c;
        }
        var laptop = await SignIn("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36");
        var tablet = await SignIn("okhttp/4.12.0");

        var list = (await Json(await laptop.GetAsync("/me/sessions"))).EnumerateArray().ToList();
        Assert.Equal(3, list.Count);
        Assert.Equal("Chrome · Windows", Assert.Single(list, s => s.GetProperty("current").GetBoolean()).GetProperty("device").GetString());
        var lost = list.Single(s => s.GetProperty("device").GetString() == "Telefon uygulaması · Android").GetProperty("id").GetString();

        // Başkasının oturumu kapatılamaz.
        Assert.Equal(HttpStatusCode.NotFound, (await (await User("B")).DeleteAsync($"/me/sessions/{lost}")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await laptop.DeleteAsync($"/me/sessions/{lost}")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await tablet.GetAsync("/me")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await tablet.PostAsync("/auth/renew", null)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await phone.GetAsync("/me")).StatusCode); // diğerleri açık kalır

        // Çıkış yapılan cihazın token'ı sunucuda da ölür.
        Assert.Equal(HttpStatusCode.NoContent, (await phone.PostAsync("/auth/logout", null)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await phone.GetAsync("/me")).StatusCode);

        var other = await SignIn("okhttp/4.12.0");
        Assert.Equal(HttpStatusCode.NoContent, (await laptop.DeleteAsync("/me/sessions")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await other.GetAsync("/me")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await laptop.GetAsync("/me")).StatusCode);
    }

    [Fact]
    public async Task Shared_device_gets_a_short_session_and_a_cookie_that_ends_with_the_browser()
    {
        var (_, email) = await UserWithEmail();
        var c = f.CreateClient();
        async Task<string> Cookie(bool shared) => (await c.PostAsJsonAsync("/api/auth/login", new { email, password = Pw, shared })).Headers.GetValues("Set-Cookie").Single();
        Assert.Contains("max-age=604800", await Cookie(false));
        Assert.DoesNotContain("max-age", await Cookie(true)); // c artık ortak oturumda (çerezle)
        Assert.DoesNotContain("max-age", (await c.PostAsync("/api/auth/renew", null)).Headers.GetValues("Set-Cookie").Single());
        Assert.DoesNotContain("max-age", (await c.PostAsJsonAsync("/api/me/password", new { current = Pw, @new = "Yeni-Sifre-2026" })).Headers.GetValues("Set-Cookie").Single());
        var session = Assert.Single((await Json(await c.GetAsync("/api/me/sessions"))).EnumerateArray());
        Assert.True(session.GetProperty("shared").GetBoolean());
    }

    [Fact]
    public async Task Deleted_account_can_take_its_name_out_of_the_group_too()
    {
        var (a, _) = await UserWithEmail("Ali");
        var b = await User("Bora");
        var g = await NewGroup(a);
        var code = (await Json(await a.PostAsync($"/groups/{g}/invite", null))).GetProperty("code").GetString();
        await b.PostAsJsonAsync("/groups/join", new { code });
        var ali = FirstPerson(await Group(a, g));
        var alisan = await AddPerson(a, g, "Alişan");
        await Json(await AddExpense(a, g, ali, [ali, alisan]));

        Assert.Equal(HttpStatusCode.NoContent, (await a.PostAsJsonAsync("/me/delete", new { password = Pw, removeName = true })).StatusCode);

        var after = await Group(b, g);
        Assert.Equal("Silinen üye", after.GetProperty("people").EnumerateArray().Single(p => p.GetProperty("id").GetString() == ali).GetProperty("name").GetString());
        Assert.Equal(1, after.GetProperty("expenses").GetArrayLength()); // defter bozulmadı
        var log = await (await b.GetAsync($"/groups/{g}/activity")).Content.ReadAsStringAsync();
        Assert.DoesNotMatch(@"\bAli\b", System.Text.RegularExpressions.Regex.Unescape(log));
        Assert.Contains("Alişan", System.Text.RegularExpressions.Regex.Unescape(log)); // benzer adlı başkası değişmez
    }

    [Fact]
    public async Task Last_member_leaving_deletes_the_group_only_after_being_asked()
    {
        var (a, b) = (await User("Ali"), await User("Bora"));
        var g = await NewGroup(a);
        var ali = FirstPerson(await Group(a, g));
        await AddPerson(a, g, "Hesapsız");
        await Json(await AddExpense(a, g, ali, [ali]));
        await Json(await b.PostAsJsonAsync("/groups/join", new { code = await Invite(a, g) }));

        Assert.Equal(HttpStatusCode.NoContent, (await b.PostAsync($"/groups/{g}/leave?deleteGroup=true", null)).StatusCode);
        Assert.Equal(1, (await Group(a, g)).GetProperty("expenses").GetArrayLength()); // başka üye varken istek grubu silmez
        Assert.Equal(HttpStatusCode.Conflict, (await a.PostAsync($"/groups/{g}/leave", null)).StatusCode); // eski uygulama sormadan silemez
        Assert.Equal(1, (await Group(a, g)).GetProperty("expenses").GetArrayLength());
        Assert.Equal(HttpStatusCode.NoContent, (await a.PostAsync($"/groups/{g}/leave?deleteGroup=true", null)).StatusCode);
        using var scope = f.Services.CreateScope();
        var (db, gid) = (scope.ServiceProvider.GetRequiredService<AppDb>(), Guid.Parse(g));
        Assert.False(await db.Groups.AnyAsync(x => x.Id == gid));
        Assert.False(await db.Expenses.AnyAsync(x => x.GroupId == gid));
    }

    [Fact]
    public async Task Last_two_members_leaving_together_do_not_orphan_the_group()
    {
        var (a, b) = (await User("Ali"), await User("Bora"));
        var g = await NewGroup(a);
        await Json(await b.PostAsJsonAsync("/groups/join", new { code = await Invite(a, g) }));
        await Task.WhenAll(a.PostAsync($"/groups/{g}/leave?deleteGroup=true", null), b.PostAsync($"/groups/{g}/leave?deleteGroup=true", null));
        using var scope = f.Services.CreateScope();
        Assert.False(await scope.ServiceProvider.GetRequiredService<AppDb>().Groups.AnyAsync(x => x.Id == Guid.Parse(g)));
    }

    [Fact]
    public async Task Orphaned_groups_are_cleaned_at_startup_unless_an_invite_still_opens_them()
    {
        using var own = new Factory();
        own.CreateClient().Dispose();
        var (dead, alive) = (new Group { Name = "Sahipsiz" }, new Group { Name = "Kodu duruyor" });
        using (var scope = own.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDb>();
            db.Groups.AddRange(dead, alive);
            db.Invites.Add(new InviteCode { Code = "DURANKOD22", GroupId = alive.Id, ExpiresAt = DateTime.UtcNow.AddDays(1) });
            await db.SaveChangesAsync();
        }
        using var again = own.WithWebHostBuilder(_ => { });
        using var after = again.Services.CreateScope();
        Assert.Equal(["Kodu duruyor"], await after.ServiceProvider.GetRequiredService<AppDb>().Groups.Select(x => x.Name).ToListAsync());
    }

    [Fact]
    public async Task Same_names_get_a_number_and_names_can_be_corrected()
    {
        var (a, b, c) = (await User("Mehmet"), await User("mehmet"), await User("Cem"));
        var g = await NewGroup(a);
        var code = await Invite(a, g);
        await Json(await b.PostAsJsonAsync("/groups/join", new { code }));
        await Json(await c.PostAsJsonAsync("/groups/join", new { code }));
        string[] Names(JsonElement x) => People(x).Select(p => p.GetProperty("name").GetString()!).ToArray();
        var group = await Group(a, g);
        Assert.Equal(["Mehmet", "mehmet (2)", "Cem"], Names(group));
        var ids = People(group).Select(Id).ToArray();
        Task<HttpResponseMessage> Rename(HttpClient who, string id, string name) => who.PutAsJsonAsync($"/groups/{g}/people/{id}", new { name });

        Assert.Equal(HttpStatusCode.Conflict, (await Rename(b, ids[1], "CEM")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await Rename(c, ids[1], "Başka")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Rename(b, ids[1], " ")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await Rename(b, ids[1], "Mehmet K")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await Rename(a, ids[2], "Cemal")).StatusCode); // grubu kuran
        var can = await AddPerson(a, g, "Cam");
        Assert.Equal(HttpStatusCode.NoContent, (await Rename(c, can, "Can")).StatusCode); // hesapsız kişi: her üye
        Assert.Equal(["Mehmet", "Mehmet K", "Cemal", "Can"], Names(await Group(a, g)));

        // Geçmişte de gruptaki adıyla görünür; aynı adı taşıyanlardan biri hesabını silince öbürünün adı kalır.
        await Json(await AddExpense(b, g, ids[0], [ids[0], ids[1]], 10002));
        Assert.Equal("Mehmet K", (await Json(await a.GetAsync($"/groups/{g}/activity")))[0].GetProperty("actor").GetString());
        Assert.Equal(HttpStatusCode.NoContent, (await b.PostAsJsonAsync("/me/delete", new { password = Pw, removeName = true })).StatusCode);
        var log = System.Text.RegularExpressions.Regex.Unescape(await (await a.GetAsync($"/groups/{g}/activity")).Content.ReadAsStringAsync());
        Assert.DoesNotContain("Mehmet K", log);
        Assert.DoesNotContain("mehmet (2)", log);
        Assert.Contains("Ödeyen: Mehmet", log);
        Assert.Contains("Paylar: Mehmet, Silinen üye", log);
    }

    [Fact]
    public async Task Group_has_a_person_limit()
    {
        var (a, b) = (await User("Ali"), await User("Bora"));
        var g = await NewGroup(a);
        for (var i = 1; i < 50; i++) await AddPerson(a, g, $"Kişi {i}");
        Assert.Equal(HttpStatusCode.Conflict, (await a.PostAsJsonAsync($"/groups/{g}/people", new { name = "Fazla" })).StatusCode);
        var code = await Invite(a, g);
        Assert.Equal(HttpStatusCode.Conflict, (await b.PostAsJsonAsync("/groups/join", new { code })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await b.GetAsync($"/groups/{g}")).StatusCode); // reddedilen katılma üyelik açmaz
        Assert.Equal(HttpStatusCode.Conflict, (await a.PostAsync($"/groups/{g}/people/{FirstPerson(await Group(a, g))}/unlink", null)).StatusCode);
        await Json(await b.PostAsJsonAsync("/groups/join", new { code, personId = Id(People(await Group(a, g))[1]) })); // yeni kişi açmadan katılınır
    }

    [Fact]
    public async Task Deleted_expense_does_not_come_back_when_the_add_is_retried()
    {
        var a = await User();
        var g = await NewGroup(a);
        var me = FirstPerson(await Group(a, g));
        var body = new { id = Guid.NewGuid(), title = "Market", amountCents = 100, payerId = me, participantIds = new[] { me }, kind = "expense", method = "card", category = "market" };
        await Json(await a.PostAsJsonAsync($"/groups/{g}/expenses", body));
        var deletes = await Task.WhenAll(a.DeleteAsync($"/groups/{g}/expenses/{body.id}"), a.DeleteAsync($"/groups/{g}/expenses/{body.id}"));
        Assert.All(deletes, r => Assert.Contains(r.StatusCode, new[] { HttpStatusCode.NoContent, HttpStatusCode.NotFound }));
        Assert.Equal(body.id.ToString(), Id(await Json(await a.PostAsJsonAsync($"/groups/{g}/expenses", body)))); // kuyruk "gönderildi" saysın
        Assert.Empty((await Group(a, g)).GetProperty("expenses").EnumerateArray());
    }

    [Fact]
    public async Task Group_without_members_is_deleted_with_the_last_account()
    {
        var (a, _) = await UserWithEmail("Ali");
        var g = await NewGroup(a);
        var me = FirstPerson(await Group(a, g));
        await Json(await AddExpense(a, g, me, [me]));
        Assert.Equal(HttpStatusCode.NoContent, (await a.PostAsJsonAsync("/me/delete", new { password = Pw })).StatusCode);
        using var scope = f.Services.CreateScope();
        var (db, gid) = (scope.ServiceProvider.GetRequiredService<AppDb>(), Guid.Parse(g));
        Assert.False(await db.Groups.AnyAsync(x => x.Id == gid));
        Assert.False(await db.Expenses.AnyAsync(x => x.GroupId == gid));
        Assert.False(await db.Activities.AnyAsync(x => x.GroupId == gid));
    }

    [Fact]
    public async Task Activity_is_filtered_by_type_and_person_and_shows_previous_values()
    {
        var a = await User();
        var g = await NewGroup(a);
        var other = (await Json(await a.PostAsJsonAsync($"/groups/{g}/people", new { name = "Can" }))).GetProperty("id").GetString();
        await a.PutAsJsonAsync($"/groups/{g}/budget", new { amountCents = 50000 });
        await a.PutAsJsonAsync($"/groups/{g}/budget", new { amountCents = 75000 });
        await a.PutAsJsonAsync($"/groups/{g}/people/{other}/limit", new { amountCents = 20000 });
        async Task<List<JsonElement>> Log(string q) => (await Json(await a.GetAsync($"/groups/{g}/activity?{q}"))).EnumerateArray().ToList();

        var edits = await Log("type=edited");
        Assert.Equal(["person_limit_set", "budget_set", "budget_set"], edits.Select(x => x.GetProperty("kind").GetString()));
        Assert.Equal("Limit: yok → 200,00\u00a0₺", edits[0].GetProperty("detail").GetString());
        Assert.Equal("Bütçe: 500,00\u00a0₺ → 750,00\u00a0₺", edits[1].GetProperty("detail").GetString());
        // Dört tür birlikte bütün geçmişi verir: hiçbir kayıt süzgeçlerin arasında kaybolmaz.
        var all = await Log("");
        Assert.Equal(all.Count, (await Log("type=added")).Count + edits.Count + (await Log("type=deleted")).Count + (await Log("type=other")).Count);
        Assert.Equal(all.Count, (await Log($"userId={all[0].GetProperty("userId").GetString()}")).Count);
        Assert.Empty(await Log($"userId={Guid.NewGuid()}"));
    }

    [Fact]
    public async Task Activity_is_paged_without_overlap()
    {
        var a = await User();
        var g = await NewGroup(a); // 1 kayıt: grup kuruldu
        for (var i = 0; i < 102; i++) await a.PutAsJsonAsync($"/groups/{g}", new { name = $"Ev {i}" });

        var first = (await Json(await a.GetAsync($"/groups/{g}/activity"))).EnumerateArray().ToList();
        Assert.Equal(100, first.Count);
        var before = Uri.EscapeDataString(first[^1].GetProperty("at").GetString()!);
        var second = (await Json(await a.GetAsync($"/groups/{g}/activity?before={before}"))).EnumerateArray().ToList();
        Assert.Equal(3, second.Count);
        Assert.Empty(first.Select(x => x.GetProperty("id").GetString()).Intersect(second.Select(x => x.GetProperty("id").GetString())));
        Assert.Equal("group_created", second[^1].GetProperty("kind").GetString());
    }

    [Fact]
    public async Task Expense_can_be_split_by_amounts()
    {
        var a = await User("Ayşe");
        var g = await NewGroup(a);
        var ayse = FirstPerson(await Group(a, g));
        var bora = (await Json(await a.PostAsJsonAsync($"/groups/{g}/people", new { name = "Bora" }))).GetProperty("id").GetString();
        object Req(long[]? shares) => new { title = "Kira", amountCents = 30000, payerId = ayse, participantIds = new[] { ayse, bora }, kind = "expense", method = "card", category = "bills", shares };

        Assert.Equal(HttpStatusCode.BadRequest, (await a.PostAsJsonAsync($"/groups/{g}/expenses", Req([20000, 5000]))).StatusCode); // toplam tutmuyor
        Assert.Equal(HttpStatusCode.BadRequest, (await a.PostAsJsonAsync($"/groups/{g}/expenses", Req([30000]))).StatusCode); // kişi sayısı tutmuyor
        Assert.Equal(HttpStatusCode.BadRequest, (await a.PostAsJsonAsync($"/groups/{g}/expenses", Req([40000, -10000]))).StatusCode); // eksi pay
        var id = (await Json(await a.PostAsJsonAsync($"/groups/{g}/expenses", Req([20000, 10000])))).GetProperty("id").GetString();
        var e = (await Group(a, g)).GetProperty("expenses")[0];
        Assert.Equal("[20000,10000]", e.GetProperty("shares").GetRawText());

        Assert.Equal(HttpStatusCode.NoContent, (await a.PutAsJsonAsync($"/groups/{g}/expenses/{id}", Req(null))).StatusCode); // eşit bölmeye dön
        Assert.Equal(JsonValueKind.Null, (await Group(a, g)).GetProperty("expenses")[0].GetProperty("shares").ValueKind);
    }

    [Fact]
    public async Task Export_csv_is_excel_friendly_and_injection_safe()
    {
        var a = await User("Ayşe");
        var g = await NewGroup(a);
        var me = FirstPerson(await Group(a, g));
        await a.PostAsJsonAsync($"/groups/{g}/expenses", new { title = "=HYPERLINK(\"x\");kötü", amountCents = 123456, payerId = me, participantIds = new[] { me }, kind = "expense", method = "card", category = "market" });

        var r = await a.GetAsync($"/groups/{g}/export.csv");
        Assert.Equal("text/csv", r.Content.Headers.ContentType?.MediaType);
        var bytes = await r.Content.ReadAsByteArrayAsync();
        Assert.Equal(new byte[] { 0xEF, 0xBB, 0xBF }, bytes[..3]); // Excel Türkçe karakterleri doğru okusun
        var lines = Encoding.UTF8.GetString(bytes[3..]).Split("\r\n");
        Assert.StartsWith("Tarih (UTC);Tür;Açıklama", lines[0]);
        Assert.Contains("\"'=HYPERLINK(\"\"x\"\");kötü\"", lines[1]); // formül çalışmaz, ';' hücreyi bölmez
        Assert.Contains(";1234,56;Ayşe;", lines[1]);
        Assert.Contains(";Kart;Market;", lines[1]); // kodlar değil Türkçe etiketler
        var ist = Encoding.UTF8.GetString((await (await a.GetAsync($"/groups/{g}/export.csv?tz=Europe/Istanbul")).Content.ReadAsByteArrayAsync())[3..]).Split("\r\n");
        Assert.StartsWith("Tarih (Europe/Istanbul);", ist[0]);
        Assert.NotEqual(lines[1][..16], ist[1][..16]); // saat UTC+3
        Assert.Equal(HttpStatusCode.Forbidden, (await (await User()).GetAsync($"/groups/{g}/export.csv")).StatusCode);
    }

    [Fact]
    public async Task Group_can_be_renamed_and_left()
    {
        var a = await User("Ayşe");
        var g = await NewGroup(a);
        var b = await User("Bora");
        var code = (await Json(await a.PostAsync($"/groups/{g}/invite", null))).GetProperty("code").GetString();
        await b.PostAsJsonAsync("/groups/join", new { code });

        Assert.Equal(HttpStatusCode.BadRequest, (await b.PutAsJsonAsync($"/groups/{g}", new { name = " " })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await b.PutAsJsonAsync($"/groups/{g}", new { name = "Yazlık" })).StatusCode);
        Assert.Equal("Yazlık", (await Group(a, g)).GetProperty("name").GetString());

        var bora = (await Group(b, g)).GetProperty("people").EnumerateArray().Single(p => p.GetProperty("name").GetString() == "Bora").GetProperty("id").GetString()!;
        await AddExpense(b, g, bora, [bora]);
        Assert.Equal(HttpStatusCode.NoContent, (await b.PostAsync($"/groups/{g}/leave", null)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await b.GetAsync($"/groups/{g}")).StatusCode);
        Assert.Equal(0, (await Json(await b.GetAsync("/groups"))).GetArrayLength());
        Assert.Equal(1, (await Group(a, g)).GetProperty("expenses").GetArrayLength()); // defter bozulmadı

        await b.PostAsJsonAsync("/groups/join", new { code }); // geri dönünce eski kişisine bağlanır
        Assert.Equal(1, (await Group(b, g)).GetProperty("people").EnumerateArray().Count(p => p.GetProperty("name").GetString() == "Bora"));
    }

    [Fact]
    public async Task Password_change_closes_other_sessions()
    {
        var (a, email) = await UserWithEmail();
        await Task.Delay(1100); // eski token önceki saniyede verilmiş olsun
        Assert.Equal(HttpStatusCode.BadRequest, (await a.PostAsJsonAsync("/me/password", new { current = "yanlis-sifre-1", @new = "Yeni-Sifre-2026" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await a.PostAsJsonAsync("/me/password", new { current = Pw, @new = "12345678" })).StatusCode);
        var r = await a.PostAsJsonAsync("/me/password", new { current = Pw, @new = "Yeni-Sifre-2026" });
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        var fresh = (await Json(r)).GetProperty("token").GetString();

        Assert.Equal(HttpStatusCode.Unauthorized, (await a.GetAsync("/me")).StatusCode); // eski oturum kapandı
        a.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", fresh);
        Assert.Equal(HttpStatusCode.OK, (await a.GetAsync("/me")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await f.CreateClient().PostAsJsonAsync("/auth/login", new { email, password = Pw })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await f.CreateClient().PostAsJsonAsync("/auth/login", new { email, password = "Yeni-Sifre-2026" })).StatusCode);
    }

    [Fact]
    public async Task Same_settlement_twice_is_saved_once_even_when_simultaneous()
    {
        var a = await User();
        var g = await NewGroup(a);
        var me = (await Group(a, g)).GetProperty("people")[0].GetProperty("id").GetString()!;
        var bora = (await Json(await a.PostAsJsonAsync($"/groups/{g}/people", new { name = "Bora" }))).GetProperty("id").GetString()!;
        Task<HttpResponseMessage> Pay(string from, string to, long cents, DateTime? date = null, bool? confirmed = null) => a.PostAsJsonAsync($"/groups/{g}/expenses",
            new { id = Guid.NewGuid(), title = "Ödeme", amountCents = cents, payerId = from, participantIds = new[] { to }, kind = "settlement", method = "transfer", category = "other", date, confirmed });

        var codes = (await Task.WhenAll(Enumerable.Range(0, 5).Select(_ => Pay(bora, me, 5000)))).Select(r => r.StatusCode).ToList();
        Assert.Single(codes, HttpStatusCode.OK);
        Assert.Equal(4, codes.Count(c => c == HttpStatusCode.Conflict));
        // Aynı veritabanına bağlı iki ayrı sunucuya aynı anda gelse de bir kez yazılır: kilit sunucuda değil veritabanındadır.
        using var second = f.WithWebHostBuilder(_ => { });
        var a2 = second.CreateClient();
        a2.DefaultRequestHeaders.Authorization = a.DefaultRequestHeaders.Authorization;
        var both = await Task.WhenAll(Enumerable.Range(0, 10).Select(i => (i % 2 == 0 ? a : a2).PostAsJsonAsync($"/groups/{g}/expenses",
            new { id = Guid.NewGuid(), title = "Ödeme", amountCents = 7000, payerId = bora, participantIds = new[] { me }, kind = "settlement", method = "transfer", category = "other" })));
        Assert.Single(both, r => r.StatusCode == HttpStatusCode.OK);
        Assert.Equal(9, both.Count(r => r.StatusCode == HttpStatusCode.Conflict));
        // Farklı tutar, ters yön ve eski tarihli aynı ödeme ayrı ödemelerdir.
        Assert.Equal(HttpStatusCode.OK, (await Pay(bora, me, 5001)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Pay(me, bora, 5000)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Pay(bora, me, 5000, DateTime.UtcNow.AddHours(-1))).StatusCode);
        Assert.Equal(5, (await Group(a, g)).GetProperty("expenses").GetArrayLength());

        // İki taraf internetsizken saatler arayla girdi: onay sorabilen uygulama uyarılır, kullanıcı onaylarsa kaydolur.
        var hoursAgo = DateTime.UtcNow.AddHours(-5);
        Assert.Equal(HttpStatusCode.Conflict, (await Pay(bora, me, 5000, hoursAgo, confirmed: false)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Pay(bora, me, 5000, hoursAgo, confirmed: true)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Pay(bora, me, 5000, DateTime.UtcNow.AddDays(-30), confirmed: false)).StatusCode); // geçen ayın kirası
        Assert.Equal(7, (await Group(a, g)).GetProperty("expenses").GetArrayLength());
    }

    [Fact]
    public async Task Email_is_verified_with_the_link_sent_to_it()
    {
        async Task<string> Link(string to)
        {
            for (var i = 0; i < 50 && !TestMailer.Sent.ContainsKey(to); i++) await Task.Delay(50);
            return System.Text.RegularExpressions.Regex.Match(TestMailer.Sent[to], @"/verify\?token=(\S+)").Groups[1].Value;
        }
        async Task<bool> Asked(HttpClient c) => (await Json(await c.GetAsync("/me"))).GetProperty("verifyEmail").GetBoolean();
        var anon = f.CreateClient();
        Task<HttpResponseMessage> Verify(string token) => anon.PostAsJsonAsync("/auth/verify", new { token });

        var (a, email) = await UserWithEmail();
        var first = await Link(email);
        Assert.True(await Asked(a));
        Assert.Equal(HttpStatusCode.BadRequest, (await Verify(first + "x")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await anon.PostAsJsonAsync("/auth/reset", new { token = first, password = "Sifirlandi-2026" })).StatusCode); // şifre sıfırlamaz
        Assert.Equal((HttpStatusCode)429, (await a.PostAsync("/me/verify", null)).StatusCode); // dakikada bir

        // Adres değişince eski bağlantı yeni adresi doğrulamaz; yeni adrese ayrı bağlantı gider (dakikada bir sınırı dolduğu için burada gitmez).
        var other = $"{Guid.NewGuid():N}@ornek.com";
        Assert.Equal(HttpStatusCode.NoContent, (await a.PostAsJsonAsync("/me/email", new { email = other, password = Pw })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Verify(first)).StatusCode);
        Assert.True(await Asked(a));

        var (b, mail) = await UserWithEmail();
        Assert.Equal(HttpStatusCode.NoContent, (await Verify(await Link(mail))).StatusCode);
        Assert.False(await Asked(b));
        Assert.Equal(HttpStatusCode.NoContent, (await b.PostAsync("/me/verify", null)).StatusCode); // zaten doğrulandı
        Assert.Equal(HttpStatusCode.NoContent, (await b.PostAsJsonAsync("/me/email", new { email = mail, password = Pw })).StatusCode);
        Assert.False(await Asked(b)); // aynı adres yeniden yazılırsa doğrulama düşmez
    }

    [Fact]
    public async Task Forgot_password_sends_single_use_reset_link()
    {
        var (a, email) = await UserWithEmail();
        var anon = f.CreateClient();
        // Kayıtlı olmayan e-postada da aynı yanıt; e-posta gitmez.
        var ghost = $"{Guid.NewGuid():N}@ornek.com";
        Assert.Equal(HttpStatusCode.NoContent, (await anon.PostAsJsonAsync("/auth/forgot", new { email = ghost })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await anon.PostAsJsonAsync("/auth/forgot", new { email = email.ToUpperInvariant() })).StatusCode);
        string? text = null;
        for (var i = 0; i < 50 && !(TestMailer.Sent.TryGetValue(email, out text) && text.Contains("/reset?")); i++) await Task.Delay(50); // kayıtta doğrulama e-postası da gider
        Assert.NotNull(text);
        Assert.False(TestMailer.Sent.ContainsKey(ghost));
        Assert.DoesNotContain((await Json(await a.GetAsync("/me"))).GetProperty("name").GetString()!, text); // kullanıcının yazdığı metin gönderilmez
        // Hemen ardından yeniden istenirse yanıt aynı ama ikinci e-posta gitmez.
        TestMailer.Sent.TryRemove(email, out _);
        Assert.Equal(HttpStatusCode.NoContent, (await anon.PostAsJsonAsync("/auth/forgot", new { email })).StatusCode);
        await Task.Delay(300);
        Assert.False(TestMailer.Sent.ContainsKey(email));
        var token = System.Text.RegularExpressions.Regex.Match(text!, @"/reset\?token=(\S+)").Groups[1].Value;

        // Giriş token'ı yerine geçmez; sıfırlama token'ı da giriş token'ı olarak kabul edilmez.
        anon.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        Assert.Equal(HttpStatusCode.Unauthorized, (await anon.GetAsync("/me")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await anon.PostAsJsonAsync("/auth/reset", new { token = token + "x", password = "Sifirlandi-2026" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await anon.PostAsJsonAsync("/auth/reset", new { token, password = "12345678" })).StatusCode);

        await Task.Delay(1100); // eski oturum önceki saniyede verilmiş olsun
        Assert.Equal(HttpStatusCode.NoContent, (await anon.PostAsJsonAsync("/auth/reset", new { token, password = "Sifirlandi-2026" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await anon.PostAsJsonAsync("/auth/reset", new { token, password = "Ikinci-Deneme-2026" })).StatusCode); // tek kullanımlık
        Assert.Equal(HttpStatusCode.Unauthorized, (await a.GetAsync("/me")).StatusCode); // açık oturum kapandı
        Assert.Equal(HttpStatusCode.Unauthorized, (await f.CreateClient().PostAsJsonAsync("/auth/login", new { email, password = Pw })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await f.CreateClient().PostAsJsonAsync("/auth/login", new { email, password = "Sifirlandi-2026" })).StatusCode);
    }

    [Fact]
    public async Task Account_delete_removes_personal_data_but_keeps_group_books()
    {
        var (a, email) = await UserWithEmail("Ayşe");
        var g = await NewGroup(a);
        var b = await User("Bora");
        var code = (await Json(await a.PostAsync($"/groups/{g}/invite", null))).GetProperty("code").GetString();
        await b.PostAsJsonAsync("/groups/join", new { code });
        var ayse = FirstPerson(await Group(a, g));
        await AddExpense(a, g, ayse, [ayse]);

        Assert.Equal(HttpStatusCode.BadRequest, (await a.PostAsJsonAsync("/me/delete", new { password = "yanlis-sifre-1" })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await a.PostAsJsonAsync("/me/delete", new { password = Pw })).StatusCode);

        Assert.Equal(HttpStatusCode.Unauthorized, (await a.GetAsync("/me")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await f.CreateClient().PostAsJsonAsync("/auth/login", new { email, password = Pw })).StatusCode);
        var grp = await Group(b, g); // Bora'nın defteri bozulmadı
        Assert.Equal(1, grp.GetProperty("expenses").GetArrayLength());
        var person = grp.GetProperty("people").EnumerateArray().Single(p => p.GetProperty("id").GetString() == ayse);
        Assert.Equal(JsonValueKind.Null, person.GetProperty("userId").ValueKind);
        // Aynı e-postayla yeniden kayıt olunabilir (eski hesap anonim).
        Assert.Equal(HttpStatusCode.OK, (await f.CreateClient().PostAsJsonAsync("/auth/register", new { email, password = Pw, name = "Ayşe" })).StatusCode);
    }

    [Fact]
    public async Task Offline_add_with_client_id_is_idempotent()
    {
        var a = await User();
        var g = await NewGroup(a);
        var me = FirstPerson(await Group(a, g));
        var id = Guid.NewGuid();
        var at = DateTime.UtcNow.AddHours(-3);
        object Req(DateTime when) => new { id, date = when, title = "Simit", amountCents = 2000, payerId = me, participantIds = new[] { me }, kind = "expense", method = "cash", category = "food" };

        for (var i = 0; i < 2; i++) // bağlantı koptu, istemci yeniden gönderdi
            Assert.Equal(id.ToString(), (await Json(await a.PostAsJsonAsync($"/groups/{g}/expenses", Req(at)))).GetProperty("id").GetString());
        var list = (await Group(a, g)).GetProperty("expenses");
        Assert.Equal(1, list.GetArrayLength());
        Assert.True(Math.Abs((list[0].GetProperty("date").GetDateTime().ToUniversalTime() - at).TotalSeconds) < 1); // internetsiz anın saati

        // Başka grubun kimliği kullanılamaz; gelecek tarih sunucu saatine çekilir.
        var b = await User();
        var gb = await NewGroup(b);
        var mb = FirstPerson(await Group(b, gb));
        Assert.Equal(HttpStatusCode.Conflict, (await b.PostAsJsonAsync($"/groups/{gb}/expenses", new { id, title = "x", amountCents = 1, payerId = mb, participantIds = new[] { mb }, kind = "expense", method = "cash", category = "food" })).StatusCode);
        await b.PostAsJsonAsync($"/groups/{gb}/expenses", new { date = DateTime.UtcNow.AddDays(3), title = "y", amountCents = 1, payerId = mb, participantIds = new[] { mb }, kind = "expense", method = "cash", category = "food" });
        Assert.True((await Group(b, gb)).GetProperty("expenses")[0].GetProperty("date").GetDateTime().ToUniversalTime() <= DateTime.UtcNow.AddMinutes(1));
    }

    [Fact]
    public async Task Web_signs_in_with_httponly_cookie()
    {
        var c = f.CreateClient(); // çerezleri saklar, Authorization başlığı yok
        var r = await c.PostAsJsonAsync("/api/auth/register", new { email = $"{Guid.NewGuid():N}@ornek.com", password = Pw, name = "Web" });
        var cookie = r.Headers.GetValues("Set-Cookie").Single(h => h.StartsWith("oh_token="));
        Assert.Contains("httponly", cookie.ToLowerInvariant());
        Assert.Contains("samesite=strict", cookie.ToLowerInvariant());
        Assert.Contains("path=/api", cookie.ToLowerInvariant());
        Assert.Equal(HttpStatusCode.OK, (await c.GetAsync("/api/me")).StatusCode);

        Assert.Equal(HttpStatusCode.NoContent, (await c.PostAsync("/api/auth/logout", null)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await c.GetAsync("/api/me")).StatusCode);
    }

    [Fact]
    public async Task Expense_can_be_edited()
    {
        var a = await User("Ayşe");
        var g = await NewGroup(a);
        var me = FirstPerson(await Group(a, g));
        var other = (await Json(await a.PostAsJsonAsync($"/groups/{g}/people", new { name = "Bora" }))).GetProperty("id").GetString()!;
        var e = (await Json(await AddExpense(a, g, me, [me]))).GetProperty("id").GetString();
        var url = $"/groups/{g}/expenses/{e}";
        object Req(string kind, string[] parts, long cents = 8000) =>
            new { title = "Market (düzeltildi)", amountCents = cents, payerId = me, participantIds = parts, kind, method = "cash", category = "food" };

        Assert.Equal(HttpStatusCode.BadRequest, (await a.PutAsJsonAsync(url, Req("settlement", [other]))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await a.PutAsJsonAsync(url, Req("expense", [me], 0))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await (await User()).PutAsJsonAsync(url, Req("expense", [me]))).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await a.PutAsJsonAsync(url, Req("expense", [other, me]))).StatusCode);

        var x = (await Group(a, g)).GetProperty("expenses")[0];
        Assert.Equal(("Market (düzeltildi)", 8000L, "cash", "food"), (x.GetProperty("title").GetString(), x.GetProperty("amountCents").GetInt64(), x.GetProperty("method").GetString(), x.GetProperty("category").GetString()));
        Assert.Equal([other, me], x.GetProperty("participantIds").EnumerateArray().Select(p => p.GetString()));
        var log = (await Json(await a.GetAsync($"/groups/{g}/activity")))[0];
        Assert.Equal(("expense_edited", "Market", 10000L), (log.GetProperty("kind").GetString(), log.GetProperty("title").GetString(), log.GetProperty("amountCents").GetInt64()));
        var detail = log.GetProperty("detail").GetString()!;
        Assert.Contains("Ad: Market → Market (düzeltildi)", detail);
        Assert.Contains("Tutar: 100,00\u00a0₺ → 80,00\u00a0₺", detail);
        Assert.Contains("Paylar: ", detail);
        Assert.DoesNotContain("Tarih", detail); // değişmeyen alan yazılmaz

        await a.DeleteAsync($"/groups/{g}/expenses/{e}");
        var gone = (await Json(await a.GetAsync($"/groups/{g}/activity")))[0].GetProperty("detail").GetString()!;
        Assert.Contains("Ödeyen: ", gone);
        Assert.Contains("(eşit)", gone);
    }

    [Fact]
    public async Task Stale_edit_does_not_overwrite_a_newer_one()
    {
        var a = await User("Ayşe");
        var g = await NewGroup(a);
        var me = FirstPerson(await Group(a, g));
        var url = $"/groups/{g}/expenses/{(await Json(await AddExpense(a, g, me, [me]))).GetProperty("id").GetString()}";
        Task<HttpResponseMessage> Put(string title, long cents, int? version) =>
            a.PutAsJsonAsync(url, new { title, amountCents = cents, payerId = me, participantIds = new[] { me }, kind = "expense", method = "card", category = "market", version });
        async Task<(string?, long, int)> Now() { var x = (await Group(a, g)).GetProperty("expenses")[0]; return (x.GetProperty("title").GetString(), x.GetProperty("amountCents").GetInt64(), x.GetProperty("version").GetInt32()); }

        Assert.Equal(HttpStatusCode.NoContent, (await Put("Market", 35000, 0)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await Put("Yeni ad", 10000, 0)).StatusCode); // eski form tutarı geri alamaz
        Assert.Equal(HttpStatusCode.NoContent, (await Put("Market", 35000, 0)).StatusCode); // cevabı kaybolan isteğin tekrarı
        Assert.Equal(("Market", 35000L, 1), await Now());

        // Aynı anda iki düzenleme: yalnız biri kazanır.
        var both = await Task.WhenAll(Put("Bir", 100, 1), Put("İki", 200, 1));
        Assert.Equal([HttpStatusCode.NoContent, HttpStatusCode.Conflict], both.Select(r => r.StatusCode).Order());
        Assert.Equal(2, (await Now()).Item3);
        Assert.Equal(HttpStatusCode.NoContent, (await Put("Eski uygulama", 300, null)).StatusCode); // sürüm göndermeyen APK
    }

    [Fact]
    public async Task Stale_delete_does_not_remove_a_newer_edit()
    {
        var a = await User("Ayşe");
        var g = await NewGroup(a);
        var me = FirstPerson(await Group(a, g));
        async Task<string> New() => $"/groups/{g}/expenses/{(await Json(await AddExpense(a, g, me, [me]))).GetProperty("id").GetString()}";
        var edited = new { title = "Market", amountCents = 15000, payerId = me, participantIds = new[] { me }, kind = "expense", method = "card", category = "market", version = 0 };

        var url = await New();
        Assert.Equal(HttpStatusCode.NoContent, (await a.PutAsJsonAsync(url, edited)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await a.DeleteAsync($"{url}?version=0")).StatusCode); // düzeltmeyi görmeden silinemez
        Assert.Equal(15000, (await Group(a, g)).GetProperty("expenses")[0].GetProperty("amountCents").GetInt64());
        Assert.Equal(HttpStatusCode.NoContent, (await a.DeleteAsync($"{url}?version=1")).StatusCode);

        Assert.Equal(HttpStatusCode.NoContent, (await a.DeleteAsync(await New())).StatusCode); // sürüm göndermeyen APK

        // Aynı anda düzenleme ve silme: ikisi birden geçemez.
        var race = await New();
        var both = await Task.WhenAll(a.PutAsJsonAsync(race, edited), a.DeleteAsync($"{race}?version=0"));
        Assert.Single(both, r => r.IsSuccessStatusCode);
        Assert.DoesNotContain(both, r => (int)r.StatusCode >= 500);
    }

    [Fact]
    public async Task Huge_shares_are_rejected_not_crashed()
    {
        var a = await User("Ayşe");
        var g = await NewGroup(a);
        var me = FirstPerson(await Group(a, g));
        var other = (await Json(await a.PostAsJsonAsync($"/groups/{g}/people", new { name = "Bora" }))).GetProperty("id").GetString()!;
        var r = await a.PostAsJsonAsync($"/groups/{g}/expenses", new { title = "Dev", amountCents = 100, payerId = me, participantIds = new[] { me, other }, kind = "expense", method = "card", category = "market", shares = new[] { long.MaxValue, long.MaxValue } });
        Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);
    }

    [Fact]
    public async Task Api_answers_under_api_prefix_too()
    {
        var a = await User();
        Assert.Equal(HttpStatusCode.OK, (await a.GetAsync("/api/me")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await f.CreateClient().GetAsync("/api/me")).StatusCode);
    }

    [Fact]
    public void Hosted_postgres_url_becomes_npgsql_string()
    {
        var s = new Npgsql.NpgsqlConnectionStringBuilder(OrtakHesap.Api.Db.NpgsqlConnectionString(
            "postgresql://ali:p%40ss@ep-x.eu.neon.tech/ortak?sslmode=require&channel_binding=require"));
        Assert.Equal(("ep-x.eu.neon.tech", 5432, "ortak", "ali", "p@ss"), (s.Host, s.Port, s.Database, s.Username, s.Password));
        Assert.Equal(Npgsql.SslMode.Require, s.SslMode);
        Assert.Equal(60, s.ConnectionIdleLifetime); // veritabanı uyumadan boş bağlantı bırakılır
        // sslmode=disable verilse bile şifreli bağlantıdan vazgeçilmez
        Assert.Equal(Npgsql.SslMode.Require, new Npgsql.NpgsqlConnectionStringBuilder(OrtakHesap.Api.Db.NpgsqlConnectionString("postgres://a:b@h:6543/d?sslmode=disable")).SslMode);
        Assert.Equal("Host=h;Database=d", OrtakHesap.Api.Db.NpgsqlConnectionString("Host=h;Database=d"));
    }

    [Fact]
    public async Task Dispute_can_be_opened_and_resolved()
    {
        var a = await User("Ayşe");
        var g = await NewGroup(a);
        var me = FirstPerson(await Group(a, g));
        var e = (await Json(await AddExpense(a, g, me, [me]))).GetProperty("id").GetString();
        var url = $"/groups/{g}/expenses/{e}/dispute";

        Assert.Equal(HttpStatusCode.BadRequest, (await a.PostAsJsonAsync(url, new { note = " " })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await a.PostAsJsonAsync(url, new { note = "Tutar 100 değil 80" })).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await a.PostAsJsonAsync(url, new { note = "tekrar" })).StatusCode);
        var d = (await Group(a, g)).GetProperty("expenses")[0].GetProperty("dispute");
        Assert.Equal("Tutar 100 değil 80", d.GetProperty("note").GetString());
        Assert.Equal("Ayşe", d.GetProperty("name").GetString());
        Assert.Equal(HttpStatusCode.Forbidden, (await (await User()).PostAsJsonAsync(url, new { note = "x" })).StatusCode);

        Assert.Equal(HttpStatusCode.NoContent, (await a.DeleteAsync(url)).StatusCode);
        Assert.Equal(JsonValueKind.Null, (await Group(a, g)).GetProperty("expenses")[0].GetProperty("dispute").ValueKind);
        var kinds = (await Json(await a.GetAsync($"/groups/{g}/activity"))).EnumerateArray().Select(x => x.GetProperty("kind").GetString()).Take(2);
        Assert.Equal(["dispute_resolved", "expense_disputed"], kinds);
    }

    [Fact]
    public async Task Edit_changes_date_only_when_sent_and_within_a_year()
    {
        var a = await User();
        var g = await NewGroup(a);
        var me = FirstPerson(await Group(a, g));
        var e = (await Json(await AddExpense(a, g, me, [me]))).GetProperty("id").GetString();
        async Task<DateTime> Stored() => (await Group(a, g)).GetProperty("expenses")[0].GetProperty("date").GetDateTime();
        Task<HttpResponseMessage> Edit(DateTime? date) => a.PutAsJsonAsync($"/groups/{g}/expenses/{e}", new
        {
            title = "Market", amountCents = 100, payerId = me, participantIds = new[] { me }, kind = "expense", method = "card", category = "market", date,
        });
        var first = await Stored();
        Assert.Equal(HttpStatusCode.NoContent, (await Edit(null)).StatusCode);
        Assert.Equal(first, await Stored());
        var earlier = DateTime.UtcNow.Date.AddDays(-200).AddHours(9);
        Assert.Equal(HttpStatusCode.NoContent, (await Edit(earlier)).StatusCode);
        Assert.Equal(earlier, await Stored());
        Assert.Equal(HttpStatusCode.BadRequest, (await Edit(DateTime.UtcNow.AddDays(2))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Edit(DateTime.UtcNow.AddDays(-400))).StatusCode);
        Assert.Equal(earlier, await Stored());
    }

    [Fact]
    public async Task Receipt_upload_and_get()
    {
        var a = await User();
        var g = await NewGroup(a);
        var me = FirstPerson(await Group(a, g));
        var e = (await Json(await AddExpense(a, g, me, [me]))).GetProperty("id").GetString();
        var jpeg = Images.Jpeg();

        var bad = new ByteArrayContent(jpeg);
        bad.Headers.ContentType = new("image/svg+xml");
        Assert.Equal(HttpStatusCode.BadRequest, (await a.PutAsync($"/groups/{g}/expenses/{e}/receipt", bad)).StatusCode);

        var body = new ByteArrayContent(jpeg);
        body.Headers.ContentType = new("image/jpeg");
        Assert.Equal(HttpStatusCode.NoContent, (await a.PutAsync($"/groups/{g}/expenses/{e}/receipt", body)).StatusCode);
        var r = await a.GetAsync($"/groups/{g}/expenses/{e}/receipt");
        Assert.Equal("image/jpeg", r.Content.Headers.ContentType?.MediaType);
        Assert.Equal(jpeg, await r.Content.ReadAsByteArrayAsync());
        Assert.True((await Group(a, g)).GetProperty("expenses")[0].GetProperty("hasReceipt").GetBoolean());

        // Telefon PNG'yi de JPEG diye gönderir: gerçek türüyle saklanır.
        var png = new ByteArrayContent(Images.Png());
        png.Headers.ContentType = new("image/jpeg");
        Assert.Equal(HttpStatusCode.NoContent, (await a.PutAsync($"/groups/{g}/expenses/{e}/receipt", png)).StatusCode);
        Assert.Single((await Json(await a.GetAsync($"/groups/{g}/activity"))).EnumerateArray(), x => x.GetProperty("kind").GetString() == "receipt_changed");
        Assert.Equal("image/png", (await a.GetAsync($"/groups/{g}/expenses/{e}/receipt")).Content.Headers.ContentType?.MediaType);

        // Türü JPEG diye bildirilen ama resim olmayan dosya reddedilir.
        var fake = new ByteArrayContent("<svg onload=alert(1)>"u8.ToArray());
        fake.Headers.ContentType = new("image/jpeg");
        Assert.Equal(HttpStatusCode.BadRequest, (await a.PutAsync($"/groups/{g}/expenses/{e}/receipt", fake)).StatusCode);
        Assert.Equal("nosniff", r.Headers.GetValues("X-Content-Type-Options").Single());
    }

    [Theory]
    [InlineData("1234567")]       // kısa
    [InlineData("password1")]     // yaygın
    [InlineData("aaaaaaaaaa")]    // tek karakter
    [InlineData("ababababab")]    // çok az farklı karakter
    public async Task Weak_passwords_are_rejected(string password)
    {
        var r = await f.CreateClient().PostAsJsonAsync("/auth/register", new { email = $"{Guid.NewGuid():N}@ornek.com", password, name = "X" });
        Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);
    }

    [Fact]
    public async Task Login_waits_after_five_wrong_passwords()
    {
        var c = f.CreateClient();
        var email = $"{Guid.NewGuid():N}@ornek.com";
        await Json(await c.PostAsJsonAsync("/auth/register", new { email, password = Pw, name = "X" }));
        for (var i = 0; i < 5; i++)
            Assert.Equal(HttpStatusCode.Unauthorized, (await c.PostAsJsonAsync("/auth/login", new { email, password = "Yanlis-Sifre-9" })).StatusCode);
        // Doğru şifre de bekleme süresince reddedilir.
        Assert.Equal(HttpStatusCode.TooManyRequests, (await c.PostAsJsonAsync("/auth/login", new { email, password = Pw })).StatusCode);

        using (var scope = f.Services.CreateScope())
            await scope.ServiceProvider.GetRequiredService<AppDb>().LoginTries.Where(t => t.LockedUntil != null)
                .ExecuteUpdateAsync(s => s.SetProperty(t => t.LockedUntil, DateTime.UtcNow.AddMinutes(-1)));
        Assert.Equal(HttpStatusCode.OK, (await c.PostAsJsonAsync("/auth/login", new { email, password = Pw })).StatusCode);
    }

    [Fact]
    public async Task Invite_code_can_be_renewed_and_expires()
    {
        var a = await User("A");
        var b = await User("B");
        var g = await NewGroup(a);
        var old = (await Json(await a.PostAsync($"/groups/{g}/invite", null))).GetProperty("code").GetString();
        var renewed = (await Json(await a.PostAsync($"/groups/{g}/invite?renew=true", null))).GetProperty("code").GetString();
        Assert.NotEqual(old, renewed);
        Assert.Equal(HttpStatusCode.NotFound, (await b.PostAsJsonAsync("/groups/join", new { code = old })).StatusCode);

        using (var scope = f.Services.CreateScope())
            await scope.ServiceProvider.GetRequiredService<AppDb>().Invites.Where(i => i.Code == renewed)
                .ExecuteUpdateAsync(s => s.SetProperty(i => i.ExpiresAt, DateTime.UtcNow.AddSeconds(-1)));
        Assert.Equal(HttpStatusCode.NotFound, (await b.PostAsJsonAsync("/groups/join", new { code = renewed })).StatusCode);
    }

    [Fact]
    public async Task Demo_login_is_off_unless_enabled() =>
        Assert.Equal(HttpStatusCode.NotFound, (await f.CreateClient().PostAsync("/auth/demo", null)).StatusCode);

    [Fact]
    public async Task Tampered_or_foreign_token_is_rejected()
    {
        var a = await User();
        var token = a.DefaultRequestHeaders.Authorization!.Parameter!;
        var c = f.CreateClient();
        c.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token[..^2] + (token[^2] == 'A' ? "BB" : "AA"));
        Assert.Equal(HttpStatusCode.Unauthorized, (await c.GetAsync("/me")).StatusCode);

        // Başka anahtarla imzalanmış token.
        var foreign = new Microsoft.IdentityModel.JsonWebTokens.JsonWebTokenHandler().CreateToken(new Microsoft.IdentityModel.Tokens.SecurityTokenDescriptor
        {
            Claims = new Dictionary<string, object> { ["sub"] = Guid.NewGuid().ToString() },
            Issuer = "ortakhesap-api", Audience = "ortakhesap-app",
            SigningCredentials = new(new Microsoft.IdentityModel.Tokens.SymmetricSecurityKey(new byte[32]), "HS256"),
        });
        c.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", foreign);
        Assert.Equal(HttpStatusCode.Unauthorized, (await c.GetAsync("/me")).StatusCode);
    }
}
