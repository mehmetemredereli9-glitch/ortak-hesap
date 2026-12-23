using System.Security.Claims;
using Microsoft.EntityFrameworkCore;

namespace OrtakHesap.Api;

// Gruptaki kişiler.
public static class PeopleEndpoints
{
    public static void MapPeople(this RouteGroupBuilder grp)
    {
        grp.MapPost("/people", PeopleService.Add);
        grp.MapPut("/people/{id:guid}", PeopleService.Rename);
        grp.MapPut("/people/{id:guid}/limit", PeopleService.SetLimit);
        grp.MapDelete("/people/{id:guid}", PeopleService.Delete);
        grp.MapPost("/people/{id:guid}/remove", PeopleService.RemoveMember);
        grp.MapPost("/people/{id:guid}/left", PeopleService.SetLeft);
        grp.MapPost("/people/{id:guid}/unlink", PeopleService.Unlink);
        grp.MapPost("/people/{id:guid}/claim", PeopleService.ClaimAsMine);
    }
}
