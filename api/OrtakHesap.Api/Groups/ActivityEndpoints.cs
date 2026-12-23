using System.Security.Claims;
using Microsoft.EntityFrameworkCore;

namespace OrtakHesap.Api;

// Değişiklik geçmişi.
public static class ActivityEndpoints
{
    static readonly string[] Edits = ["expense_edited", "receipt_changed", "person_renamed", "group_renamed", "budget_set", "person_limit_set"];

    public static void MapActivity(this RouteGroupBuilder grp)
    {
        const int ActivityPage = 100;
        // Sayfalı: en yeni 100 kayıt; ?before=<son kaydın zamanı>&beforeId=<kimliği> ile daha eskiler. Kimlik, aynı anda yazılmış
        // kayıtlar sayfa sınırına düşünce atlanmasın ya da iki kez gelmesin diye (göndermeyen eski uygulamada yalnız zamana bakılır).
        grp.MapGet("/activity", async (Guid groupId, DateTime? before, Guid? beforeId, string? type, Guid? userId, AppDb db) =>
            await (from a in db.Activities
                   where a.GroupId == groupId && (before == null || a.At < before.Value.ToUniversalTime()
                       || beforeId != null && a.At == before.Value.ToUniversalTime() && a.Id.CompareTo(beforeId.Value) < 0)
                       && (userId == null || a.UserId == userId)
                       && (type == null
                           || type == "added" && a.Kind.EndsWith("_added")
                           || type == "edited" && Edits.Contains(a.Kind)
                           || type == "deleted" && a.Kind.EndsWith("_deleted")
                           || type == "other" && !a.Kind.EndsWith("_added") && !a.Kind.EndsWith("_deleted") && !Edits.Contains(a.Kind))
                   orderby a.At descending, a.Id descending
                   join usr in db.Users on a.UserId equals usr.Id
                   select new { a.Id, a.Kind, At = DateTime.SpecifyKind(a.At, DateTimeKind.Utc), a.UserId, Actor = db.People.Where(p => p.GroupId == groupId && p.UserId == a.UserId).Select(p => p.Name).FirstOrDefault() ?? usr.Name, a.Title, a.AmountCents, a.Detail })
                .Take(ActivityPage).ToListAsync());
    }
}
