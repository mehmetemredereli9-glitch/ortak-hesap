using System.Security.Claims;
using Microsoft.EntityFrameworkCore;

namespace OrtakHesap.Api;

// Fiş fotoğrafları.
public static class ReceiptEndpoints
{
    static readonly string[] imageTypes = ["image/jpeg", "image/png", "image/webp", "image/heic"];
    const int MaxReceiptBytes = 5 * 1024 * 1024;

    public static void MapReceipts(this RouteGroupBuilder grp, IConfiguration config)
    {
        // Fişler veritabanında durur, ücretsiz planda toplam yer 512 MB: fişler dolunca harcama kaydı durmasın diye yer ayrılır.
        var receiptTotal = config.GetValue("Receipts:TotalBytes", 250L * 1024 * 1024);
        var receiptPerGroup = config.GetValue("Receipts:GroupBytes", 50L * 1024 * 1024);
        var receiptPerDemo = config.GetValue("Receipts:DemoBytes", 5L * 1024 * 1024);

        grp.MapPut("/expenses/{id:guid}/receipt", async (Guid groupId, Guid id, HttpRequest req, ClaimsPrincipal u, AppDb db) =>
        {
            var e = await db.Expenses.FirstOrDefaultAsync(x => x.Id == id && x.GroupId == groupId);
            if (e is null) return Results.NotFound();
            var type = req.ContentType?.Split(';')[0].Trim().ToLowerInvariant();
            if (type is null || !imageTypes.Contains(type)) return Error("Fiş JPEG, PNG, WEBP veya HEIC olmalı");
            if (req.ContentLength > MaxReceiptBytes) return Error("Fiş en fazla 5 MB olabilir", 413);
            using var ms = new MemoryStream();
            await req.Body.CopyToAsync(ms);
            if (ms.Length is 0 or > MaxReceiptBytes) return Error("Fiş boş veya 5 MB'tan büyük", 413);
            var bytes = ms.ToArray();
            // Tür içerikten belirlenir: telefon PNG'yi de image/jpeg diye gönderebiliyor, bildirilen türe güvenilmez.
            type = imageTypes.FirstOrDefault(t => MatchesType(bytes, t));
            if (type is null) return Error("Dosya geçerli bir resim değil");
            await using (var tx = await OneAtATime(db, "fis")) // aynı anda gelen yüklemeler sınırı birlikte aşmasın
            {
                var others = db.Expenses.Where(x => x.Receipt != null && x.Id != id); // değiştirilen fişin eskisi sayılmaz
                var demo = await Demo.Users(db).AnyAsync(x => db.Members.Any(m => m.GroupId == groupId && m.UserId == x.Id));
                if (await others.Where(x => x.GroupId == groupId).SumAsync(x => (long)x.Receipt!.Length) + bytes.Length > (demo ? receiptPerDemo : receiptPerGroup))
                    return Error(demo ? "Demo grubunun fiş alanı doldu." : "Grubun fiş alanı doldu. Yeni fiş için eski bir kaydı silin.", 413);
                if (await others.SumAsync(x => (long)x.Receipt!.Length) + bytes.Length > receiptTotal)
                    return Error("Fiş alanı şu an dolu. Harcamalar kaydedilmeye devam eder.", 413);
                // Kanıt sessizce değişmesin: eski fişin yerine yenisi konunca geçmişe yazılır (ilk ekleme listede zaten görünür).
                if (e.Receipt is not null) Log(db, groupId, UserId(u), "receipt_changed", e.Title);
                e.Receipt = bytes;
                e.ReceiptType = type;
                await db.SaveChangesAsync();
                await tx.CommitAsync();
            }
            return Results.NoContent();
        });

        grp.MapGet("/expenses/{id:guid}/receipt", async (Guid groupId, Guid id, HttpResponse res, AppDb db) =>
        {
            var e = await db.Expenses.FirstOrDefaultAsync(x => x.Id == id && x.GroupId == groupId);
            if (e?.Receipt is null) return Results.NotFound();
            res.Headers.XContentTypeOptions = "nosniff";
            return Results.File(e.Receipt, e.ReceiptType);
        });
    }

    // Content-Type istemcinin beyanı; dosyanın ilk baytları gerçekten o resim türü mü?
    static bool MatchesType(byte[] b, string type) => type switch
    {
        "image/jpeg" => b is [0xFF, 0xD8, 0xFF, ..],
        "image/png" => b is [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, ..],
        "image/webp" => b.Length >= 12 && b.AsSpan(0, 4).SequenceEqual("RIFF"u8) && b.AsSpan(8, 4).SequenceEqual("WEBP"u8),
        "image/heic" => b.Length >= 12 && b.AsSpan(4, 4).SequenceEqual("ftyp"u8),
        _ => false,
    };
}
