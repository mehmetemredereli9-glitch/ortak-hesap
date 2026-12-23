using System.Diagnostics;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit.Abstractions;

namespace OrtakHesap.Api.Tests;

// Büyük grup: 100 kişi, 10.000 ve 100.000 harcama, harcama başına 5 katılımcı satırı. Yalnız PostgreSQL'de koşar (CI ve TEST_POSTGRES).
// Sınırlar geniş: amaç makineyi ölçmek değil, eksik indeks ya da N+1 gibi kat kat yavaşlamayı yakalamak.
public class PerformanceTests(Factory f, ITestOutputHelper output) : IClassFixture<Factory>
{
    [Theory]
    [InlineData(10_000, 50)] // kayıt sayısı, iki kayıt arası dakika
    [InlineData(100_000, 5)]
    public async Task Big_group_stays_fast(int count, int minutes)
    {
        if (Environment.GetEnvironmentVariable("TEST_POSTGRES") is not { Length: > 0 }) return;
        var http = f.CreateClient();
        var auth = await (await http.PostAsJsonAsync("/auth/register", new { email = $"{Guid.NewGuid():N}@test.com", password = "gizli-sifre-1", name = "Ölçüm" })).Content.ReadFromJsonAsync<JsonElement>();
        http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", auth.GetProperty("token").GetString());
        var gid = (await (await http.PostAsJsonAsync("/groups", new { name = "Büyük" })).Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        var uid = auth.GetProperty("userId").GetGuid();

        using var scope = f.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDb>();
        db.Database.SetCommandTimeout(120);
        await db.Database.OpenConnectionAsync(); // geçici tablolar aynı bağlantıda kalsın
        Report($"== {count} harcama");
        // Başka 200 küçük grubun kaydı da var: indeks olmasa bütün tablo taranırdı.
        await db.Database.ExecuteSqlAsync($"""
            INSERT INTO "People" ("Id","GroupId","Name","Left","CreatedAt") SELECT gen_random_uuid(), {gid}, 'Kişi ' || n, false, now() FROM generate_series(1, 99) n;
            DROP TABLE IF EXISTS p, x, g;
            CREATE TEMP TABLE p AS SELECT "Id" id, row_number() OVER () - 1 n FROM "People" WHERE "GroupId" = {gid};
            CREATE TEMP TABLE x AS SELECT gen_random_uuid() id, n FROM generate_series(0, {count - 1}) n;
            INSERT INTO "Expenses" ("Id","GroupId","Title","AmountCents","PayerId","Kind","Method","Category","Date","Version")
              SELECT x.id, {gid}, 'Harcama ' || x.n, 1000 + x.n, p.id, 'expense', 'card', 'market', now() - x.n * {minutes} * interval '1 minute', 0 FROM x JOIN p ON p.n = x.n % 100;
            INSERT INTO "Participants" ("ExpenseId","PersonId","Pos") SELECT x.id, p.id, k FROM x CROSS JOIN generate_series(0, 4) k JOIN p ON p.n = (x.n + k * 7) % 100;
            INSERT INTO "Activities" ("Id","GroupId","UserId","At","Kind","Title") SELECT gen_random_uuid(), {gid}, {uid}, now() - x.n * interval '1 hour', 'expense_added', 'Harcama' FROM x;
            CREATE TEMP TABLE g AS SELECT gen_random_uuid() id, gen_random_uuid() pid FROM generate_series(1, 200);
            INSERT INTO "Groups" ("Id","Name") SELECT id, 'Diğer' FROM g;
            INSERT INTO "People" ("Id","GroupId","Name","Left","CreatedAt") SELECT pid, id, 'A', false, now() FROM g;
            INSERT INTO "Expenses" ("Id","GroupId","Title","AmountCents","PayerId","Kind","Method","Category","Date","Version")
              SELECT gen_random_uuid(), id, 'x', 100, pid, 'expense', 'card', 'market', now() - n * interval '1 day', 0 FROM g CROSS JOIN generate_series(1, 200) n;
            ANALYZE;
            """);

        var url = $"/groups/{gid}";
        var summary = await http.GetFromJsonAsync<JsonElement>($"{url}?byMonth=true");
        var (tag, month) = (summary.GetProperty("tag").GetString()!, summary.GetProperty("months")[1].GetProperty("month").GetString()!);
        Assert.Equal(count, summary.GetProperty("months").EnumerateArray().Sum(m => m.GetProperty("count").GetInt32()));

        var scale = count / 10_000;
        await Measure("Grup özeti (değişiklik var)", $"{url}?byMonth=true", 1500 * scale);
        await Measure("Yoklama (değişiklik yok)", $"{url}?byMonth=true&since={Uri.EscapeDataString(tag)}", 300);
        await Measure("Bir ayın harcamaları", $"{url}/expenses?months={month}", 1000 * scale);
        // GitHub makinesinin hızı koşudan koşuya değişiyor (5,5 sn görüldü); sınır yalnız büyük gerilemeyi yakalar, asıl süreler docs/performans.md.
        await Measure("Bütün harcamalar (ilk açılış)", url, 10_000 * scale);
        await Measure("Geçmiş, ilk sayfa", $"{url}/activity", 500);
        await Measure("Geçmiş, eski sayfa", $"{url}/activity?before={Uri.EscapeDataString(DateTime.UtcNow.AddDays(-400).ToString("O"))}", 500);
        await Measure("CSV", $"{url}/export.csv", 5000 * scale);

        // Yük: aynı anda 20 kullanıcı yokluyor.
        var clock = Stopwatch.StartNew();
        var times = await Task.WhenAll(Enumerable.Range(0, 20).Select(async _ =>
        {
            var list = new List<double>();
            for (var i = 0; i < 10; i++) { var t = Stopwatch.StartNew(); (await http.GetAsync($"{url}?byMonth=true&since={Uri.EscapeDataString(tag)}")).EnsureSuccessStatusCode(); list.Add(t.Elapsed.TotalMilliseconds); }
            return list;
        }));
        var all = times.SelectMany(x => x).Order().ToList();
        Report($"Eşzamanlı 20 yoklama: {200 / clock.Elapsed.TotalSeconds:0} istek/sn, p50 {all[100]:0} ms, p95 {all[190]:0} ms");
        Assert.True(all[190] < 2000 * scale);

        foreach (var (name, sql) in new[]
        {
            ("Harcama sayısı (tag)", $"""SELECT count(*) FROM "Expenses" WHERE "GroupId" = '{gid}' AND "Receipt" IS NOT NULL"""),
            ("Geçmiş sayısı (tag)", $"""SELECT count(*) FROM "Activities" WHERE "GroupId" = '{gid}'"""),
            ("Aylık harcama", $"""SELECT * FROM "Expenses" WHERE "GroupId" = '{gid}' AND "Date" >= '{month}-01Z' AND "Date" < '{DateTime.Parse(month + "-01").AddMonths(1):yyyy-MM-dd}Z'"""),
        })
        {
#pragma warning disable EF1003 // sabit sorgular, dışarıdan girdi yok
            var plan = await db.Database.SqlQueryRaw<string>("EXPLAIN (ANALYZE, BUFFERS) " + sql).ToListAsync();
#pragma warning restore EF1003
            Report($"-- {name}\n   " + string.Join("\n   ", plan));
        }

        async Task Measure(string name, string path, int limit)
        {
            var ms = new List<double>();
            var bytes = 0;
            for (var i = 0; i < (bytes > 10_000_000 ? 4 : 11); i++) // on megabaytlık liste birkaç kez yeter
            {
                var t = Stopwatch.StartNew();
                bytes = (await http.GetByteArrayAsync(path)).Length;
                ms.Add(t.Elapsed.TotalMilliseconds);
            }
            var sorted = ms.Skip(1).Order().ToList(); // ilki ısınma
            var median = sorted[sorted.Count / 2];
            Report($"{name}: p50 {median:0} ms, p95 {sorted[(int)(sorted.Count * .95)]:0} ms, {bytes / 1024} KB");
            Assert.True(median < limit, $"{name} {median:0} ms sürdü (sınır {limit})");
        }
        void Report(string line)
        {
            output.WriteLine(line);
            if (Environment.GetEnvironmentVariable("PERF_REPORT") is { Length: > 0 } file) File.AppendAllText(file, line + "\n");
        }
    }

    // Yazma yükü: 20 istemci aynı gruba aynı anda yazar. Hiçbiri kaybolmamalı, çift yazılmamalı, 500 dönmemeli.
    [Fact]
    public async Task Concurrent_writes_are_all_saved_once()
    {
        if (Environment.GetEnvironmentVariable("TEST_POSTGRES") is not { Length: > 0 }) return;
        var http = f.CreateClient();
        var auth = await (await http.PostAsJsonAsync("/auth/register", new { email = $"{Guid.NewGuid():N}@test.com", password = "gizli-sifre-1", name = "Yük" })).Content.ReadFromJsonAsync<JsonElement>();
        http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", auth.GetProperty("token").GetString());
        var url = $"/groups/{(await (await http.PostAsJsonAsync("/groups", new { name = "Yazma" })).Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid()}";
        var me = (await http.GetFromJsonAsync<JsonElement>(url)).GetProperty("people")[0].GetProperty("id").GetGuid();
        object Req(Guid? id, long cents, int? version = null) => new { id, title = "Yük", amountCents = cents, payerId = me, participantIds = new[] { me }, kind = "expense", method = "card", category = "market", version };

        var clock = Stopwatch.StartNew();
        var times = (await Task.WhenAll(Enumerable.Range(0, 20).Select(async _ =>
        {
            var list = new List<double>();
            for (var i = 0; i < 10; i++)
            {
                var (id, t) = (Guid.NewGuid(), Stopwatch.StartNew());
                (await http.PostAsJsonAsync($"{url}/expenses", Req(id, 100))).EnsureSuccessStatusCode();
                list.Add(t.Elapsed.TotalMilliseconds);
                if (i == 0) (await http.PostAsJsonAsync($"{url}/expenses", Req(id, 100))).EnsureSuccessStatusCode(); // cevabı kaybolan isteğin tekrarı
            }
            return list;
        }))).SelectMany(x => x).Order().ToList();
        var line = $"Eşzamanlı 20 yazma: {220 / clock.Elapsed.TotalSeconds:0} istek/sn, p50 {times[100]:0} ms, p95 {times[190]:0} ms";
        output.WriteLine(line);
        if (Environment.GetEnvironmentVariable("PERF_REPORT") is { Length: > 0 } file) File.AppendAllText(file, line + "\n");
        Assert.True(times[190] < 10_000, line); // geniş: CI makinesinin hızı değişken, asıl süre docs/performans.md

        var saved = (await http.GetFromJsonAsync<JsonElement>(url)).GetProperty("expenses");
        Assert.Equal((200, 20_000L), (saved.GetArrayLength(), saved.EnumerateArray().Sum(e => e.GetProperty("amountCents").GetInt64())));

        // 20 kişi aynı kaydı aynı anda düzenler: biri kazanır, diğerleri 409 alır.
        var one = $"{url}/expenses/{saved[0].GetProperty("id").GetGuid()}";
        var edits = await Task.WhenAll(Enumerable.Range(1, 20).Select(n => http.PutAsJsonAsync(one, Req(null, 1000 + n, 0))));
        Assert.Single(edits, r => r.IsSuccessStatusCode);
        Assert.Equal(19, edits.Count(r => (int)r.StatusCode == 409));
    }
}
