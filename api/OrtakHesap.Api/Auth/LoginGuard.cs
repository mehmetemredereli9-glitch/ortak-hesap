using System.Security.Cryptography;
using System.Text;
using Microsoft.EntityFrameworkCore;

namespace OrtakHesap.Api;

// Bir hesaba bir bağlantıdan (IP) yapılan hatalı girişler. Ham IP saklanmaz, yalnız anahtarlı özeti durur.
public class LoginTry
{
    public Guid UserId { get; set; }
    public required string Ip { get; set; }
    public int Fails { get; set; }
    public DateTime? LockedUntil { get; set; }
    public bool Known { get; set; } // bu bağlantıdan daha önce başarıyla girildi
    public DateTime At { get; set; } = DateTime.UtcNow;
}

// Deneme yanılma koruması. Hatalı denemeler hesabın tamamını değil denemeyi yapan bağlantıyı bekletir: e-postayı bilen biri
// hesabın sahibini dışarıda bırakamaz. Denemeler çok sayıda bağlantıdan gelirse hesap da bekletilir, ama sahibinin daha önce
// girdiği bağlantılar bundan etkilenmez. Bekleme her hatada ikiye katlanır: 1, 2, 4, 8, en çok 15 dakika.
public static class LoginGuard
{
    public const int PerIp = 5, PerAccount = 20;

    public static string IpHash(byte[] key, Guid userId, string ip) =>
        Convert.ToHexString(HMACSHA256.HashData(key, Encoding.UTF8.GetBytes($"giris|{userId}|{ip}")))[..32];

    public static string IpHash(byte[] key, Guid userId, HttpContext http) => IpHash(key, userId, ClientIp.Key(http.Connection.RemoteIpAddress));

    public static IResult TooManyTries(TimeSpan wait) =>
        Error("Çok fazla hatalı deneme. {0} dakika sonra tekrar dene ya da şifreni sıfırla.", 429, Math.Ceiling(wait.TotalMinutes));

    public static TimeSpan Delay(int fails, int limit) =>
        fails < limit ? TimeSpan.Zero : TimeSpan.FromMinutes(Math.Min(15, Math.Pow(2, Math.Min(fails - limit, 10))));

    // Beklemesi gereken süre; beklemiyorsa null.
    public static async Task<TimeSpan?> Wait(AppDb db, User user, string ip)
    {
        var (now, mine) = (DateTime.UtcNow, await db.LoginTries.AsNoTracking().FirstOrDefaultAsync(t => t.UserId == user.Id && t.Ip == ip));
        if (mine?.LockedUntil > now) return mine.LockedUntil - now;
        return user.LockedUntil > now && mine?.Known != true ? user.LockedUntil - now : null;
    }

    public static async Task Failed(AppDb db, User user, string ip, ILogger log)
    {
        var (now, dayAgo) = (DateTime.UtcNow, DateTime.UtcNow.AddDays(-1));
        // Sayaçlar veritabanında artırılır: aynı anda gelen denemeler birbirinin sayısını ezmesin.
        if (await Count() == 0)
        {
            db.LoginTries.Add(new LoginTry { UserId = user.Id, Ip = ip, Fails = 1 });
            try { await db.SaveChangesAsync(); }
            catch (DbUpdateException) { db.ChangeTracker.Clear(); await Count(); } // aynı anda gelen deneme satırı açtı
        }
        await db.Users.Where(u => u.Id == user.Id).ExecuteUpdateAsync(s => s.SetProperty(u => u.FailedLogins, u => u.LockedUntil < dayAgo ? 1 : u.FailedLogins + 1)
            .SetProperty(u => u.LockedUntil, u => u.LockedUntil < dayAgo ? null : u.LockedUntil));

        var fails = await db.LoginTries.Where(t => t.UserId == user.Id && t.Ip == ip).Select(t => t.Fails).FirstAsync();
        var total = await db.Users.Where(u => u.Id == user.Id).Select(u => u.FailedLogins).FirstAsync();
        log.LogWarning("Hatalı giriş: {UserId}, bağlantı {Ip}, bu bağlantıdan {Fails}, toplam {Total}", user.Id, ip[..8], fails, total);
        if (Delay(fails, PerIp) is { Ticks: > 0 } d)
            await db.LoginTries.Where(t => t.UserId == user.Id && t.Ip == ip).ExecuteUpdateAsync(s => s.SetProperty(t => t.LockedUntil, now + d));
        if (Delay(total, PerAccount) is { Ticks: > 0 } a)
            await db.Users.Where(u => u.Id == user.Id).ExecuteUpdateAsync(s => s.SetProperty(u => u.LockedUntil, now + a));

        Task<int> Count() => db.LoginTries.Where(t => t.UserId == user.Id && t.Ip == ip)
            .ExecuteUpdateAsync(s => s.SetProperty(t => t.Fails, t => t.At < dayAgo ? 1 : t.Fails + 1).SetProperty(t => t.At, now));
    }

    public static async Task Succeeded(AppDb db, Guid userId, string ip)
    {
        var now = DateTime.UtcNow;
        var (dayAgo, old) = (now.AddDays(-1), now.AddDays(-90));
        await db.LoginTries.Where(t => t.UserId == userId && (t.Ip == ip || t.At < old || !t.Known && t.At < dayAgo)).ExecuteDeleteAsync();
        db.LoginTries.Add(new LoginTry { UserId = userId, Ip = ip, Known = true });
        try { await db.SaveChangesAsync(); }
        catch (DbUpdateException) { db.ChangeTracker.Clear(); } // aynı anda ikinci başarılı giriş
    }
}
