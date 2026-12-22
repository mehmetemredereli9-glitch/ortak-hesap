namespace OrtakHesap.Api;

// Bir cihazdaki giriş. Token bunun kimliğini (sid) taşır; satır silinince o cihazın token'ı her istekte reddedilir.
public class Session
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid UserId { get; set; }
    public required string Device { get; set; }
    public bool Shared { get; set; } // "ortak cihaz": kısa ömürlü, tarayıcı kapanınca biter
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime LastSeenAt { get; set; } = DateTime.UtcNow;
    public DateTime ExpiresAt { get; set; }

    public TimeSpan Lifetime => Shared ? TimeSpan.FromHours(12) : TimeSpan.FromDays(7);

    // Yalnız kullanıcının kendi cihazını tanıması için ("Chrome · Windows"); güvenlik kararı buna dayanmaz.
    public static string DeviceName(string userAgent)
    {
        if (userAgent.Contains("okhttp")) return "Telefon uygulaması · Android";
        if (userAgent.Contains("CFNetwork")) return "Telefon uygulaması · iPhone";
        string First((string Mark, string Name)[] list, string other) => list.FirstOrDefault(x => userAgent.Contains(x.Mark)).Name ?? other;
        var browser = First([("Edg", "Edge"), ("OPR/", "Opera"), ("SamsungBrowser", "Samsung Internet"), ("Firefox", "Firefox"), ("FxiOS", "Firefox"),
            ("CriOS", "Chrome"), ("Chrome", "Chrome"), ("Safari", "Safari")], "Bilinmeyen tarayıcı");
        var system = First([("iPhone", "iPhone"), ("iPad", "iPad"), ("Android", "Android"), ("Windows", "Windows"), ("Mac OS", "Mac"), ("Linux", "Linux")], "");
        return system == "" ? browser : $"{browser} · {system}";
    }
}
