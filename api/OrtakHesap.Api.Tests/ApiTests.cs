using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;

namespace OrtakHesap.Api.Tests;

public class Factory : WebApplicationFactory<Program>
{
    readonly string dbPath = Path.Combine(Path.GetTempPath(), $"ortakhesap-test-{Guid.NewGuid()}.db");

    protected override void ConfigureWebHost(Microsoft.AspNetCore.Hosting.IWebHostBuilder builder)
    {
        builder.UseSetting("Jwt:Key", "test-anahtari-en-az-32-bayt-uzunlugunda-olmali");
        builder.UseSetting("ConnectionStrings:Db", $"Data Source={dbPath};Pooling=False");
    }

    protected override void Dispose(bool disposing)
    {
        base.Dispose(disposing);
        File.Delete(dbPath);
    }
}

public class ApiTests(Factory f) : IClassFixture<Factory>
{
    async Task<HttpClient> User(string name = "Ali")
    {
        var c = f.CreateClient();
        var r = await c.PostAsJsonAsync("/auth/register", new { email = $"{Guid.NewGuid():N}@ornek.com", password = "12345678", name });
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
        Assert.Equal(HttpStatusCode.OK, (await c.PostAsJsonAsync("/auth/register", new { email, password = "12345678", name = "Ayşe" })).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await c.PostAsJsonAsync("/auth/register", new { email = email.ToUpperInvariant(), password = "12345678", name = "X" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await c.PostAsJsonAsync("/auth/register", new { email = "eposta-degil", password = "12345678", name = "X" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await c.PostAsJsonAsync("/auth/register", new { email = "a@b.com", password = "1234567", name = "X" })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await c.PostAsJsonAsync("/auth/login", new { email, password = "yanlis-sifre" })).StatusCode);

        var token = (await Json(await c.PostAsJsonAsync("/auth/login", new { email, password = "12345678" }))).GetProperty("token").GetString();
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
    public async Task Receipt_upload_and_get()
    {
        var a = await User();
        var g = await NewGroup(a);
        var me = FirstPerson(await Group(a, g));
        var e = (await Json(await AddExpense(a, g, me, [me]))).GetProperty("id").GetString();
        byte[] jpeg = [0xFF, 0xD8, 0xFF, 1, 2, 3];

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
    }
}
