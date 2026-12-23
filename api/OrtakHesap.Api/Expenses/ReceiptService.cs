using Microsoft.EntityFrameworkCore;

namespace OrtakHesap.Api;

// Fişler veritabanında durur, ücretsiz planda toplam yer 512 MB: fişler dolunca harcama kaydı durmasın diye yer ayrılır.
public sealed record ReceiptQuota(long Total, long Group, long Demo);

// Fiş kuralları: tür, boyut ve ayrılan yer.
public static class ReceiptService
{
    internal const int MaxBytes = 5 * 1024 * 1024;

    // Yalnız durağan HEIC. MP4, MOV ve AVIF de "ftyp" ile başlar; ayıran, dosyanın bildirdiği markadır.
    // mif1 (genel resim kabı) tek başına yetmez: AVIF de onu yazar.
    static readonly string[] heicBrands = ["heic", "heix", "heim", "heis"];

    internal static async Task<Result> Save(Guid groupId, Guid id, byte[] bytes, Guid uid, AppDb db, ReceiptQuota quota)
    {
        var e = await db.Expenses.FirstOrDefaultAsync(x => x.Id == id && x.GroupId == groupId);
        if (e is null) return Result.NotFound();
        if (bytes.Length is 0 or > MaxBytes) return Result.TooLarge("Fiş boş veya 5 MB'tan büyük");
        // Tür içerikten belirlenir: telefon PNG'yi de image/jpeg diye gönderebiliyor, bildirilen türe güvenilmez.
        if (TypeOf(bytes) is not { } type) return Result.Invalid("Dosya geçerli bir resim değil");
        await using var tx = await OneAtATime(db, "fis"); // aynı anda gelen yüklemeler sınırı birlikte aşmasın
        var others = db.Expenses.Where(x => x.Receipt != null && x.Id != id); // değiştirilen fişin eskisi sayılmaz
        var demo = await Demo.Users(db).AnyAsync(x => db.Members.Any(m => m.GroupId == groupId && m.UserId == x.Id));
        if (await others.Where(x => x.GroupId == groupId).SumAsync(x => (long)x.Receipt!.Length) + bytes.Length > (demo ? quota.Demo : quota.Group))
            return Result.TooLarge(demo ? "Demo grubunun fiş alanı doldu." : "Grubun fiş alanı doldu. Yeni fiş için eski bir kaydı silin.");
        if (await others.SumAsync(x => (long)x.Receipt!.Length) + bytes.Length > quota.Total)
            return Result.TooLarge("Fiş alanı şu an dolu. Harcamalar kaydedilmeye devam eder.");
        // Kanıt sessizce değişmesin: eski fişin yerine yenisi konunca geçmişe yazılır (ilk ekleme listede zaten görünür).
        if (e.Receipt is not null) Log(db, groupId, uid, "receipt_changed", e.Title);
        (e.Receipt, e.ReceiptType) = (bytes, type);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Result.Done;
    }

    // Dosyanın ilk baytlarından gerçek türü; kabul edilen bir resim değilse null.
    public static string? TypeOf(ReadOnlySpan<byte> b)
    {
        if (b is [0xFF, 0xD8, 0xFF, ..]) return "image/jpeg";
        if (b is [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, ..]) return "image/png";
        if (b.Length < 12) return null;
        if (b[..4].SequenceEqual("RIFF"u8) && b[8..12].SequenceEqual("WEBP"u8)) return "image/webp";
        return b[4..8].SequenceEqual("ftyp"u8) && IsHeic(b) ? "image/heic" : null;
    }

    // ftyp kutusu: 4 bayt boy, "ftyp", ana marka, 4 bayt sürüm, sonra uyumlu markalar.
    static bool IsHeic(ReadOnlySpan<byte> b)
    {
        if (Listed(b[8..12])) return true;
        if (!b[8..12].SequenceEqual("mif1"u8)) return false; // ana marka başka bir biçim (video, AVIF)
        var end = (int)Math.Min(System.Buffers.Binary.BinaryPrimitives.ReadUInt32BigEndian(b), (uint)b.Length);
        for (var i = 16; i + 4 <= end; i += 4) if (Listed(b.Slice(i, 4))) return true;
        return false;

        static bool Listed(ReadOnlySpan<byte> brand) => heicBrands.Contains(System.Text.Encoding.ASCII.GetString(brand));
    }
}
