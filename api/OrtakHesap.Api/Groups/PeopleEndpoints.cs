using System.Security.Claims;
using Microsoft.EntityFrameworkCore;

namespace OrtakHesap.Api;

// Gruptaki kişiler.
public static class PeopleEndpoints
{
    public static void MapPeople(this RouteGroupBuilder grp)
    {
        grp.MapPost("/people", (Guid groupId, NameReq r, ClaimsPrincipal u, AppDb db) => PeopleService.Add(groupId, r, UserId(u), db));
        grp.MapPut("/people/{id:guid}", (Guid groupId, Guid id, NameReq r, ClaimsPrincipal u, AppDb db) => PeopleService.Rename(groupId, id, r, UserId(u), db));
        grp.MapPut("/people/{id:guid}/limit", (Guid groupId, Guid id, AmountReq r, ClaimsPrincipal u, AppDb db) => PeopleService.SetLimit(groupId, id, r, UserId(u), db));
        grp.MapDelete("/people/{id:guid}", (Guid groupId, Guid id, ClaimsPrincipal u, AppDb db) => PeopleService.Delete(groupId, id, UserId(u), db));
        grp.MapPost("/people/{id:guid}/remove", (Guid groupId, Guid id, ClaimsPrincipal u, AppDb db) => PeopleService.RemoveMember(groupId, id, UserId(u), db));
        grp.MapPost("/people/{id:guid}/left", (Guid groupId, Guid id, LeftReq r, ClaimsPrincipal u, AppDb db) => PeopleService.SetLeft(groupId, id, r, UserId(u), db));
        grp.MapPost("/people/{id:guid}/unlink", (Guid groupId, Guid id, ClaimsPrincipal u, AppDb db) => PeopleService.Unlink(groupId, id, UserId(u), db));
        grp.MapPost("/people/{id:guid}/claim", (Guid groupId, Guid id, ClaimsPrincipal u, AppDb db) => PeopleService.ClaimAsMine(groupId, id, UserId(u), db));
    }
}
