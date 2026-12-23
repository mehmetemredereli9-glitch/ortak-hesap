namespace OrtakHesap.Api;

public enum Outcome { Ok, Invalid, Unauthorized, Forbidden, NotFound, Conflict, TooLarge }

// İş kuralının sonucu. Servisler HTTP bilmez: durum koduna Common.Http çevirir.
public sealed record Result(Outcome Outcome, object? Value = null, string? Message = null)
{
    public bool Succeeded => Outcome == Outcome.Ok;

    public static readonly Result Done = new(Outcome.Ok), Unauthorized = new(Outcome.Unauthorized);
    public static Result Of(object value) => new(Outcome.Ok, value);
    public static Result Invalid(string message) => new(Outcome.Invalid, Message: message);
    public static Result Forbidden(string message) => new(Outcome.Forbidden, Message: message);
    public static Result NotFound(string? message = null) => new(Outcome.NotFound, Message: message);
    public static Result Conflict(string message) => new(Outcome.Conflict, Message: message);
    public static Result TooLarge(string message) => new(Outcome.TooLarge, Message: message);
}
