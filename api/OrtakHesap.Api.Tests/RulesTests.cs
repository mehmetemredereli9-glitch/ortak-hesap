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

    static byte[] Box(string major, params string[] compatible)
    {
        byte[] body = [.. "ftyp"u8, .. Encoding.ASCII.GetBytes(major), 0, 0, 0, 0, .. compatible.SelectMany(Encoding.ASCII.GetBytes)];
        return [0, 0, 0, (byte)(body.Length + 4), .. body, .. new byte[20]];
    }

    [Fact]
    public void Receipt_type_comes_from_the_content()
    {
        Assert.Equal("image/heic", ReceiptService.TypeOf(Box("heic", "mif1", "heic")));
        Assert.Equal("image/heic", ReceiptService.TypeOf(Box("mif1", "mif1", "heic")));
        Assert.Null(ReceiptService.TypeOf(Box("isom", "iso2", "mp41"))); // MP4
        Assert.Null(ReceiptService.TypeOf(Box("qt  "))); // MOV
        Assert.Null(ReceiptService.TypeOf(Box("avif", "mif1"))); // AVIF
        Assert.Null(ReceiptService.TypeOf(Box("mif1", "mif1", "avif")));
        Assert.Null(ReceiptService.TypeOf(Box("mp42", "heic"))); // video, uyumlu markada yalan söylüyor
        Assert.Null(ReceiptService.TypeOf([.. Box("mif1")[..16], .. "heic"u8])); // marka kutunun dışında
        Assert.Null(ReceiptService.TypeOf([0xFF, 0xFF, 0xFF, 0xFF, .. "ftypmif1"u8])); // yalan boy, kısa dosya
        Assert.Null(ReceiptService.TypeOf("RIFF1234WAVE"u8));
        Assert.Null(ReceiptService.TypeOf([]));
    }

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
        Assert.Equal(HttpStatusCode.BadRequest, await Put(Box("isom", "mp41"), "image/heic"));
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, await Put([0xFF, 0xD8, 0xFF, .. new byte[5 * 1024 * 1024]], "image/jpeg"));
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, await Put([], "image/jpeg"));
        Assert.Equal(HttpStatusCode.NoContent, await Put(Box("heic", "mif1"), "image/heic"));
    }

    // İş kuralları HTTP'ye bağlanmasın: servislerin imzasında ASP.NET tipi ve istek kullanıcısı bulunamaz.
    [Fact]
    public void Services_do_not_know_http()
    {
        Type[] services = [typeof(ExpenseCommands), typeof(ExpenseService), typeof(ReceiptService), typeof(GroupService), typeof(MembershipService), typeof(PeopleService)];
        static IEnumerable<Type> Flat(Type t) => t.GetGenericArguments().SelectMany(Flat).Append(t);
        var bad = services.SelectMany(s => s.GetMethods(BindingFlags.Static | BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.DeclaredOnly))
            .Where(m => m.GetParameters().Select(p => p.ParameterType).Append(m.ReturnType).SelectMany(Flat)
                .Any(t => t.Namespace!.StartsWith("Microsoft.AspNetCore") || t == typeof(System.Security.Claims.ClaimsPrincipal)))
            .Select(m => $"{m.DeclaringType!.Name}.{m.Name}").ToList();
        Assert.Empty(bad);
    }
}
