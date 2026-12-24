using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace OrtakHesap.Api.Tests;

// Kod incelemesinde bulunan hatalar geri gelmesin.
public class ReviewTests(DemoFactory f) : IClassFixture<DemoFactory>
{
    const string Pw = "Guclu-Sifre-2026";
    static string NewEmail() => $"{Guid.NewGuid():N}@ornek.com";
    static async Task<JsonElement> Json(HttpResponseMessage r) => await r.Content.ReadFromJsonAsync<JsonElement>();

    async Task<HttpClient> Member(string name)
    {
        var c = f.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = false });
        var r = await Json(await c.PostAsJsonAsync("/auth/register", new { email = NewEmail(), password = Pw, name }));
        c.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", r.GetProperty("token").GetString());
        return c;
    }

    [Fact]
    public async Task A_browser_never_gets_the_token_in_the_body()
    {
        var c = f.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = false });
        var email = NewEmail();
        string? cookie = null;
        async Task<JsonElement> Post(string url, object? body)
        {
            var m = new HttpRequestMessage(HttpMethod.Post, url) { Content = body is null ? null : JsonContent.Create(body) };
            m.Headers.Add("Origin", "https://ortak-hesap.example");
            if (cookie is not null) m.Headers.Add("Cookie", cookie);
            var r = await c.SendAsync(m);
            Assert.Equal(HttpStatusCode.OK, r.StatusCode);
            cookie = r.Headers.GetValues("Set-Cookie").Single().Split(';')[0];
            return await Json(r);
        }
        (string, object?)[] calls = [("/auth/register", new { email, password = Pw, name = "Ali" }), ("/auth/login", new { email, password = Pw }),
            ("/auth/renew", null), ("/me/password", new { current = Pw, @new = Pw + "x" }), ("/auth/demo", null)];
        foreach (var (url, body) in calls)
        {
            var answer = await Post(url, body);
            Assert.False(answer.TryGetProperty("token", out _), url);
            Assert.True(answer.TryGetProperty("userId", out _), url);
        }
    }

    [Fact]
    public async Task A_repeated_add_succeeds_even_if_a_person_was_deleted_meanwhile()
    {
        var c = await Member("Ali");
        var g = (await Json(await c.PostAsJsonAsync("/groups", new { name = "Ev" }))).GetProperty("id").GetString();
        var me = (await c.GetFromJsonAsync<JsonElement>($"/groups/{g}")).GetProperty("people")[0].GetProperty("id").GetString();
        var can = (await Json(await c.PostAsJsonAsync($"/groups/{g}/people", new { name = "Can" }))).GetProperty("id").GetString();
        var body = new { id = Guid.NewGuid(), title = "Market", amountCents = 10000, payerId = me, participantIds = new[] { me, can }, kind = "expense", method = "card", category = "market" };
        Assert.Equal(HttpStatusCode.OK, (await c.PostAsJsonAsync($"/groups/{g}/expenses", body)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await c.PostAsync($"/groups/{g}/people/{can}/claim", null)).StatusCode); // Can artık yok
        Assert.Equal(HttpStatusCode.OK, (await c.PostAsJsonAsync($"/groups/{g}/expenses", body)).StatusCode); // cevabı kaybolmuştu
        Assert.Single((await c.GetFromJsonAsync<JsonElement>($"/groups/{g}")).GetProperty("expenses").EnumerateArray());
    }

    [Fact]
    public async Task Simultaneous_registrations_with_one_email_give_one_account_and_no_server_error()
    {
        var email = NewEmail();
        var all = await Task.WhenAll(Enumerable.Range(0, 6).Select(_ => f.CreateClient().PostAsJsonAsync("/auth/register", new { email, password = Pw, name = "Ali" })));
        Assert.Equal([200, 409, 409, 409, 409, 409], all.Select(r => (int)r.StatusCode).Order());
        Assert.Equal("email_taken", (await Json(all.First(r => !r.IsSuccessStatusCode))).GetProperty("code").GetString());
    }

    [Fact]
    public async Task Simultaneous_email_changes_to_one_address_give_no_server_error()
    {
        var (a, b, email) = (await Member("Ali"), await Member("Veli"), NewEmail());
        var all = await Task.WhenAll(new[] { a, b }.Select(c => c.PostAsJsonAsync("/me/email", new { email, password = Pw })));
        Assert.Equal([204, 409], all.Select(r => (int)r.StatusCode).Order());
    }

    [Fact]
    public async Task One_connection_cannot_use_up_all_demos()
    {
        using var small = f.WithWebHostBuilder(b => b.UseSetting("Demo:PerIpPerDay", "2"));
        var c = small.CreateClient();
        foreach (var expected in new[] { 200, 200, 429 }) Assert.Equal(expected, (int)(await c.PostAsync("/auth/demo", null)).StatusCode);
    }

    [Fact]
    public async Task Nobody_can_sign_in_to_a_demo_account_with_a_password()
    {
        await f.CreateClient().PostAsync("/auth/demo", null);
        using var scope = f.Services.CreateScope();
        var emails = await Demo.Users(scope.ServiceProvider.GetRequiredService<AppDb>()).Select(u => u.Email).Take(3).ToListAsync();
        Assert.Equal(3, emails.Count);
        foreach (var email in emails)
            foreach (var password in new[] { "", " ", "demo" })
                Assert.Equal(HttpStatusCode.Unauthorized, (await f.CreateClient().PostAsJsonAsync("/auth/login", new { email, password })).StatusCode);
    }

    // Fiş harcamayla aynı satırda durur: düzenleme onu okumaz, silmez.
    [Fact]
    public async Task Editing_an_expense_keeps_its_receipt_and_does_not_load_it()
    {
        var c = await Member("Ali");
        var g = (await Json(await c.PostAsJsonAsync("/groups", new { name = "Ev" }))).GetProperty("id").GetString();
        var me = (await c.GetFromJsonAsync<JsonElement>($"/groups/{g}")).GetProperty("people")[0].GetProperty("id").GetString();
        object Body(long cents) => new { title = "Market", amountCents = cents, payerId = me, participantIds = new[] { me }, kind = "expense", method = "card", category = "market" };
        var id = (await Json(await c.PostAsJsonAsync($"/groups/{g}/expenses", Body(100)))).GetProperty("id").GetString();
        var photo = new ByteArrayContent(Images.Png());
        photo.Headers.ContentType = new("image/png");
        Assert.Equal(HttpStatusCode.NoContent, (await c.PutAsync($"/groups/{g}/expenses/{id}/receipt", photo)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await c.PutAsJsonAsync($"/groups/{g}/expenses/{id}", Body(200))).StatusCode);
        Assert.Equal(Images.Png(), await c.GetByteArrayAsync($"/groups/{g}/expenses/{id}/receipt"));
        using var scope = f.Services.CreateScope();
        var saved = await scope.ServiceProvider.GetRequiredService<AppDb>().Expenses.Include(e => e.Participants).SingleAsync(e => e.Id == Guid.Parse(id!));
        Assert.Null(saved.Receipt);
        Assert.Equal(HttpStatusCode.NoContent, (await c.DeleteAsync($"/groups/{g}/expenses/{id}")).StatusCode);
    }

    async Task<(string Group, string Me)> Group(HttpClient c)
    {
        var g = (await Json(await c.PostAsJsonAsync("/groups", new { name = "Ev" }))).GetProperty("id").GetString()!;
        return (g, (await c.GetFromJsonAsync<JsonElement>($"/groups/{g}")).GetProperty("people")[0].GetProperty("id").GetString()!);
    }

    [Fact]
    public async Task A_deleted_name_also_disappears_from_groups_left_earlier()
    {
        var (ali, bora) = (await Member("Ali"), await Member("Bora"));
        var (g, _) = await Group(ali);
        var code = (await Json(await ali.PostAsync($"/groups/{g}/invite", null))).GetProperty("code").GetString();
        (await bora.PostAsJsonAsync("/groups/join", new { code })).EnsureSuccessStatusCode();
        (await bora.PostAsync($"/groups/{g}/leave", null)).EnsureSuccessStatusCode();
        var tag = (await ali.GetFromJsonAsync<JsonElement>($"/groups/{g}")).GetProperty("tag").GetString();
        Assert.Equal(HttpStatusCode.NoContent, (await bora.PostAsJsonAsync("/me/delete", new { password = Pw, removeName = true })).StatusCode);
        var after = await ali.GetAsync($"/groups/{g}?since={Uri.EscapeDataString(tag!)}");
        Assert.Equal(HttpStatusCode.OK, after.StatusCode); // 204 gelseydi Ali'nin cihazı eski adı gösterirdi
        Assert.DoesNotContain("Bora", await after.Content.ReadAsStringAsync());
    }

    [Theory]
    [InlineData("/me/password")]
    [InlineData("/me/email")]
    [InlineData("/me/delete")]
    public async Task Guessing_the_password_inside_a_session_is_slowed_down(string url)
    {
        var c = await Member("Ali");
        Task<HttpResponseMessage> Try(string pw) => c.PostAsJsonAsync(url, new { current = pw, password = pw, @new = Pw + "x", email = NewEmail() });
        for (var i = 0; i < LoginGuard.PerIp; i++) Assert.Equal(HttpStatusCode.BadRequest, (await Try("yanlis-sifre")).StatusCode);
        Assert.Equal(HttpStatusCode.TooManyRequests, (await Try(Pw)).StatusCode); // doğrusu da bekler: deneyen sonucu öğrenemez
    }

    [Fact]
    public async Task A_record_older_than_a_year_is_refused_instead_of_moved_to_today()
    {
        var c = await Member("Ali");
        var (g, me) = await Group(c);
        Task<HttpResponseMessage> Add(DateTime date) => c.PostAsJsonAsync($"/groups/{g}/expenses", new { title = "Market", amountCents = 100, payerId = me, participantIds = new[] { me }, kind = "expense", method = "card", category = "market", date });
        Assert.Equal("date_out_of_range", (await Json(await Add(DateTime.UtcNow.AddDays(-400)))).GetProperty("code").GetString());
        Assert.Equal(HttpStatusCode.OK, (await Add(DateTime.UtcNow.AddDays(2))).StatusCode); // cihazın saati ileri: şimdi yazılır
        var saved = (await c.GetFromJsonAsync<JsonElement>($"/groups/{g}")).GetProperty("expenses").EnumerateArray().Single();
        Assert.True(saved.GetProperty("date").GetDateTime() < DateTime.UtcNow.AddMinutes(1));
    }

    [Fact]
    public async Task Creating_a_group_twice_with_one_id_gives_one_group()
    {
        var c = await Member("Ali");
        var body = new { id = Guid.NewGuid(), name = "Tatil" };
        var all = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => c.PostAsJsonAsync("/groups", body)));
        Assert.All(all, r => Assert.Equal(HttpStatusCode.OK, r.StatusCode));
        Assert.Single((await c.GetFromJsonAsync<JsonElement>("/groups")).EnumerateArray());
        Assert.Equal(HttpStatusCode.Conflict, (await (await Member("Bora")).PostAsJsonAsync("/groups", body)).StatusCode);
    }

    [Fact]
    public async Task Foreign_currency_is_kept_with_its_rate_and_checked()
    {
        var c = await Member("Ali");
        var (g, me) = await Group(c);
        object Body(long amount, string? currency = "USD", long? original = 2000, long? rate = 412_500, string kind = "expense", string title = "Otel") =>
            new { title, amountCents = amount, currency, originalCents = original, rateE4 = rate, payerId = me, participantIds = new[] { me }, kind, method = "card", category = "other" };
        var list = $"/groups/{g}/expenses";
        foreach (var bad in new[] { Body(82_501), Body(82_500, "XXX"), Body(82_500, rate: null), Body(82_500, original: 0), Body(82_500, rate: -1), Body(82_500, rate: long.MaxValue) })
            Assert.Equal("currency_invalid", (await Json(await c.PostAsJsonAsync(list, bad))).GetProperty("code").GetString());

        var url = $"{list}/{(await Json(await c.PostAsJsonAsync(list, Body(82_500)))).GetProperty("id").GetString()}";
        async Task<(long, string?, long?, long?, int)> Saved()
        {
            var e = (await c.GetFromJsonAsync<JsonElement>($"/groups/{g}")).GetProperty("expenses").EnumerateArray().Single();
            long? N(string k) => e.GetProperty(k).ValueKind == JsonValueKind.Null ? null : e.GetProperty(k).GetInt64();
            return (e.GetProperty("amountCents").GetInt64(), e.GetProperty("currency").GetString(), N("originalCents"), N("rateE4"), e.GetProperty("version").GetInt32());
        }
        async Task Edit(object body) => Assert.Equal(HttpStatusCode.NoContent, (await c.PutAsJsonAsync(url, body)).StatusCode);
        Assert.Equal((82_500, "USD", 2000L, 412_500L, 0), await Saved());
        await Edit(Body(82_500)); // aynısı: geçmişe satır düşmez, sürüm artmaz
        Assert.Equal((82_500, "USD", 2000L, 412_500L, 0), await Saved());
        await Edit(Body(80_000, rate: 400_000));
        Assert.Equal((80_000, "USD", 2000L, 400_000L, 1), await Saved());
        var log = (await c.GetStringAsync($"/groups/{g}/activity"));
        Assert.Contains("41,25", log);
        await Edit(Body(80_000, null, null, null, title: "Otel odası")); // eski uygulama yalnız adı değiştirdi: döviz kalır
        Assert.Equal((80_000, "USD", 2000L, 400_000L, 2), await Saved());
        Assert.Contains("20,00;USD;40,00", await c.GetStringAsync($"/groups/{g}/export.csv"));
        await Edit(Body(90_000, null, null, null)); // eski uygulama tutarı değiştirdi: döviz artık doğru değil
        Assert.Equal((90_000, null, null, null, 3), await Saved());
        await Edit(Body(82_500));
        await Edit(Body(82_500, "TRY", null, null)); // kullanıcı ₺'ye çevirdi
        Assert.Equal((82_500, null, null, null, 5), await Saved());
    }

    // İstemcideki toLira ile aynı örnekler (src/domain/currency.test.ts).
    [Theory]
    [InlineData(2000, 400_000, 80_000)]
    [InlineData(1, 15_000, 2)]
    [InlineData(1, 14_999, 1)]
    [InlineData(99_999_999_999, 9_999, 99_989_999_999)]
    [InlineData(9_007_199_254, 99_999_999, 90_071_991_639_280)]
    public void Conversion_rounds_like_the_app(long cents, long rate, long lira) => Assert.Equal(lira, ExpenseService.ToLira(cents, rate));

    // Silinen hesabın e-postası önceden bilinemez: grup arkadaşı o adresle kayıt olup silmeyi engelleyemesin.
    [Fact]
    public async Task Nobody_can_block_an_account_deletion_by_taking_its_placeholder_address()
    {
        var a = await Member("Ali");
        var id = (await Json(await a.GetAsync("/me"))).GetProperty("id").GetGuid();
        await f.CreateClient().PostAsJsonAsync("/auth/register", new { email = $"silindi-{id:N}@silindi.invalid", password = Pw, name = "Engel" });
        Assert.Equal(HttpStatusCode.NoContent, (await a.PostAsJsonAsync("/me/delete", new { password = Pw })).StatusCode);
    }

    [Fact]
    public async Task Null_character_is_refused_and_a_carriage_return_does_not_break_the_csv()
    {
        var a = await Member("Ali");
        Assert.Equal(HttpStatusCode.BadRequest, (await a.PostAsJsonAsync("/groups", new { name = "a\0b" })).StatusCode);
        var g = (await Json(await a.PostAsJsonAsync("/groups", new { name = "Ev" }))).GetProperty("id").GetString();
        var me = (await Json(await a.GetAsync($"/groups/{g}"))).GetProperty("people")[0].GetProperty("id").GetString();
        Assert.True((await a.PostAsJsonAsync($"/groups/{g}/expenses", new { title = "Ekmek\r=1+1", amountCents = 100, payerId = me, participantIds = new[] { me }, kind = "expense", method = "cash", category = "market" })).IsSuccessStatusCode);
        Assert.Contains("\"Ekmek\r=1+1\"", await a.GetStringAsync($"/groups/{g}/export.csv"));
    }
}
