using System.Data.Common;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;
using OrtakHesap.Api;

namespace OrtakHesap.Api.Tests;

// Birinci istek tabloyu (yazılmazsa harcamaları) okuduğu anda ikincisini araya sokar. Kilit varsa ikinci bekler, yoksa birincinin elindeki veri eskir.
public class Gate : DbCommandInterceptor
{
    Func<Task>? between;
    string table = "Expenses";
    public void Arm(Func<Task> second, string on = "Expenses") => (table, between) = (on, second);

    public override async ValueTask<DbDataReader> ReaderExecutedAsync(DbCommand command, CommandExecutedEventData eventData, DbDataReader result, CancellationToken cancellationToken = default)
    {
        if (command.CommandText.Contains($"FROM \"{table}\"") && Interlocked.Exchange(ref between, null) is { } second)
            await Task.WhenAny(second(), Task.Delay(700, CancellationToken.None)); // kilitte beklerse birinci yoluna devam eder
        return result;
    }

    // Verilen parçayı taşıyan ilk yazma komutu veritabanına varmadan patlar.
    string? failOn;
    public void FailOn(string sql) => failOn = sql;

    public override ValueTask<InterceptionResult<int>> NonQueryExecutingAsync(DbCommand command, CommandEventData eventData, InterceptionResult<int> result, CancellationToken cancellationToken = default)
    {
        if (failOn is { } sql && command.CommandText.Contains(sql)) { failOn = null; throw new InvalidOperationException("deneme: bağlantı koptu"); }
        return new(result);
    }
}

public class RaceFactory : Factory
{
    public readonly Gate Gate = new();
    protected override void ConfigureWebHost(Microsoft.AspNetCore.Hosting.IWebHostBuilder builder)
    {
        base.ConfigureWebHost(builder);
        builder.ConfigureTestServices(s => s.ConfigureDbContext<AppDb>(o => o.AddInterceptors(Gate)).ConfigureDbContext<PgDb>(o => o.AddInterceptors(Gate)));
    }
}

public class RaceTests(RaceFactory f) : IClassFixture<RaceFactory>
{
    static async Task<JsonElement> Json(HttpResponseMessage r) => await r.Content.ReadFromJsonAsync<JsonElement>();

    // claim: kişi birleştirme ("bu benim"); harcamanın kişisi değişir, sürümü artar.
    [Theory]
    [InlineData("edit", "delete", 204, 409)]
    [InlineData("edit", "edit", 204, 204)] // aynı düzenlemenin tekrarı: bir kez uygulanır
    [InlineData("delete", "edit", 204, 404)]
    [InlineData("delete", "delete", 204, 404)]
    [InlineData("claim", "delete", 204, 409)]
    [InlineData("delete", "claim", 204, 204)]
    [InlineData("claim", "edit", 204, 400)]
    [InlineData("edit", "claim", 204, 204)]
    [InlineData("dispute", "dispute", 204, 409)]
    [InlineData("dispute", "edit", 204, 204)]
    [InlineData("edit", "dispute", 204, 204)]
    [InlineData("dispute", "delete", 204, 204)]
    [InlineData("delete", "dispute", 204, 404)]
    public async Task The_first_one_wins_and_nothing_is_lost(string first, string second, int firstStatus, int secondStatus)
    {
        var c = f.CreateClient();
        var auth = await Json(await c.PostAsJsonAsync("/auth/register", new { email = $"{Guid.NewGuid():N}@ornek.com", password = "Guclu-Sifre-2026", name = "Ali" }));
        c.DefaultRequestHeaders.Authorization = new("Bearer", auth.GetProperty("token").GetString());
        var g = (await Json(await c.PostAsJsonAsync("/groups", new { name = "Ev" }))).GetProperty("id").GetString();
        var me = (await c.GetFromJsonAsync<JsonElement>($"/groups/{g}")).GetProperty("people")[0].GetProperty("id").GetString();
        var can = (await Json(await c.PostAsJsonAsync($"/groups/{g}/people", new { name = "Can" }))).GetProperty("id").GetString();
        object Body(long amount) => new { title = "Market", amountCents = amount, payerId = me, participantIds = new[] { me, can }, kind = "expense", method = "card", category = "market", version = 0 };
        var url = $"/groups/{g}/expenses/{(await Json(await c.PostAsJsonAsync($"/groups/{g}/expenses", Body(10000)))).GetProperty("id").GetString()}";
        Task<HttpResponseMessage> Send(string op) => op switch
        {
            "edit" => c.PutAsJsonAsync(url, Body(15000)),
            "delete" => c.DeleteAsync($"{url}?version=0"),
            "claim" => c.PostAsync($"/groups/{g}/people/{can}/claim", null),
            _ => c.PostAsJsonAsync($"{url}/dispute", new { note = "Yanlış" }),
        };

        Task<HttpResponseMessage>? other = null;
        f.Gate.Arm(() => other = Send(second));
        var one = await Send(first);
        Assert.NotNull(other);
        var two = await other;
        Assert.Equal((firstStatus, secondStatus), ((int)one.StatusCode, (int)two.StatusCode));

        bool Did(string op) => first == op && one.IsSuccessStatusCode || second == op && two.IsSuccessStatusCode;
        var left = (await c.GetFromJsonAsync<JsonElement>($"/groups/{g}")).GetProperty("expenses").EnumerateArray().ToArray();
        Assert.Equal(Did("delete") ? 0 : 1, left.Length);
        if (left.Length == 0) return;
        Assert.Equal(Did("edit") ? 15000 : 10000, left[0].GetProperty("amountCents").GetInt64());
        Assert.Equal(Did("claim") ? can : me, left[0].GetProperty("payerId").GetString());
        Assert.Equal(Did("dispute"), left[0].GetProperty("dispute").ValueKind == JsonValueKind.Object);
        if (first == "edit" && second == "edit") Assert.Equal(1, left[0].GetProperty("version").GetInt32());
    }

    async Task<HttpClient> Member(string name)
    {
        var c = f.CreateClient();
        var auth = await Json(await c.PostAsJsonAsync("/auth/register", new { email = $"{Guid.NewGuid():N}@ornek.com", password = "Guclu-Sifre-2026", name }));
        c.DefaultRequestHeaders.Authorization = new("Bearer", auth.GetProperty("token").GetString());
        return c;
    }

    // Katılan kodu okudu, kilidi beklerken kod geçersiz oldu: üye çıkarıldı ya da grup silindi.
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task A_code_cancelled_while_joining_no_longer_works(bool removed)
    {
        var (owner, guest) = (await Member("Ali"), await Member("Bora"));
        var g = (await Json(await owner.PostAsJsonAsync("/groups", new { name = "Ev" }))).GetProperty("id").GetString();
        var code = (await Json(await owner.PostAsync($"/groups/{g}/invite", null))).GetProperty("code").GetString();
        if (removed) (await guest.PostAsJsonAsync("/groups/join", new { code })).EnsureSuccessStatusCode();
        var user = (await guest.GetFromJsonAsync<JsonElement>("/me")).GetProperty("id").GetString();
        var id = (await owner.GetFromJsonAsync<JsonElement>($"/groups/{g}")).GetProperty("people").EnumerateArray().LastOrDefault(p => p.GetProperty("userId").GetString() == user);
        HttpResponseMessage? cancelled = null;
        f.Gate.Arm(async () => cancelled = removed ? await owner.PostAsync($"/groups/{g}/people/{id.GetProperty("id").GetString()}/remove", null) : await owner.PostAsync($"/groups/{g}/leave?deleteGroup=true", null), "Invites");
        var join = await guest.PostAsJsonAsync("/groups/join", new { code });
        Assert.Equal((HttpStatusCode.NoContent, HttpStatusCode.NotFound), (cancelled!.StatusCode, join.StatusCode));
        Assert.Equal(HttpStatusCode.Forbidden, (await guest.GetAsync($"/groups/{g}")).StatusCode);
    }

    [Fact]
    public async Task Simultaneous_renewals_leave_one_valid_code()
    {
        var (owner, guest) = (await Member("Ali"), await Member("Bora"));
        var g = (await Json(await owner.PostAsJsonAsync("/groups", new { name = "Ev" }))).GetProperty("id").GetString();
        var answers = await Task.WhenAll(Enumerable.Range(0, 8).Select(_ => owner.PostAsync($"/groups/{g}/invite?renew=true", null)));
        var valid = 0;
        foreach (var a in answers)
            if ((await guest.PostAsJsonAsync("/groups/join/people", new { code = (await Json(a)).GetProperty("code").GetString() })).IsSuccessStatusCode) valid++;
        Assert.Equal(1, valid);
    }

    // Birleştirme on kadar komuttur: son adımda hata olursa öncekiler de geri alınmalı.
    [Fact]
    public async Task A_merge_that_fails_halfway_changes_nothing()
    {
        var c = f.CreateClient();
        var auth = await Json(await c.PostAsJsonAsync("/auth/register", new { email = $"{Guid.NewGuid():N}@ornek.com", password = "Guclu-Sifre-2026", name = "Ali" }));
        c.DefaultRequestHeaders.Authorization = new("Bearer", auth.GetProperty("token").GetString());
        var g = (await Json(await c.PostAsJsonAsync("/groups", new { name = "Ev" }))).GetProperty("id").GetString();
        var me = (await c.GetFromJsonAsync<JsonElement>($"/groups/{g}")).GetProperty("people")[0].GetProperty("id").GetString();
        var can = (await Json(await c.PostAsJsonAsync($"/groups/{g}/people", new { name = "Can" }))).GetProperty("id").GetString();
        await c.PostAsJsonAsync($"/groups/{g}/expenses", new { title = "Market", amountCents = 10001, payerId = me, participantIds = new[] { me, can }, kind = "expense", method = "card", category = "market" });
        await c.PostAsJsonAsync($"/groups/{g}/expenses", new { title = "Ödeme", amountCents = 500, payerId = can, participantIds = new[] { me }, kind = "settlement", method = "cash", category = "other" });
        async Task<string> State() => await c.GetStringAsync($"/groups/{g}") + await c.GetStringAsync($"/groups/{g}/activity");

        var before = await State();
        f.Gate.FailOn("DELETE FROM \"People\"");
        Assert.Equal(HttpStatusCode.InternalServerError, (await c.PostAsync($"/groups/{g}/people/{can}/claim", null)).StatusCode);
        Assert.Equal(before, await State());

        Assert.Equal(HttpStatusCode.NoContent, (await c.PostAsync($"/groups/{g}/people/{can}/claim", null)).StatusCode); // yeniden denenince olur
        var after = await c.GetFromJsonAsync<JsonElement>($"/groups/{g}");
        Assert.Equal(can, Assert.Single(after.GetProperty("people").EnumerateArray()).GetProperty("id").GetString());
        Assert.Equal(10001, Assert.Single(after.GetProperty("expenses").EnumerateArray()).GetProperty("amountCents").GetInt64());
    }
}
