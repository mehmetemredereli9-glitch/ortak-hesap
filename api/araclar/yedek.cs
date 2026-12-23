#:package Npgsql@10.0.4
// Yayındaki veritabanının yedeği ve geri yüklemesi (docs/yayin.md, Yedek). Bağlantı adresi DB_URL ortam değişkeninden okunur.
// Yedekler AES-256-GCM ile şifrelidir; anahtar YEDEK_ANAHTAR ortam değişkeninden okunur (base64, 32 bayt), dosyada durmaz.
//   dotnet run yedek.cs -- al <klasör>          → <klasör>/ortakhesap-<zaman>.zip.sifreli yazar, en yeni 30 yedeği tutar
//   dotnet run yedek.cs -- sifrele <klasör>     → eski sürümden kalan şifresiz .zip yedekleri şifreler, açılıp aynı çıkanın şifresizini siler
//   dotnet run yedek.cs -- coz <dosya>          → şifreyi çözüp yanına .zip yazar (incelemek için; işiniz bitince silin)
//   dotnet run yedek.cs -- isaretle son-yedek   → zamanı veritabanının açıklamasına yazar; /api/health/backup bunu gösterir
//   dotnet run yedek.cs -- yukle <dosya>        → yalnız BOŞ bir veritabanına yükler; şemayı önce API kurar (bir kez çalıştırın)
using System.IO.Compression;
using System.Security.Cryptography;
using Npgsql;

if (args is not [var command, var path] || command is not ("al" or "isaretle" or "yukle" or "sifrele" or "coz"))
{ Console.Error.WriteLine("Kullanım: al <klasör> | sifrele <klasör> | coz <dosya> | isaretle son-yedek | yukle <dosya>"); return 1; }

// Dosya: imza (4) + nonce (12) + doğrulama etiketi (16) + şifreli zip. Bir baytı değişen ya da yanlış anahtarla açılan dosya hata verir.
var magic = "OHY1"u8.ToArray();
byte[] Key()
{
    var k = Convert.FromBase64String(Environment.GetEnvironmentVariable("YEDEK_ANAHTAR") ?? throw new InvalidOperationException("YEDEK_ANAHTAR yok"));
    return k.Length == 32 ? k : throw new InvalidOperationException("YEDEK_ANAHTAR 32 bayt olmalı");
}
byte[] Encrypt(byte[] plain)
{
    var (nonce, tag, cipher) = (RandomNumberGenerator.GetBytes(12), new byte[16], new byte[plain.Length]);
    using var aes = new AesGcm(Key(), 16);
    aes.Encrypt(nonce, plain, cipher, tag, magic);
    return [.. magic, .. nonce, .. tag, .. cipher];
}
byte[] Open(string file)
{
    var b = File.ReadAllBytes(file);
    if (!b.AsSpan().StartsWith(magic)) return b; // şifresiz eski yedek
    var plain = new byte[b.Length - 32];
    using var aes = new AesGcm(Key(), 16);
    try { aes.Decrypt(b.AsSpan(4, 12), b.AsSpan(32), b.AsSpan(16, 16), plain, magic); }
    catch (AuthenticationTagMismatchException) { throw new InvalidOperationException("Yedek açılamadı: anahtar yanlış ya da dosya bozuk"); }
    return plain;
}
void Write(string file, byte[] content) // yarıda kesilen yazma tam dosya sanılmasın
{
    File.WriteAllBytes(file + ".yarim", content);
    File.Move(file + ".yarim", file, true);
}
if (command == "coz")
{
    var zipFile = path.EndsWith(".sifreli") ? path[..^8] : path + ".zip";
    Write(zipFile, Open(path));
    Console.WriteLine($"Açıldı: {zipFile}");
    return 0;
}
if (command == "sifrele")
{
    foreach (var plain in Directory.GetFiles(path, "ortakhesap-*.zip"))
    {
        var bytes = File.ReadAllBytes(plain);
        Write(plain + ".sifreli", Encrypt(bytes));
        if (!Open(plain + ".sifreli").AsSpan().SequenceEqual(bytes)) throw new InvalidOperationException($"{plain} şifrelenemedi");
        File.Delete(plain);
        Console.WriteLine($"Şifrelendi: {Path.GetFileName(plain)}");
    }
    return 0;
}
var url = new Uri(Environment.GetEnvironmentVariable("DB_URL") ?? throw new InvalidOperationException("DB_URL yok"));
var login = url.UserInfo.Split(':', 2);
await using var db = new NpgsqlConnection(new NpgsqlConnectionStringBuilder
{
    Host = url.Host, Port = url.Port > 0 ? url.Port : 5432, Database = url.AbsolutePath.Trim('/'),
    Username = Uri.UnescapeDataString(login[0]), Password = Uri.UnescapeDataString(login[1]), SslMode = url.IsLoopback ? SslMode.Prefer : SslMode.VerifyFull, // CI'da yerel PostgreSQL'in sertifikası yok
    CommandTimeout = 300,
}.ConnectionString);
await db.OpenAsync();
if (command == "isaretle")
{
    await using var c = new NpgsqlCommand($"COMMENT ON DATABASE \"{db.Database.Replace("\"", "\"\"")}\" IS 'son-yedek {DateTime.UtcNow:yyyy-MM-ddTHH:mm:ssZ}'", db);
    await c.ExecuteNonQueryAsync();
    return 0;
}
// Tek bir ana ait görüntü: yedek sürerken eklenen kayıt yarım girmesin.
await using var tx = await db.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead);

async Task<List<string>> Column(string sql)
{
    await using var r = await new NpgsqlCommand(sql, db, tx).ExecuteReaderAsync();
    var list = new List<string>();
    while (await r.ReadAsync()) list.Add(r.GetString(0));
    return list;
}
static string Q(string name) => $"\"{name.Replace("\"", "\"\"")}\"";
const string History = "__EFMigrationsHistory";
var tables = await Column("SELECT tablename::text FROM pg_tables WHERE schemaname = 'public' ORDER BY 1");
// Önce bağlı olunan tablo (ör. Users, sonra People): geri yüklerken yabancı anahtar hatası çıkmasın.
var links = (await Column("SELECT c.relname || '>' || p.relname FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid JOIN pg_class p ON p.oid = k.confrelid WHERE k.contype = 'f' AND c.oid <> p.oid"))
    .Select(x => x.Split('>')).ToList();
var order = new List<string>();
while (order.Count < tables.Count)
{
    var ready = tables.Except(order).Where(t => links.Where(l => l[0] == t).All(l => order.Contains(l[1]))).ToList();
    if (ready.Count == 0) throw new InvalidOperationException("Tablolar birbirine döngüsel bağlı");
    order.AddRange(ready);
}

if (command == "al")
{
    Directory.CreateDirectory(path);
    var file = Path.Combine(path, $"ortakhesap-{DateTime.Now:yyyyMMdd-HHmmss}.zip.sifreli");
    // Zip bellekte hazırlanır: şifresiz hâli diske hiç yazılmaz.
    // shortcut: veritabanı (ücretsiz planda en çok 512 MB) belleğe sığar; büyürse parça parça şifrelemeye geçilmeli.
    var memory = new MemoryStream();
    using (var zip = new ZipArchive(memory, ZipArchiveMode.Create, leaveOpen: true))
        foreach (var t in order)
        {
            var cols = string.Join(", ", (await Column($"SELECT column_name::text FROM information_schema.columns WHERE table_schema = 'public' AND table_name = '{t}' ORDER BY ordinal_position")).Select(Q));
            await using var w = new StreamWriter(zip.CreateEntry($"{t}.csv").Open());
            // Sıra sabit: PostgreSQL geri yüklenen satırı boş bulduğu sayfaya koyar, sırasız okununca aynı verinin iki yedeği farklı çıkıyordu.
            using var r = await db.BeginTextExportAsync($"COPY (SELECT {cols} FROM {Q(t)} ORDER BY {cols}) TO STDOUT (FORMAT csv, HEADER)");
            var buffer = new char[81920];
            for (int n; (n = await r.ReadAsync(buffer)) > 0;) await w.WriteAsync(buffer.AsMemory(0, n));
        }
    Write(file, Encrypt(memory.ToArray()));
    foreach (var old in Directory.GetFiles(path, "ortakhesap-*.zip.sifreli").OrderDescending().Skip(30)) File.Delete(old);
    Console.WriteLine($"Yedek alındı: {file} ({new FileInfo(file).Length / 1024} KB, {order.Count} tablo)");
    return 0;
}

using (var zip = new ZipArchive(new MemoryStream(Open(path))))
{
    string Read(string t) { using var r = new StreamReader((zip.GetEntry($"{t}.csv") ?? throw new InvalidOperationException($"Yedekte {t} yok")).Open()); return r.ReadToEnd(); }
    var saved = Read(History).Split('\n', StringSplitOptions.RemoveEmptyEntries).Skip(1).Select(l => l.Split(',')[0]).Order().ToList();
    if (!saved.SequenceEqual((await Column($"SELECT \"MigrationId\"::text FROM {Q(History)}")).Order()))
        throw new InvalidOperationException("Şema yedektekiyle aynı değil: API'nin yedeğin alındığı sürümünü bu veritabanında bir kez çalıştırın");
    if (zip.Entries.FirstOrDefault(e => !tables.Contains(Path.GetFileNameWithoutExtension(e.Name))) is { } extra)
        throw new InvalidOperationException($"Yedekteki {extra.Name} tablosu bu veritabanında yok");
    foreach (var t in order.Where(t => t != History))
    {
        if ((await Column($"SELECT 'x' FROM {Q(t)} LIMIT 1")).Count > 0) throw new InvalidOperationException($"{t} boş değil; yedek yalnız boş veritabanına yüklenir");
        using var r = new StreamReader(zip.GetEntry($"{t}.csv")!.Open());
        var header = await r.ReadLineAsync();
        await using var w = await db.BeginTextImportAsync($"COPY {Q(t)} ({string.Join(", ", header!.Split(',').Select(c => Q(c.Trim('"'))))}) FROM STDIN (FORMAT csv)");
        var buffer = new char[81920];
        for (int n; (n = await r.ReadAsync(buffer)) > 0;) await w.WriteAsync(buffer.AsMemory(0, n));
    }
}
await tx.CommitAsync(); // hata olursa hiçbir şey yüklenmemiş kalır
Console.WriteLine("Yedek yüklendi.");
return 0;
