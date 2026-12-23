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
}
