
namespace OrtakHesap.Api;

// İstemcinin gönderdiği gövdeler. Alanlar yalnız eklenir, silinmez ve adı değişmez: eski APK'lar çalışmaya devam etsin (docs/adr).
public record RegisterReq(string? Email, string? Password, string? Name, bool Shared = false);
public record LoginReq(string? Email, string? Password, bool Shared = false);
public record LeftReq(bool Left);
public record PasswordReq(string? Current, string? New);
public record DeleteReq(string? Password, bool RemoveName = false);
public record NameReq(string? Name);
public record GroupReq(string? Name, Guid? Id = null);
public record CodeReq(string? Code, Guid? PersonId = null);
public record EmailReq(string? Email);
public record ResetReq(string? Token, string? Password);
public record AmountReq(long? AmountCents);
public record PushReq(string? Endpoint);
public record ClientErrorReq(string? Message, string? Stack, string? Page);
public record NoteReq(string? Note);
public record ExpenseReq(string? Title, long AmountCents, Guid PayerId, Guid[]? ParticipantIds, string? Kind, string? Method, string? Category, Guid? Id = null, DateTime? Date = null, long[]? Shares = null, int? Version = null, bool? Confirmed = null,
    string? Currency = null, long? OriginalCents = null, long? RateE4 = null); // döviz: Currency boşsa eski uygulama, "TRY" ise döviz yok
public record VerifyReq(string? Token);
