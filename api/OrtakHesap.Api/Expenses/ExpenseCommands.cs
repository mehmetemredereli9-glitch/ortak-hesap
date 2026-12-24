using Microsoft.EntityFrameworkCore;

namespace OrtakHesap.Api;

// Harcama işlemleri: ekleme, düzenleme, silme, itiraz. Ortak kurallar ExpenseService içinde.
public static class ExpenseCommands
{
    internal static async Task<Result> Add(Guid groupId, ExpenseReq r, Guid uid, AppDb db, Push push)
    {
        await using var tx = await LockGroup(db, groupId);
        // Önce kimlik: kaydedilmiş harcama yeniden gelirse, arada bir kişi silinmiş olsa da "kabul edilmedi" denmesin.
        if (await AlreadyAdded(groupId, r.Id, db) is { } known) return known;
        if (await Invalid(groupId, r, db) is { } bad) return bad;
        var result = await AddExpense(groupId, r, uid, db);
        await tx.CommitAsync();
        if (result.Succeeded) push.Notify(groupId, uid); // reddedilen kayıt için bildirim gitmez
        return result;
    }

    // Düzenleme: fiş ve itiraz korunur, tarih yalnız gönderilirse değişir; tür değişmez (harcama ödemeye dönüşmez). Eski hâl geçmişte kalır.
    internal static async Task<Result> Edit(Guid groupId, Guid id, ExpenseReq r, Guid uid, AppDb db)
    {
        await using var tx = await LockGroup(db, groupId);
        var e = await db.Expenses.Include(x => x.Participants).FirstOrDefaultAsync(x => x.Id == id && x.GroupId == groupId);
        if (e is null) return Result.NotFound();
        if (r.Kind != e.Kind) return Result.Invalid("Kaydın türü değiştirilemez");
        if (await Invalid(groupId, r, db) is { } bad) return bad;
        var names = await Names(db, groupId);
        var (before, oldTitle, oldAmount) = (Describe(e, db, names), e.Title, e.AmountCents);
        if (r.Date is { } date)
        {
            if (!ValidDate(date.ToUniversalTime())) return Result.Invalid("Tarih bugün ya da son bir yıl içinde olmalı");
            e.Date = date.ToUniversalTime();
        }
        SetForeign(e, r); // tutardan önce: eski tutarla karşılaştırır
        (e.Title, e.AmountCents, e.PayerId, e.Method, e.Category) = (r.Title!.Trim(), r.AmountCents, r.PayerId, r.Method!, r.Category!);
        // Aynı (harcama, kişi) anahtarını silip yeniden eklemek EF'te çakışır; kalanı güncelle, gideni sil, geleni ekle.
        var ids = r.ParticipantIds!;
        db.Participants.RemoveRange(e.Participants.Where(p => !ids.Contains(p.PersonId)));
        for (var pos = 0; pos < ids.Length; pos++)
        {
            var p = e.Participants.FirstOrDefault(x => x.PersonId == ids[pos]);
            if (p is null) e.Participants.Add(new ExpenseParticipant { PersonId = ids[pos], Pos = pos, ShareCents = r.Shares?[pos] });
            else (p.Pos, p.ShareCents) = (pos, r.Shares?[pos]);
        }
        var changes = before.Zip(Describe(e, db, names)).Where(x => x.First.Value != x.Second.Value).Select(x => $"{x.First.Name}: {x.First.Value} → {x.Second.Value}").ToList();
        // Form eski hâlden doldurulmuş. Fark yoksa bu, cevabı kaybolan düzenlemenin yeniden gönderimidir: zaten uygulanmış.
        // Sürüm göndermeyen eski uygulama (APK) eskisi gibi kaydeder.
        if (r.Version is { } v && v != e.Version) return changes.Count == 0 ? Result.Done : Result.Conflict(changedMeanwhile);
        if (!db.ChangeTracker.HasChanges()) return Result.Done; // hiçbir şey değişmedi: geçmişe boş satır düşmesin
        e.Version++;
        // Eski ad ve tutar; ayrıntıda yalnız değişen alanlar.
        Log(db, groupId, uid, "expense_edited", oldTitle, oldAmount, Lines(changes));
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Result.Done;
    }

    internal static async Task<Result> Delete(Guid groupId, Guid id, int? version, Guid uid, AppDb db)
    {
        await using var tx = await LockGroup(db, groupId);
        var e = await db.Expenses.Include(x => x.Participants).FirstOrDefaultAsync(x => x.Id == id && x.GroupId == groupId);
        if (e is null) return Result.NotFound();
        if (version is { } v && v != e.Version) return Result.Conflict(changedBeforeDelete); // sürüm göndermeyen eski uygulama eskisi gibi siler
        var detail = await Detail(e, db); // silinmeden önce
        db.Expenses.Remove(e);
        Log(db, groupId, uid, e.Kind == "settlement" ? "settlement_deleted" : "expense_deleted", e.Title, e.AmountCents, detail, e.Id);
        try { await db.SaveChangesAsync(); }
        catch (DbUpdateException) when (!db.Expenses.Any(x => x.Id == id)) { } // bu sırada grubun tamamı silindi: iş olmuş
        await tx.CommitAsync();
        return Result.Done;
    }

    internal static async Task<Result> Dispute(Guid groupId, Guid id, NoteReq r, Guid uid, AppDb db, Push push)
    {
        var note = r.Note?.Trim() ?? "";
        if (note.Length is 0 or > 200) return Result.Invalid("İtiraz nedenini yazın (en fazla 200 karakter)");
        await using var tx = await LockGroup(db, groupId); // aynı anda iki itirazdan biri ötekinin notunu ezmesin
        var e = await db.Expenses.FirstOrDefaultAsync(x => x.Id == id && x.GroupId == groupId);
        if (e is null) return Result.NotFound();
        if (e.DisputedBy is not null) return Result.Conflict("Bu kayda zaten itiraz edilmiş");
        (e.DisputedBy, e.DisputeNote, e.DisputedAt) = (uid, note, DateTime.UtcNow);
        Log(db, groupId, uid, "expense_disputed", e.Title, e.AmountCents);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        push.Notify(groupId, uid);
        return Result.Done;
    }

    // Her üye kaldırabilir (ör. ödeyen düzeltip sildi/yeniden ekledi ya da anlaşıldı); kim kaldırdığı geçmişte görünür.
    internal static async Task<Result> ResolveDispute(Guid groupId, Guid id, Guid uid, AppDb db)
    {
        await using var tx = await LockGroup(db, groupId);
        var e = await db.Expenses.FirstOrDefaultAsync(x => x.Id == id && x.GroupId == groupId);
        if (e?.DisputedBy is null) return Result.NotFound();
        (e.DisputedBy, e.DisputeNote, e.DisputedAt) = (null, null, null);
        Log(db, groupId, uid, "dispute_resolved", e.Title, e.AmountCents);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return Result.Done;
    }
}
