using System.Security.Claims;
using Microsoft.EntityFrameworkCore;

namespace OrtakHesap.Api;

// Harcama ekleme, düzenleme, silme ve itiraz.
public static class ExpenseEndpoints
{
    public static void MapExpenses(this RouteGroupBuilder grp)
    {
        grp.MapPost("/expenses", (Guid groupId, ExpenseReq r, ClaimsPrincipal u, AppDb db, Push push) => ExpenseCommands.Add(groupId, r, UserId(u), db, push));
        grp.MapPut("/expenses/{id:guid}", (Guid groupId, Guid id, ExpenseReq r, ClaimsPrincipal u, AppDb db) => ExpenseCommands.Edit(groupId, id, r, UserId(u), db));
        grp.MapDelete("/expenses/{id:guid}", (Guid groupId, Guid id, int? version, ClaimsPrincipal u, AppDb db) => ExpenseCommands.Delete(groupId, id, version, UserId(u), db));
        // ---- İtiraz ----

        grp.MapPost("/expenses/{id:guid}/dispute", (Guid groupId, Guid id, NoteReq r, ClaimsPrincipal u, AppDb db, Push push) => ExpenseCommands.Dispute(groupId, id, r, UserId(u), db, push));
        grp.MapDelete("/expenses/{id:guid}/dispute", (Guid groupId, Guid id, ClaimsPrincipal u, AppDb db) => ExpenseCommands.ResolveDispute(groupId, id, UserId(u), db));
    }
}
