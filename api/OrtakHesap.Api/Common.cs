using System.Security.Claims;

namespace OrtakHesap.Api;

// Bütün uç noktaların ortak yardımcıları.
public static class Common
{
    internal static readonly Dictionary<string, string> label = new Dictionary<string, string>
    {
        ["card"] = "Kart", ["cash"] = "Nakit", ["transfer"] = "Havale",
        ["market"] = "Market", ["food"] = "Yemek", ["bills"] = "Fatura", ["rent"] = "Kira", ["transport"] = "Ulaşım", ["fun"] = "Eğlence", ["other"] = "Diğer",
    };

    internal static IResult Error(string message, int status = 400) => Results.Json(new { error = message }, statusCode: status);
    internal static Guid UserId(ClaimsPrincipal u) => Guid.Parse(u.FindFirstValue("sub")!);
    internal static Guid SessionId(ClaimsPrincipal u) => Guid.Parse(u.FindFirstValue("sid")!);
}
