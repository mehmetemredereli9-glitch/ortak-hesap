using System.Security.Claims;
using Microsoft.EntityFrameworkCore;

namespace OrtakHesap.Api;

// Harcama ekleme, düzenleme, silme ve itiraz.
public static class ExpenseEndpoints
{
    public static void MapExpenses(this RouteGroupBuilder grp)
    {
        grp.MapPost("/expenses", async (Guid groupId, ExpenseReq r, ClaimsPrincipal u, AppDb db, Push push) =>
        {
            if (await Invalid(groupId, r, db) is { } bad) return bad;
            if (r.Kind != "settlement")
            {
                var added = await AddExpense(groupId, r, u, db);
                if (added is IStatusCodeHttpResult { StatusCode: 200 }) push.Notify(groupId, UserId(u)); // reddedilen kayıt için bildirim gitmez
                return added;
            }
            await using var tx = await OneAtATime(db, $"odeme-{groupId}");
            var result = await AddExpense(groupId, r, u, db);
            await tx.CommitAsync();
            if (result is IStatusCodeHttpResult { StatusCode: 200 }) push.Notify(groupId, UserId(u)); // reddedilen kayıt için bildirim gitmez
            return result;
        });

        // Düzenleme: fiş ve itiraz korunur, tarih yalnız gönderilirse değişir; tür değişmez (harcama ödemeye dönüşmez). Eski hâl geçmişte kalır.
        grp.MapPut("/expenses/{id:guid}", async (Guid groupId, Guid id, ExpenseReq r, ClaimsPrincipal u, AppDb db) =>
        {
            var e = await db.Expenses.Include(x => x.Participants).FirstOrDefaultAsync(x => x.Id == id && x.GroupId == groupId);
            if (e is null) return Results.NotFound();
            if (r.Kind != e.Kind) return Error("Kaydın türü değiştirilemez");
            if (await Invalid(groupId, r, db) is { } bad) return bad;
            var names = await Names(db, groupId);
            var (before, oldTitle, oldAmount) = (Describe(e, db, names), e.Title, e.AmountCents);
            if (r.Date is { } date)
            {
                if (!ValidDate(date.ToUniversalTime())) return Error("Tarih bugün ya da son bir yıl içinde olmalı");
                e.Date = date.ToUniversalTime();
            }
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
            if (r.Version is { } v && v != e.Version) return changes.Count == 0 ? Results.NoContent() : Error(changedMeanwhile, 409);
            e.Version++;
            // Eski ad ve tutar; ayrıntıda yalnız değişen alanlar.
            Log(db, groupId, UserId(u), "expense_edited", oldTitle, oldAmount, Lines(changes));
            await db.SaveChangesAsync();
            return Results.NoContent();
        });

        grp.MapDelete("/expenses/{id:guid}", async (Guid groupId, Guid id, ClaimsPrincipal u, AppDb db) =>
        {
            var e = await db.Expenses.Include(x => x.Participants).FirstOrDefaultAsync(x => x.Id == id && x.GroupId == groupId);
            if (e is null) return Results.NotFound();
            var detail = await Detail(e, db); // silinmeden önce
            db.Expenses.Remove(e);
            Log(db, groupId, UserId(u), e.Kind == "settlement" ? "settlement_deleted" : "expense_deleted", e.Title, e.AmountCents, detail, e.Id);
            try { await db.SaveChangesAsync(); }
            catch (DbUpdateException) when (!db.Expenses.Any(x => x.Id == id)) { } // aynı anda başkası da sildi: iş olmuş
            return Results.NoContent();
        });

        // ---- İtiraz ----

        grp.MapPost("/expenses/{id:guid}/dispute", async (Guid groupId, Guid id, NoteReq r, ClaimsPrincipal u, AppDb db, Push push) =>
        {
            var note = r.Note?.Trim() ?? "";
            if (note.Length is 0 or > 200) return Error("İtiraz nedenini yazın (en fazla 200 karakter)");
            var e = await db.Expenses.FirstOrDefaultAsync(x => x.Id == id && x.GroupId == groupId);
            if (e is null) return Results.NotFound();
            if (e.DisputedBy is not null) return Error("Bu kayda zaten itiraz edilmiş", 409);
            (e.DisputedBy, e.DisputeNote, e.DisputedAt) = (UserId(u), note, DateTime.UtcNow);
            Log(db, groupId, UserId(u), "expense_disputed", e.Title, e.AmountCents);
            await db.SaveChangesAsync();
            push.Notify(groupId, UserId(u));
            return Results.NoContent();
        });

        // Her üye kaldırabilir (ör. ödeyen düzeltip sildi/yeniden ekledi ya da anlaşıldı); kim kaldırdığı geçmişte görünür.
        grp.MapDelete("/expenses/{id:guid}/dispute", async (Guid groupId, Guid id, ClaimsPrincipal u, AppDb db) =>
        {
            var e = await db.Expenses.FirstOrDefaultAsync(x => x.Id == id && x.GroupId == groupId);
            if (e?.DisputedBy is null) return Results.NotFound();
            (e.DisputedBy, e.DisputeNote, e.DisputedAt) = (null, null, null);
            Log(db, groupId, UserId(u), "dispute_resolved", e.Title, e.AmountCents);
            await db.SaveChangesAsync();
            return Results.NoContent();
        });
    }
}
