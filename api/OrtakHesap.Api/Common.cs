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

    internal static IResult Error(string message, int status = 400, params object[] args) =>
        Results.Json(new { error = args.Length == 0 ? message : string.Format(message, args), code = ErrorCodes.Of(message), args }, statusCode: status);
    // Servislerin HTTP bilmeyen sonucunu cevaba çevirir; başka dönüş değerleri olduğu gibi geçer.
    internal static object? Http(object? value) => value is not Result r ? value : r.Outcome switch
    {
        Outcome.Ok => r.Value is null ? Results.NoContent() : Results.Ok(r.Value),
        Outcome.Unauthorized => Results.Unauthorized(),
        Outcome.NotFound when r.Message is null => Results.NotFound(),
        _ => Error(r.Message!, r.Outcome switch
        {
            Outcome.Forbidden => 403, Outcome.NotFound => 404, Outcome.Conflict => 409, Outcome.TooLarge => 413, _ => 400,
        }),
    };
    internal static Guid UserId(ClaimsPrincipal u) => Guid.Parse(u.FindFirstValue("sub")!);
    internal static Guid SessionId(ClaimsPrincipal u) => Guid.Parse(u.FindFirstValue("sid")!);
}
