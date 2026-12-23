using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Reflection;
using System.Text;
using System.Text.Json;

namespace OrtakHesap.Api.Tests;

// Para, çakışma ve dosya kuralları.
public class RulesTests(Factory f) : IClassFixture<Factory>
{
    async Task<HttpClient> User(string name)
    {
        var c = f.CreateClient();
        var auth = await Json(await c.PostAsJsonAsync("/auth/register", new { email = $"{Guid.NewGuid():N}@ornek.com", password = "Guclu-Sifre-2026", name }));
        c.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", auth.GetProperty("token").GetString());
        return c;
    }
    static async Task<JsonElement> Json(HttpResponseMessage r) { r.EnsureSuccessStatusCode(); return await r.Content.ReadFromJsonAsync<JsonElement>(); }
    static Task<HttpResponseMessage> Save(HttpClient c, string g, string payer, string[] parts, long amount, long[]? shares = null, string kind = "expense", Guid? id = null) =>
        c.PostAsJsonAsync($"/groups/{g}/expenses", new { id = id ?? Guid.NewGuid(), title = "Kayıt", amountCents = amount, payerId = payer, participantIds = parts, kind, method = "card", category = "other", shares, confirmed = true });

    // İki kişi: grubu kuran Ayşe ve davetle katılan Bora. Ayrıca adı yazılı, hesapsız Can.
    async Task<(HttpClient A, HttpClient B, string G, string Ayse, string Bora, string Can)> House()
    {
        var (a, b) = (await User("Ayşe"), await User("Bora"));
        var g = (await Json(await a.PostAsJsonAsync("/groups", new { name = "Ev" }))).GetProperty("id").GetString()!;
        var can = (await Json(await a.PostAsJsonAsync($"/groups/{g}/people", new { name = "Can" }))).GetProperty("id").GetString()!;
        var code = (await Json(await a.PostAsync($"/groups/{g}/invite", null))).GetProperty("code").GetString();
        await Json(await b.PostAsJsonAsync("/groups/join", new { code }));
        var people = (await a.GetFromJsonAsync<JsonElement>($"/groups/{g}")).GetProperty("people").EnumerateArray().ToDictionary(p => p.GetProperty("name").GetString()!, p => p.GetProperty("id").GetString()!);
        return (a, b, g, people["Ayşe"], people["Bora"], can);
    }

    // Uygulamadaki hesabın aynısı (src/domain/settle.ts). Her kayıtta payların toplamı tutara eşit olmak zorunda.
    static async Task<Dictionary<string, long>> Balances(HttpClient c, string g)
    {
        var group = await c.GetFromJsonAsync<JsonElement>($"/groups/{g}");
        var total = group.GetProperty("people").EnumerateArray().ToDictionary(p => p.GetProperty("id").GetString()!, _ => 0L);
        foreach (var e in group.GetProperty("expenses").EnumerateArray())
        {
            var (amount, ids) = (e.GetProperty("amountCents").GetInt64(), e.GetProperty("participantIds").EnumerateArray().Select(x => x.GetString()!).ToArray());
            var shares = e.GetProperty("shares").ValueKind == JsonValueKind.Null
                ? ids.Select((_, i) => amount / ids.Length + (i < amount % ids.Length ? 1 : 0)).ToArray()
                : e.GetProperty("shares").EnumerateArray().Select(x => x.GetInt64()).ToArray();
            Assert.Equal(amount, shares.Sum());
            total[e.GetProperty("payerId").GetString()!] += amount;
            for (var i = 0; i < ids.Length; i++) total[ids[i]] -= shares[i];
        }
        Assert.Equal(0, total.Values.Sum());
        return total;
    }

    [Fact]
    public async Task No_cent_is_lost_in_random_splits_or_when_two_people_are_merged()
    {
        var h = await House();
        var random = new Random(2026); // sabit tohum: kırılırsa aynı veriyle tekrarlanır
        string[] all = [h.Ayse, h.Bora, h.Can];
        for (var i = 0; i < 40; i++)
        {
            var parts = random.GetItems(all, 3).Distinct().ToArray();
            var amount = random.NextInt64(1, 1_000_000);
            long[]? shares = null;
            if (i % 2 == 0)
            {
                shares = new long[parts.Length];
                var left = amount;
                for (var p = 1; p < parts.Length; p++) left -= shares[p] = random.NextInt64(0, left + 1);
                shares[0] = left;
                long[] wrong = [shares[0] + 1, .. shares[1..]];
                Assert.Equal(HttpStatusCode.BadRequest, (await Save(h.A, h.G, all[i % 3], parts, amount, wrong)).StatusCode); // bir kuruş fazlası bile reddedilir
            }
            (await Save(h.A, h.G, all[i % 3], parts, amount, shares)).EnsureSuccessStatusCode();
        }
        var before = await Balances(h.A, h.G);

        // Bora "Can benim" der: iki kişinin kayıtları birleşir, paraları toplanır, Ayşe'ninki değişmez.
        (await h.B.PostAsync($"/groups/{h.G}/people/{h.Can}/claim", null)).EnsureSuccessStatusCode();
        var after = await Balances(h.A, h.G);
        Assert.Equal(before[h.Ayse], after[h.Ayse]);
        Assert.Equal(before[h.Bora] + before[h.Can], after[h.Can]);
    }

    // Ayşe internetsizken harcama ekler; o sırada Bora başka cihazdan ödeme girer, düzeltir ya da siler. Ayşe'nin kaydı sonra gelir.
    [Theory]
    [InlineData("düzelt")]
    [InlineData("sil")]
    public async Task Offline_expense_and_a_settlement_changed_meanwhile_both_count(string change)
    {
        var h = await House();
        (await Save(h.A, h.G, h.Ayse, [h.Ayse, h.Bora], 10000)).EnsureSuccessStatusCode(); // Bora 50 ₺ borçlu
        var pay = Guid.NewGuid();
        (await Save(h.B, h.G, h.Bora, [h.Ayse], 5000, kind: "settlement", id: pay)).EnsureSuccessStatusCode();

        var url = $"/groups/{h.G}/expenses/{pay}";
        if (change == "sil") (await h.B.DeleteAsync($"{url}?version=0")).EnsureSuccessStatusCode();
        else (await h.B.PutAsJsonAsync(url, new { title = "Ödeme", amountCents = 2000, payerId = h.Bora, participantIds = new[] { h.Ayse }, kind = "settlement", method = "cash", category = "other", version = 0 })).EnsureSuccessStatusCode();
        var paid = change == "sil" ? 0 : 2000;

        var offline = Guid.NewGuid();
        for (var i = 0; i < 2; i++) (await Save(h.A, h.G, h.Ayse, [h.Ayse, h.Bora], 3001, id: offline)).EnsureSuccessStatusCode(); // cevap kayboldu, yeniden gönderildi

        var b = await Balances(h.B, h.G);
        Assert.Equal(-(5000 + 1500 - paid), b[h.Bora]); // artan kuruş ilk kişide: Ayşe 1501, Bora 1500
        Assert.Equal(5000 + 1500 - paid, b[h.Ayse]);

        // Ayşe aynı ödemeyi eski hâliyle düzeltmeye kalkarsa Bora'nın değişikliği ezilmez.
        var stale = await h.A.PutAsJsonAsync(url, new { title = "Ödeme", amountCents = 9000, payerId = h.Bora, participantIds = new[] { h.Ayse }, kind = "settlement", method = "cash", category = "other", version = 0 });
        Assert.Equal(change == "sil" ? HttpStatusCode.NotFound : HttpStatusCode.Conflict, stale.StatusCode);
        Assert.Equal(b, await Balances(h.A, h.G));
    }

    // Cihaz cevabı alamadan yeniden gönderirse iki istek aynı anda sunucuda olabilir: ikisi de başarı alır, tek kayıt oluşur.
    [Theory]
    [InlineData("expense")]
    [InlineData("settlement")]
    public async Task Same_id_sent_at_the_same_moment_is_saved_once_without_an_error(string kind)
    {
        var h = await House();
        for (var round = 0; round < 8; round++)
        {
            var id = Guid.NewGuid();
            var all = await Task.WhenAll(Enumerable.Range(0, 6).Select(_ => Save(h.A, h.G, h.Bora, [h.Ayse], 700, kind: kind, id: id)));
            Assert.All(all, r => Assert.Equal(HttpStatusCode.OK, r.StatusCode));
        }
        Assert.Equal(8, (await h.A.GetFromJsonAsync<JsonElement>($"/groups/{h.G}")).GetProperty("expenses").GetArrayLength());
    }

    // Aynı kimlik aynı anda iki ayrı gruba yazılamaz: biri kazanır, diğeri 409 alır.
    [Fact]
    public async Task Same_id_in_two_groups_goes_to_only_one()
    {
        var (x, y) = (await House(), await House());
        for (var round = 0; round < 8; round++)
        {
            var id = Guid.NewGuid();
            var both = await Task.WhenAll(Save(x.A, x.G, x.Ayse, [x.Bora], 700, id: id), Save(y.A, y.G, y.Ayse, [y.Bora], 700, id: id));
            Assert.Equal([200, 409], both.Select(r => (int)r.StatusCode).Order());
        }
    }

    // Kişi silinirken ona harcama yazılırsa biri kazanır; ikisi de olmaz, sunucu hatası da çıkmaz.
    [Fact]
    public async Task Person_deleted_while_an_expense_is_added_never_breaks_the_books()
    {
        var h = await House();
        for (var round = 0; round < 12; round++)
        {
            var p = (await Json(await h.A.PostAsJsonAsync($"/groups/{h.G}/people", new { name = $"Geçici {round}" }))).GetProperty("id").GetString()!;
            var add = Save(h.A, h.G, h.Ayse, [h.Ayse, p], 1001);
            var delete = h.B.DeleteAsync($"/groups/{h.G}/people/{p}");
            await Task.WhenAll(add, delete);
            Assert.True((int)(await add).StatusCode < 500 && (int)(await delete).StatusCode < 500, $"{(await add).StatusCode} {(await delete).StatusCode}");
            Assert.NotEqual((await add).IsSuccessStatusCode, (await delete).IsSuccessStatusCode);
        }
        await Balances(h.A, h.G);
    }

    // Biri kişileri birleştirirken diğeri harcama yazarsa da toplam korunur.
    [Fact]
    public async Task Expenses_written_during_a_merge_are_not_lost()
    {
        for (var round = 0; round < 4; round++)
        {
            var h = await House();
            (await Save(h.A, h.G, h.Bora, [h.Ayse, h.Bora, h.Can], 10000)).EnsureSuccessStatusCode();
            var writes = Enumerable.Range(0, 6).Select(i => Save(h.A, h.G, h.Ayse, [h.Ayse, i % 2 == 0 ? h.Bora : h.Can], 1000)).ToArray();
            var merge = h.B.PostAsync($"/groups/{h.G}/people/{h.Can}/claim", null);
            await Task.WhenAll([.. writes, merge]);
            Assert.DoesNotContain(await Task.WhenAll(writes), r => (int)r.StatusCode >= 500);
            Assert.True((int)(await merge).StatusCode < 500, (await merge).StatusCode.ToString());
            var saved = (await Task.WhenAll(writes)).Count(r => r.IsSuccessStatusCode);
            var b = await Balances(h.A, h.G);
            Assert.Equal(saved * 500 - 3334, b[h.Ayse]); // Ayşe'nin hesabı birleşmeden etkilenmez
        }
    }

    [Fact]
    public void Receipt_type_comes_from_the_content()
    {
        static byte[] Heic(string major, params string[] compatible) => Images.Heic(major, compatible);
        Assert.Equal("image/heic", ImageFormat.TypeOf(Heic("heic", "mif1", "heic")));
        Assert.Equal("image/heic", ImageFormat.TypeOf(Heic("mif1", "mif1", "heic")));
        Assert.Null(ImageFormat.TypeOf(Heic("isom", "iso2", "mp41"))); // MP4
        Assert.Null(ImageFormat.TypeOf(Heic("qt  "))); // MOV
        Assert.Null(ImageFormat.TypeOf(Heic("avif", "mif1"))); // AVIF
        Assert.Null(ImageFormat.TypeOf(Heic("mif1", "mif1", "avif")));
        Assert.Null(ImageFormat.TypeOf(Heic("mp42", "heic"))); // video, uyumlu markada yalan söylüyor
        Assert.Null(ImageFormat.TypeOf([0xFF, 0xFF, 0xFF, 0xFF, .. "ftypmif1"u8])); // yalan boy, kısa dosya
        Assert.Null(ImageFormat.TypeOf("RIFF1234WAVE"u8));
        Assert.Null(ImageFormat.TypeOf([]));
        Assert.Equal("image/webp", ImageFormat.TypeOf(Images.Webp()));
        Assert.Equal("image/png", ImageFormat.TypeOf(File.ReadAllBytes(Path.Combine(Root, "assets/favicon.png")))); // gerçek dosya
        Assert.Equal("image/jpeg", ImageFormat.TypeOf([.. Images.Jpeg(), 1, 2, 3])); // bazı telefonlar sona kendi verisini ekler
    }

    // Yarım kalan dosya resim sayılmaz: hangi baytta kesilirse kesilsin ne kabul edilir ne de sunucu hata verir.
    [Fact]
    public void Truncated_or_random_files_are_never_accepted()
    {
        foreach (var image in new[] { Images.Jpeg(), Images.Png(), Images.Webp(), Images.Heic() })
        {
            Assert.NotNull(ImageFormat.TypeOf(image));
            for (var n = 0; n < image.Length; n++) Assert.Null(ImageFormat.TypeOf(image.AsSpan(0, n)));
        }
        var rnd = new Random(7);
        for (var i = 0; i < 20000; i++) // bozuk kutu boyları sonsuz döngüye ya da taşmaya yol açmasın
        {
            var image = (i % 4) switch { 0 => Images.Jpeg(), 1 => Images.Png(), 2 => Images.Webp(), _ => Images.Heic() };
            for (var k = 0; k < 4; k++) image[rnd.Next(image.Length)] = (byte)rnd.Next(256);
            ImageFormat.TypeOf(image);
        }
    }

    // Birkaç yüz baytlık dosyanın içinde dev resim: açan telefonu kilitlerdi.
    [Fact]
    public void Decompression_bombs_and_empty_sizes_are_refused()
    {
        Assert.Null(ImageFormat.TypeOf(Images.Jpeg(width: 60000, height: 60000)));
        Assert.Null(ImageFormat.TypeOf(Images.Png(uint.MaxValue, uint.MaxValue)));
        Assert.Null(ImageFormat.TypeOf(Images.Webp(16000, 16000)));
        Assert.Null(ImageFormat.TypeOf(Images.Heic(width: 100000, height: 100000)));
        Assert.Null(ImageFormat.TypeOf(Images.Jpeg(width: 0)));
        Assert.NotNull(ImageFormat.TypeOf(Images.Jpeg(width: 8160, height: 6120))); // 50 MP telefon fotoğrafı
    }

    static string Root => Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../../../../.."));

    [Fact]
    public async Task Video_named_as_heic_and_oversized_file_are_refused()
    {
        var h = await House();
        var e = (await Json(await Save(h.A, h.G, h.Ayse, [h.Ayse], 100))).GetProperty("id").GetString();
        async Task<HttpStatusCode> Put(byte[] file, string type)
        {
            var body = new ByteArrayContent(file);
            body.Headers.ContentType = new(type);
            return (await h.A.PutAsync($"/groups/{h.G}/expenses/{e}/receipt", body)).StatusCode;
        }
        Assert.Equal(HttpStatusCode.BadRequest, await Put(Images.Heic("isom", ["mp41"]), "image/heic"));
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, await Put(Images.Jpeg(5 * 1024 * 1024 + 1), "image/jpeg"));
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, await Put([], "image/jpeg"));
        Assert.Equal(HttpStatusCode.NoContent, await Put(Images.Heic(), "image/heic"));
    }

    // Arada istenmeyen ay varsa o gelmez; ay sınırındaki kayıt doğru aya düşer.
    [Fact]
    public async Task Requested_months_only_and_boundaries_are_exact()
    {
        var h = await House();
        foreach (var at in new[] { "2026-07-31T23:59:59Z", "2026-08-01T00:00:00Z", "2026-08-31T23:59:59Z", "2026-09-01T00:00:00Z", "2026-10-15T00:00:00Z" })
            (await h.A.PostAsJsonAsync($"/groups/{h.G}/expenses", new { id = Guid.NewGuid(), date = at, title = at, amountCents = 100, payerId = h.Ayse, participantIds = new[] { h.Bora, h.Ayse }, kind = "expense", method = "card", category = "market" })).EnsureSuccessStatusCode();
        async Task<string[]> Titles(string months) => (await h.A.GetFromJsonAsync<JsonElement>($"/groups/{h.G}/expenses?months={months}")).GetProperty("expenses").EnumerateArray().Select(e => e.GetProperty("title").GetString()![..10]).ToArray();
        Assert.Equal(["2026-08-31", "2026-08-01"], await Titles("2026-08"));
        Assert.Equal(["2026-09-01", "2026-08-31", "2026-08-01"], await Titles("2026-09,2026-08"));
        Assert.Equal(["2026-10-15", "2026-08-31", "2026-08-01"], await Titles("2026-08,2026-10"));
        var one = (await h.A.GetFromJsonAsync<JsonElement>($"/groups/{h.G}/expenses?months=2026-10")).GetProperty("expenses")[0];
        Assert.Equal([h.Bora, h.Ayse], one.GetProperty("participantIds").EnumerateArray().Select(p => p.GetString())); // sıra korunur: kuruş farkı sıraya göre dağılır
    }

    // İş kuralları HTTP'ye bağlanmasın: servislerin imzasında ASP.NET tipi ve istek kullanıcısı bulunamaz.
    [Fact]
    public void Services_do_not_know_http()
    {
        Type[] services = [typeof(ExpenseCommands), typeof(ExpenseService), typeof(ReceiptService), typeof(ImageFormat), typeof(GroupService), typeof(MembershipService), typeof(PeopleService)];
        static IEnumerable<Type> Flat(Type t) => t.GetGenericArguments().SelectMany(Flat).Append(t);
        var bad = services.SelectMany(s => s.GetMethods(BindingFlags.Static | BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.DeclaredOnly))
            .Where(m => m.GetParameters().Select(p => p.ParameterType).Append(m.ReturnType).SelectMany(Flat)
                .Any(t => t.Namespace!.StartsWith("Microsoft.AspNetCore") || t == typeof(System.Security.Claims.ClaimsPrincipal)))
            .Select(m => $"{m.DeclaringType!.Name}.{m.Name}").ToList();
        Assert.Empty(bad);
    }
}
