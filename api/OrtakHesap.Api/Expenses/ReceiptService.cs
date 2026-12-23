using Microsoft.EntityFrameworkCore;

namespace OrtakHesap.Api;

// Fişler veritabanında durur, ücretsiz planda toplam yer 512 MB: fişler dolunca harcama kaydı durmasın diye yer ayrılır.
public sealed record ReceiptQuota(long Total, long Group, long Demo, long User);

// Fiş kuralları: tür, boyut ve ayrılan yer.
public static class ReceiptService
{
    internal const int MaxBytes = 5 * 1024 * 1024;

    internal static async Task<Result> Save(Guid groupId, Guid id, byte[] bytes, Guid uid, AppDb db, ReceiptQuota quota)
    {
        if (bytes.Length is 0 or > MaxBytes) return Result.TooLarge("Fiş boş veya 5 MB'tan büyük");
        // Tür içerikten belirlenir: telefon PNG'yi de image/jpeg diye gönderebiliyor, bildirilen türe güvenilmez.
        if (ImageFormat.TypeOf(bytes) is not { } type) return Result.Invalid("Dosya geçerli bir resim değil");
        await using var tx = await OneAtATime(db, "fis"); // aynı anda gelen yüklemeler sınırı birlikte aşmasın
        var e = await db.Expenses.Where(x => x.Id == id && x.GroupId == groupId).Select(x => new { x.Title, HasReceipt = x.Receipt!.Bytes != null }).FirstOrDefaultAsync();
        if (e is null) return Result.NotFound();
        var others = db.Expenses.Where(x => x.Receipt!.Bytes != null && x.Id != id); // değiştirilen fişin eskisi sayılmaz
        var demo = await Demo.Users(db).AnyAsync(x => db.Members.Any(m => m.GroupId == groupId && m.UserId == x.Id));
        if (await others.Where(x => x.GroupId == groupId).SumAsync(x => (long)x.Receipt!.Bytes!.Length) + bytes.Length > (demo ? quota.Demo : quota.Group))
            return Result.TooLarge(demo ? "Demo grubunun fiş alanı doldu." : "Grubun fiş alanı doldu. Yeni fiş için eski bir kaydı silin.");
        // Çok grup açan tek kişi herkesin alanını dolduramasın.
        if (await others.Where(x => x.Receipt!.By == uid).SumAsync(x => (long)x.Receipt!.Bytes!.Length) + bytes.Length > quota.User)
            return Result.TooLarge("Sana ayrılan fiş alanı doldu. Yeni fiş için eklediğin eski bir fişin kaydını sil.");
        if (await others.SumAsync(x => (long)x.Receipt!.Bytes!.Length) + bytes.Length > quota.Total)
            return Result.TooLarge("Fiş alanı şu an dolu. Harcamalar kaydedilmeye devam eder.");
        // Kanıt sessizce değişmesin: eski fişin yerine yenisi konunca geçmişe yazılır (ilk ekleme listede zaten görünür).
        if (e.HasReceipt) Log(db, groupId, uid, "receipt_changed", e.Title);
        // Düz SQL: fiş harcamayla aynı satırda; eskisi okunmadan yazılır.
        if (await db.Database.ExecuteSqlAsync($"UPDATE \"Expenses\" SET \"Receipt\" = {bytes}, \"ReceiptType\" = {type}, \"ReceiptBy\" = {uid} WHERE \"Id\" = {id}") == 0) return Result.NotFound(); // bu sırada silindi
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Result.Done;
    }
}
