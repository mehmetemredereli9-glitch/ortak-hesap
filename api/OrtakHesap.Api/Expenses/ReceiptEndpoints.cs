using System.Security.Claims;
using Microsoft.EntityFrameworkCore;

namespace OrtakHesap.Api;

// Fiş fotoğrafları. Kurallar ReceiptService içinde.
public static class ReceiptEndpoints
{
    static readonly string[] imageTypes = ["image/jpeg", "image/png", "image/webp", "image/heic"];

    public static void MapReceipts(this RouteGroupBuilder grp, IConfiguration config)
    {
        var quota = new ReceiptQuota(config.GetValue("Receipts:TotalBytes", 250L * 1024 * 1024),
            config.GetValue("Receipts:GroupBytes", 50L * 1024 * 1024), config.GetValue("Receipts:DemoBytes", 5L * 1024 * 1024), config.GetValue("Receipts:UserBytes", 50L * 1024 * 1024));

        grp.MapPut("/expenses/{id:guid}/receipt", async (Guid groupId, Guid id, HttpRequest req, ClaimsPrincipal u, AppDb db) =>
        {
            if (!await db.Expenses.AnyAsync(x => x.Id == id && x.GroupId == groupId)) return Result.NotFound(); // gövdeyi okumadan
            var type = req.ContentType?.Split(';')[0].Trim().ToLowerInvariant();
            if (type is null || !imageTypes.Contains(type)) return Result.Invalid("Fiş JPEG, PNG, WEBP veya HEIC olmalı");
            if (req.ContentLength > ReceiptService.MaxBytes) return Result.TooLarge("Fiş en fazla 5 MB olabilir");
            using var ms = new MemoryStream();
            await req.Body.CopyToAsync(ms); // boyu bildirilmeyen gövdeyi Kestrel 6 MB'ta keser
            return await ReceiptService.Save(groupId, id, ms.ToArray(), UserId(u), db, quota);
        });

        grp.MapGet("/expenses/{id:guid}/receipt", async (Guid groupId, Guid id, HttpResponse res, AppDb db) =>
        {
            var receipt = await db.Expenses.Where(x => x.Id == id && x.GroupId == groupId).Select(x => new { x.Receipt!.Bytes, x.Receipt.Type }).FirstOrDefaultAsync();
            if (receipt?.Bytes is null) return Results.NotFound();
            res.Headers.XContentTypeOptions = "nosniff";
            return Results.File(receipt.Bytes, receipt.Type);
        });
    }
}
