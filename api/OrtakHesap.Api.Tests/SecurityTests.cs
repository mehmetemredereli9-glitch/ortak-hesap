using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace OrtakHesap.Api.Tests;

// Uç noktaların listesi uygulamanın kendisinden okunur: yeni eklenen bir adres korumasız kalırsa bu testler kırılır.
public class SecurityTests(Factory f) : IClassFixture<Factory>
{
    // Giriş gerektirmeyen adreslerin tamamı. Buraya ekleme yapmak bilinçli bir karar olmalı.
    static readonly HashSet<string> open = ["/auth/logout", "/auth/register", "/auth/login", "/auth/forgot", "/auth/reset", "/auth/verify",
        "/health", "/health/ready", "/health/metrics", "/health/backup", "/health/mail", "/push/key", "/client-errors"];

    [Theory]
    [InlineData(5, 1, 4, "ok")]
    [InlineData(2, 0, 1, "failed")]
    [InlineData(1, 0, 0, "pending")]
    [InlineData(0, 0, 0, "pending")]
    public void Mail_status_follows_delivery_report(int requests, int delivered, int blocked, string status) =>
        Assert.Equal(status, Mailer.Verdict(new(requests, delivered, 0, 0, blocked, 0)));

    [Fact]
    public async Task Mail_status_is_off_without_mail_settings() =>
        Assert.Contains("\"off\"", await f.CreateClient().GetStringAsync("/health/mail"));

    [Fact]
    public async Task Extra_fields_in_the_body_change_nothing()
    {
        var c = f.CreateClient();
        var foreign = Guid.NewGuid().ToString();
        async Task<JsonElement> Post(string url, object body) => await (await c.PostAsJsonAsync(url, body)).EnsureSuccessStatusCode().Content.ReadFromJsonAsync<JsonElement>();
        var auth = await Post("/auth/register", new { id = foreign, email = $"{Guid.NewGuid():N}@ornek.com", password = "Guclu-Sifre-2026", name = "Ali", emailVerified = true, passwordHash = "x" });
        c.DefaultRequestHeaders.Authorization = new("Bearer", auth.GetProperty("token").GetString());
        Assert.NotEqual(foreign, (await c.GetFromJsonAsync<JsonElement>("/me")).GetProperty("id").GetString());

        var g = (await Post("/groups", new { name = "Ev" })).GetProperty("id").GetString();
        var can = (await Post($"/groups/{g}/people", new { name = "Can", userId = foreign, groupId = foreign, limitCents = 5 })).GetProperty("id").GetString();
        await Post($"/groups/{g}/expenses", new
        {
            title = "Market", amountCents = 100, payerId = can, participantIds = new[] { can }, kind = "expense", method = "card", category = "market",
            groupId = foreign, version = 7, disputedBy = foreign, disputeNote = "Sahte", receiptBy = foreign,
        });
        var group = await c.GetFromJsonAsync<JsonElement>($"/groups/{g}");
        var person = group.GetProperty("people").EnumerateArray().Single(p => p.GetProperty("id").GetString() == can);
        Assert.Equal((JsonValueKind.Null, JsonValueKind.Null), (person.GetProperty("userId").ValueKind, person.GetProperty("limitCents").ValueKind));
        var expense = Assert.Single(group.GetProperty("expenses").EnumerateArray());
        Assert.Equal((0, JsonValueKind.Null), (expense.GetProperty("version").GetInt32(), expense.GetProperty("dispute").ValueKind));
    }

    IEnumerable<(string Method, string Route)> Routes() => f.Services.GetRequiredService<IEnumerable<EndpointDataSource>>()
        .SelectMany(s => s.Endpoints).OfType<RouteEndpoint>()
        .SelectMany(e => e.Metadata.GetMetadata<HttpMethodMetadata>()?.HttpMethods.Select(m => (m, "/" + e.RoutePattern.RawText!.Trim('/'))) ?? []).Distinct();

    [Fact]
    public void Belgede_her_uc_nokta_var()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (!File.Exists(Path.Combine(dir!.FullName, "docs", "api.md"))) dir = dir.Parent;
        var doc = File.ReadAllText(Path.Combine(dir.FullName, "docs", "api.md"));
        var missing = Routes().Select(r => $"`{r.Method} {r.Route.Replace(":guid", "")}`").Where(r => !doc.Contains(r)).ToList();
        Assert.True(missing.Count == 0, string.Join("\n", missing));
    }

    async Task<(HttpClient Http, string Group, string Person, string Expense)> UserWithGroup()
    {
        var c = f.CreateClient();
        async Task<JsonElement> Post(string url, object body) { var r = await c.PostAsJsonAsync(url, body); r.EnsureSuccessStatusCode(); return await r.Content.ReadFromJsonAsync<JsonElement>(); }
        var auth = await Post("/auth/register", new { email = $"{Guid.NewGuid():N}@ornek.com", password = "Guclu-Sifre-2026", name = "Ali" });
        c.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", auth.GetProperty("token").GetString());
        var g = (await Post("/groups", new { name = "Ev" })).GetProperty("id").GetString()!;
        var p = (await c.GetFromJsonAsync<JsonElement>($"/groups/{g}")).GetProperty("people")[0].GetProperty("id").GetString()!;
        var e = (await Post($"/groups/{g}/expenses", Expense("Gizli", p))).GetProperty("id").GetString()!;
        return (c, g, p, e);
    }

    static object Expense(string title, string person) =>
        new { title, amountCents = 10000, payerId = person, participantIds = new[] { person }, kind = "expense", method = "card", category = "market" };

    static async Task<HttpStatusCode> Send(HttpClient c, string method, string url)
    {
        using var req = new HttpRequestMessage(new HttpMethod(method), url);
        if (method is "POST" or "PUT") req.Content = JsonContent.Create(new { });
        using var res = await c.SendAsync(req);
        return res.StatusCode;
    }

    static string Fill(string route, string group, string id) => route.Replace("{groupId:guid}", group).Replace("{id:guid}", id);

    [Fact]
    public async Task Every_endpoint_needs_login_unless_listed_as_open()
    {
        var c = f.CreateClient();
        var routes = Routes().Where(r => !open.Contains(r.Route)).ToList();
        Assert.True(routes.Count > 30);
        foreach (var (method, route) in routes)
            Assert.True(await Send(c, method, Fill(route, Guid.NewGuid().ToString(), Guid.NewGuid().ToString())) == HttpStatusCode.Unauthorized, $"{method} {route} girişsiz açık");
    }

    [Fact]
    public async Task Every_group_endpoint_rejects_a_stranger_who_knows_the_ids()
    {
        var (_, group, _, expense) = await UserWithGroup();
        var stranger = (await UserWithGroup()).Http;
        var routes = Routes().Where(r => r.Route.StartsWith("/groups/{groupId:guid}")).ToList();
        Assert.True(routes.Count > 20);
        foreach (var (method, route) in routes)
            Assert.True(await Send(stranger, method, Fill(route, group, expense)) == HttpStatusCode.Forbidden, $"{method} {route} üye olmayana açık");
    }

    // Asıl IDOR: kendi grubunun adresine başkasının kaydının kimliğini koymak.
    [Fact]
    public async Task Another_groups_ids_do_not_work_under_my_own_group()
    {
        var victim = await UserWithGroup();
        var me = await UserWithGroup();
        foreach (var (method, route) in Routes().Where(r => r.Route.Contains("{id:guid}") && r.Route.StartsWith("/groups/")))
        {
            var id = route.Contains("/people/") ? victim.Person : victim.Expense;
            object body = route.EndsWith("/dispute") ? new { note = "x" } : route.EndsWith("/limit") ? new { amountCents = 5 } : route.EndsWith("/left") ? new { left = true }
                : route.Contains("/people/") ? new { name = "Ele geçti" } : Expense("Ele geçti", me.Person);
            using var req = new HttpRequestMessage(new HttpMethod(method), Fill(route, me.Group, id));
            if (method is "POST" or "PUT") req.Content = JsonContent.Create(body);
            var status = (await me.Http.SendAsync(req)).StatusCode;
            Assert.True(status is HttpStatusCode.NotFound or HttpStatusCode.Conflict, $"{method} {route}: {status}");
        }
        Assert.Equal(HttpStatusCode.BadRequest, (await me.Http.PostAsJsonAsync($"/groups/{me.Group}/expenses", Expense("x", victim.Person))).StatusCode);
        var after = await victim.Http.GetFromJsonAsync<JsonElement>($"/groups/{victim.Group}");
        Assert.Equal("Gizli", after.GetProperty("expenses")[0].GetProperty("title").GetString());
        Assert.Equal("Ali", after.GetProperty("people")[0].GetProperty("name").GetString());
    }

    [Fact]
    public async Task Sql_in_input_is_stored_as_text_and_headers_are_set()
    {
        var u = await UserWithGroup();
        const string evil = "'; DROP TABLE \"Users\"; --";
        (await u.Http.PostAsJsonAsync($"/groups/{u.Group}/expenses", Expense(evil, u.Person))).EnsureSuccessStatusCode();
        var r = await u.Http.GetAsync($"/groups/{u.Group}");
        Assert.Contains((await r.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("expenses").EnumerateArray(), e => e.GetProperty("title").GetString() == evil);
        Assert.Equal("nosniff", r.Headers.GetValues("X-Content-Type-Options").Single());
        Assert.Equal("DENY", r.Headers.GetValues("X-Frame-Options").Single());
        Assert.True(r.Headers.CacheControl!.NoStore);
    }

    [Fact]
    public async Task Broken_json_is_a_plain_400_and_errors_are_counted()
    {
        var c = f.CreateClient();
        var bad = await c.PostAsync("/auth/login", new StringContent("{bozuk", System.Text.Encoding.UTF8, "application/json"));
        Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
        Assert.DoesNotContain("Exception", await bad.Content.ReadAsStringAsync());
        Assert.Equal(HttpStatusCode.NoContent, (await c.PostAsJsonAsync("/client-errors", new { message = "deneme", page = "/reset?token=gizli" })).StatusCode);
        var m = await c.GetFromJsonAsync<JsonElement>("/health/metrics");
        Assert.Equal((0, 1), (m.GetProperty("recentServerErrors").GetInt32(), m.GetProperty("recentClientErrors").GetInt32()));
        Assert.Equal(HttpStatusCode.OK, (await c.GetAsync("/health/ready")).StatusCode);
    }

    [Fact]
    public async Task Metrics_show_routes_and_queries_without_addresses()
    {
        using var fresh = f.WithWebHostBuilder(_ => { });
        var c = fresh.CreateClient();
        for (var i = 0; i < 3; i++) await c.PostAsJsonAsync("/auth/login", new { email = "yok@ornek.com", password = "yanlis-parola" });
        await c.GetAsync($"/groups/{Guid.NewGuid()}");
        var text = await c.GetStringAsync("/health/metrics");
        var m = JsonDocument.Parse(text).RootElement;
        var top = m.GetProperty("routes")[0];
        Assert.Equal(("POST /auth/login", 3), (top.GetProperty("route").GetString(), top.GetProperty("count").GetInt32()));
        Assert.Contains("GET /groups/{groupId", text); // adresin kendisi değil, kalıbı
        Assert.DoesNotContain("ornek.com", text);
        Assert.Equal(m.GetProperty("requests").GetInt32(), m.GetProperty("spread").EnumerateArray().Sum(x => x.GetProperty("count").GetInt32()));
        Assert.True(m.GetProperty("database").GetProperty("queries").GetInt32() > 0);
        Assert.True(m.GetProperty("process").GetProperty("memoryMb").GetInt32() > 0);
    }

    [Theory, InlineData(""), InlineData("/api")] // yayında adresler /api altında
    public async Task Health_polls_do_not_distort_the_metrics(string root)
    {
        using var fresh = f.WithWebHostBuilder(_ => { });
        var c = fresh.CreateClient();
        for (var i = 0; i < 5; i++) await c.GetAsync(root + "/health");
        await c.PostAsync(root + "/live/negotiate", null);
        await c.GetAsync(root + "/push/key");
        Assert.Equal(1, (await c.GetFromJsonAsync<JsonElement>(root + "/health/metrics")).GetProperty("requests").GetInt32());
    }

    [Fact]
    public async Task Unexpected_error_is_counted_and_hidden()
    {
        using var broken = f.WithWebHostBuilder(b => b.ConfigureServices(s => s.AddSingleton<Push>(_ => throw new InvalidOperationException("gizli ayrıntı"))));
        var c = broken.CreateClient();
        var r = await c.GetAsync("/push/key");
        Assert.Equal(HttpStatusCode.InternalServerError, r.StatusCode);
        var body = await r.Content.ReadAsStringAsync();
        Assert.Contains("bu kodu yaz", body);
        Assert.DoesNotContain("gizli", body);
        Assert.Equal(1, (await c.GetFromJsonAsync<JsonElement>("/health/metrics")).GetProperty("recentServerErrors").GetInt32());

        // Kalıcı kayıt: kullanıcının gördüğü kodla bulunur; 30 günden eskisi yeni kayıt yazılırken silinir.
        using var scope = broken.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDb>();
        var log = await db.ErrorLogs.AsNoTracking().SingleAsync(e => e.Source == "server" && e.Detail.Contains("gizli ayrıntı"));
        Assert.Contains(log.Code!, body);
        Assert.Contains("GET /push/key", log.Message);
        await db.ErrorLogs.Where(e => e.Id == log.Id).ExecuteUpdateAsync(s => s.SetProperty(e => e.At, DateTime.UtcNow.AddDays(-31)));
        await c.PostAsJsonAsync("/client-errors", new { message = "kalıcı", page = "/reset?token=sir", stack = "x" });
        Assert.False(await db.ErrorLogs.AnyAsync(e => e.Id == log.Id));
        Assert.Equal("/reset\nx", (await db.ErrorLogs.AsNoTracking().SingleAsync(e => e.Message == "kalıcı")).Detail);
    }

    [Theory]
    [InlineData("duplicate key (Email)=(ali.veli@ornek.com.tr)", "ali.veli")]
    [InlineData("Bearer eyJhbGciOi.eyJzdWIi.c2ln", "eyJ")]
    [InlineData("at https://x.app/reset?token=abc123 (a.js:1:2)", "abc123")]
    [InlineData("{\"password\":\"cok-gizli\",\"name\":\"x\"}", "cok-gizli")]
    [InlineData("api-key: xkey-55", "xkey-55")]
    public void Error_records_drop_personal_data_and_keys(string text, string secret) => Assert.DoesNotContain(secret, Observability.Scrub(text));

    [Fact]
    public async Task Client_error_is_cleaned_before_it_is_stored()
    {
        var mark = Guid.NewGuid().ToString("N");
        await f.CreateClient().PostAsJsonAsync("/client-errors", new { message = $"{mark} ayse@ornek.com", page = "/", stack = "token=sir-123 ayse@ornek.com" });
        using var scope = f.Services.CreateScope();
        var log = await scope.ServiceProvider.GetRequiredService<AppDb>().ErrorLogs.AsNoTracking().SingleAsync(e => e.Message.StartsWith(mark));
        Assert.DoesNotContain("ayse", log.Message + log.Detail);
        Assert.DoesNotContain("sir-123", log.Detail);
    }

    [Fact]
    public async Task Metrics_history_counts_requests_in_ten_minute_slots()
    {
        var c = f.CreateClient();
        for (var i = 0; i < 3; i++) await c.GetAsync("/health");
        var slots = (await c.GetFromJsonAsync<JsonElement>("/health/metrics")).GetProperty("history").EnumerateArray().ToList();
        Assert.True(slots.Sum(s => s.GetProperty("requests").GetInt32()) >= 3);
        Assert.All(slots, s => Assert.Equal(0, s.GetProperty("at").GetDateTime().Minute % 10));
        Assert.All(slots, s => Assert.True(s.GetProperty("p50Ms").GetDouble() <= s.GetProperty("p95Ms").GetDouble()));
    }

    [Fact]
    public void Only_connection_problems_count_as_unavailable()
    {
        Assert.True(Db.IsUnavailable(new InvalidOperationException("x", new Npgsql.NpgsqlException("x", new System.Net.Sockets.SocketException()))));
        Assert.False(Db.IsUnavailable(new InvalidOperationException("kod hatası")));
        Assert.False(Db.IsUnavailable(new Npgsql.PostgresException("x", "ERROR", "ERROR", "23505")));
    }

    // Hesap silinince e-posta, parola özeti ve ad hiçbir tabloda kalmaz; oturum, bildirim ve bağlantı kayıtları da gider.
    [Fact]
    public async Task Deleted_account_leaves_no_trace_in_any_table()
    {
        var name = "Silinecek" + Guid.NewGuid().ToString("N")[..8];
        var email = name.ToLowerInvariant() + "@ornek.com";
        var c = f.CreateClient();
        var token = (await (await c.PostAsJsonAsync("/auth/register", new { email, password = "uzun-parola-1", name })).Content.ReadFromJsonAsync<JsonElement>()).GetProperty("token").GetString();
        c.DefaultRequestHeaders.Authorization = new("Bearer", token);
        var g = (await (await c.PostAsJsonAsync("/groups", new { name = "Ev" })).Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString();
        var other = await UserWithGroup();
        var code = (await (await c.PostAsync($"/groups/{g}/invite", null)).Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString();
        await other.Http.PostAsJsonAsync("/groups/join", new { code });
        await c.PostAsJsonAsync("/me/push", new { endpoint = "https://fcm.googleapis.com/fcm/send/" + name });
        await f.CreateClient().PostAsJsonAsync("/auth/login", new { email, password = "yanlis-parola" });
        Assert.Equal(HttpStatusCode.NoContent, (await c.PostAsJsonAsync("/me/delete", new { password = "uzun-parola-1", removeName = true })).StatusCode);

        using var scope = f.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDb>();
        var all = JsonSerializer.Serialize(new object[] { await db.Users.AsNoTracking().ToListAsync(), await db.People.AsNoTracking().Select(p => p.Name).ToListAsync(),
            await db.Activities.AsNoTracking().Select(a => a.Title + a.Detail).ToListAsync(), await db.PushSubscriptions.AsNoTracking().Select(p => p.Endpoint).ToListAsync(),
            await db.ErrorLogs.AsNoTracking().Select(e => e.Message + e.Detail).ToListAsync() });
        Assert.DoesNotContain(name, all, StringComparison.OrdinalIgnoreCase);
        Assert.Equal(HttpStatusCode.Unauthorized, (await c.GetAsync("/me")).StatusCode);
    }

    [Fact]
    public async Task Claiming_a_person_keeps_my_limit()
    {
        var u = await UserWithGroup();
        await u.Http.PutAsJsonAsync($"/groups/{u.Group}/people/{u.Person}/limit", new { amountCents = 200000 });
        var ali = (await (await u.Http.PostAsJsonAsync($"/groups/{u.Group}/people", new { name = "Eski ben" })).Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString();
        Assert.Equal(HttpStatusCode.NoContent, (await u.Http.PostAsync($"/groups/{u.Group}/people/{ali}/claim", null)).StatusCode);
        var person = Assert.Single((await u.Http.GetFromJsonAsync<JsonElement>($"/groups/{u.Group}")).GetProperty("people").EnumerateArray());
        Assert.Equal((ali, 200000), (person.GetProperty("id").GetString(), person.GetProperty("limitCents").GetInt32()));
    }

    [Theory]
    [InlineData("https://fcm.googleapis.com/fcm/send/abc", true)]
    [InlineData("https://web.push.apple.com/abc", true)]
    [InlineData("http://fcm.googleapis.com/x", false)]
    [InlineData("https://169.254.169.254/latest", false)]
    [InlineData("https://fcm.googleapis.com.kotu.com/x", false)]
    [InlineData("https://fcm.googleapis.com@kotu.com/x", false)]
    [InlineData("https://fcm.googleapis.com:8080/x", false)]
    [InlineData(null, false)]
    public void Push_only_goes_to_known_servers(string? url, bool ok) => Assert.Equal(ok, Push.Allowed(url));

    [Fact]
    public async Task Push_subscription_ends_with_the_session_and_its_signature_is_valid()
    {
        var u = await UserWithGroup();
        Assert.Equal(HttpStatusCode.NoContent, (await u.Http.PostAsJsonAsync("/me/push", new { endpoint = "https://fcm.googleapis.com/fcm/send/" + u.Group })).StatusCode);
        using var scope = f.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDb>();
        Assert.True(db.PushSubscriptions.Any(p => p.Endpoint.EndsWith(u.Group)));
        Assert.EndsWith(u.Group, (await u.Http.GetFromJsonAsync<JsonElement>("/me/push")).GetProperty("endpoint").GetString());
        await u.Http.PostAsync("/auth/logout", null);
        Assert.False(db.PushSubscriptions.Any(p => p.Endpoint.EndsWith(u.Group)));

        var push = f.Services.GetRequiredService<Push>();
        var point = Microsoft.IdentityModel.Tokens.Base64UrlEncoder.DecodeBytes(push.PublicKey);
        using var key = System.Security.Cryptography.ECDsa.Create(new System.Security.Cryptography.ECParameters { Curve = System.Security.Cryptography.ECCurve.NamedCurves.nistP256, Q = new() { X = point[1..33], Y = point[33..] } });
        var jwt = push.Header(new("https://fcm.googleapis.com/x"))["vapid t=".Length..].Split(',')[0].Split('.');
        Assert.True(key.VerifyData(System.Text.Encoding.ASCII.GetBytes($"{jwt[0]}.{jwt[1]}"), Microsoft.IdentityModel.Tokens.Base64UrlEncoder.DecodeBytes(jwt[2]), System.Security.Cryptography.HashAlgorithmName.SHA256));
    }

    [Fact]
    public async Task Budget_and_limit_are_saved_and_logged()
    {
        var u = await UserWithGroup();
        Assert.Equal(HttpStatusCode.NoContent, (await u.Http.PutAsJsonAsync($"/groups/{u.Group}/budget", new { amountCents = 500000 })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await u.Http.PutAsJsonAsync($"/groups/{u.Group}/people/{u.Person}/limit", new { amountCents = 200000 })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await u.Http.PutAsJsonAsync($"/groups/{u.Group}/budget", new { amountCents = 0 })).StatusCode);
        var g = await u.Http.GetFromJsonAsync<JsonElement>($"/groups/{u.Group}?byMonth=true");
        Assert.Equal((500000, 200000), (g.GetProperty("budgetCents").GetInt32(), g.GetProperty("people")[0].GetProperty("limitCents").GetInt32()));
        Assert.Equal(HttpStatusCode.NoContent, (await u.Http.PutAsJsonAsync($"/groups/{u.Group}/budget", new { amountCents = (long?)null })).StatusCode);
        Assert.Equal(JsonValueKind.Null, (await u.Http.GetFromJsonAsync<JsonElement>($"/groups/{u.Group}")).GetProperty("budgetCents").ValueKind);
        var kinds = (await u.Http.GetFromJsonAsync<JsonElement>($"/groups/{u.Group}/activity")).EnumerateArray().Select(a => a.GetProperty("kind").GetString()).ToList();
        Assert.Equal(2, kinds.Count(k => k == "budget_set"));
        Assert.Contains("person_limit_set", kinds);
    }
}
