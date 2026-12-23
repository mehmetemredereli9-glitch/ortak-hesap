using System.Security.Claims;
using Microsoft.EntityFrameworkCore;

namespace OrtakHesap.Api;

// Harcama ekleme, düzenleme, silme ve itiraz.
public static class ExpenseEndpoints
{
    public static void MapExpenses(this RouteGroupBuilder grp)
    {
        grp.MapPost("/expenses", ExpenseCommands.Add);
        grp.MapPut("/expenses/{id:guid}", ExpenseCommands.Edit);
        grp.MapDelete("/expenses/{id:guid}", ExpenseCommands.Delete);
        // ---- İtiraz ----

        grp.MapPost("/expenses/{id:guid}/dispute", ExpenseCommands.Dispute);
        grp.MapDelete("/expenses/{id:guid}/dispute", ExpenseCommands.ResolveDispute);
    }
}
