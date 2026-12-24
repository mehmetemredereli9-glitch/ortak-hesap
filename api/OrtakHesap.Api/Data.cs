using Microsoft.EntityFrameworkCore;

namespace OrtakHesap.Api;

public class User
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public required string Email { get; set; } // küçük harfe çevrilmiş, benzersiz
    public required string Name { get; set; }
    public DateTime? EmailVerifiedAt { get; set; } // boş: adresin sahibi olduğu henüz gösterilmedi
    public string PasswordHash { get; set; } = "";
    // Bütün bağlantılardan gelen hatalı girişler; çok artarsa tanınmayan bağlantılar LockedUntil'e kadar bekletilir (LoginGuard).
    public int FailedLogins { get; set; }
    public DateTime? LockedUntil { get; set; }
    // Bu andan önce verilmiş token'lar geçersiz: şifre değişince ve hesap silinince eski oturumlar kapanır.
    public DateTime? TokensValidAfter { get; set; }
}

public class Group
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public required string Name { get; set; }
    public long? BudgetCents { get; set; } // aylık bütçe; yalnız uyarır, harcamayı engellemez
    public List<GroupMember> Members { get; set; } = [];
}

public class GroupMember
{
    public Guid GroupId { get; set; }
    public Guid UserId { get; set; }
}

// Gruptaki bir isim. UserId boşsa kayıtlı olmayan bir arkadaş.
public class Person
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid GroupId { get; set; }
    public Guid? UserId { get; set; }
    public required string Name { get; set; }
    public long? LimitCents { get; set; } // payının aylık sınırı; yalnız uyarır
    public bool Left { get; set; } // yalnız hesapsız kişide anlamlı: evden ayrıldı. Hesaplı kişide üyeliğe bakılır.
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class Expense
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid GroupId { get; set; }
    public required string Title { get; set; }
    public long AmountCents { get; set; } // her zaman ₺; bakiye yalnız buradan hesaplanır
    // Dövizle ödendiyse: para birimi, o paradaki tutar ve kaydederken girilen kur (1 birim = RateE4 / 10000 ₺). Kur sonradan değişmez.
    public string? Currency { get; set; }
    public long? OriginalCents { get; set; }
    public long? RateE4 { get; set; }
    public Guid PayerId { get; set; }
    public required string Kind { get; set; } // expense | settlement
    public required string Method { get; set; }
    public required string Category { get; set; }
    public DateTime Date { get; set; } = DateTime.UtcNow;
    public Receipt? Receipt { get; set; } // yalnız istenince okunur
    // İtiraz: bir üye "bu kayıt yanlış" diye not düşer; kaldırılana kadar harcamada uyarı görünür.
    public Guid? DisputedBy { get; set; }
    public string? DisputeNote { get; set; }
    public DateTime? DisputedAt { get; set; }
    // Her düzenlemede artar: eski hâli açık kalmış bir form, başkasının yeni düzeltmesini ezemez.
    [System.ComponentModel.DataAnnotations.ConcurrencyCheck]
    public int Version { get; set; }
    public List<ExpenseParticipant> Participants { get; set; } = [];
}

// Harcamanın fişi. Harcamayla aynı satırda durur ama ayrı okunur: başlığı düzeltmek 5 MB'lık resmi belleğe almasın.
public class Receipt
{
    public Guid Id { get; set; } // harcamanın kimliği
    public byte[]? Bytes { get; set; }
    public string? Type { get; set; }
    public Guid? By { get; set; } // yükleyen: kişi başı fiş alanı buradan sayılır
}

// Pos: kalan kuruşun kime düşeceği sıraya bağlı (splitCents), sıra korunur.
public class ExpenseParticipant
{
    public Guid ExpenseId { get; set; }
    public Guid PersonId { get; set; }
    public int Pos { get; set; }
    public long? ShareCents { get; set; } // tutarla bölmede bu kişinin payı; null = eşit bölüşüm
}

public class InviteCode
{
    public required string Code { get; set; }
    public Guid GroupId { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime ExpiresAt { get; set; }
}

// Değişiklik geçmişi: grupta kim neyi ne zaman ekledi/sildi. Title ve AmountCents o anki kopyadır; kayıt silinse de geçmişte kalır.
public class Activity
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid GroupId { get; set; }
    public Guid UserId { get; set; }
    public DateTime At { get; set; } = DateTime.UtcNow;
    public required string Kind { get; set; }
    public string? Title { get; set; }
    public long? AmountCents { get; set; }
    public string? Detail { get; set; } // ödeyen ve paylar; düzenlemede "Tutar: eski → yeni" satırları
}

// Sunucu ve uygulama hatalarının kalıcı kaydı (Observability). Kullanıcı ya da grup bilgisi yazılmaz.
public class ErrorLog
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public DateTime At { get; set; } = DateTime.UtcNow;
    public required string Source { get; set; } // server | client
    public string? Code { get; set; } // kullanıcıya gösterilen hata kodu
    public required string Message { get; set; }
    public required string Detail { get; set; }
}

// Kullanıcının bir gündeki (UTC) yazma isteği sayısı. Geçmişten ayrı durur: grup silinince geçmiş gider, sayı kalır.
public class DailyWrite
{
    public Guid UserId { get; set; }
    public DateOnly Day { get; set; }
    public int Count { get; set; }
}

// options tipi açık: PgDb aynı modeli PostgreSQL ve kendi migration'larıyla kullanır.
public class AppDb(DbContextOptions options) : DbContext(options)
{
    public DbSet<User> Users => Set<User>();
    public DbSet<Group> Groups => Set<Group>();
    public DbSet<GroupMember> Members => Set<GroupMember>();
    public DbSet<Person> People => Set<Person>();
    public DbSet<Expense> Expenses => Set<Expense>();
    public DbSet<ExpenseParticipant> Participants => Set<ExpenseParticipant>();
    public DbSet<InviteCode> Invites => Set<InviteCode>();
    public DbSet<Activity> Activities => Set<Activity>();
    public DbSet<Session> Sessions => Set<Session>();
    public DbSet<LoginTry> LoginTries => Set<LoginTry>();
    public DbSet<PushSubscription> PushSubscriptions => Set<PushSubscription>();
    public DbSet<ErrorLog> ErrorLogs => Set<ErrorLog>();

    public DbSet<DailyWrite> DailyWrites => Set<DailyWrite>();

    // Düz SQL: fiş aynı satırda ayrı sınıf olduğu için ExecuteDelete bu tabloda çalışmaz.
    public async Task DeleteExpensesOf(IEnumerable<Guid> groupIds)
    {
        foreach (var id in groupIds) await Database.ExecuteSqlAsync($"DELETE FROM \"Expenses\" WHERE \"GroupId\" = {id}");
    }

    protected override void OnModelCreating(ModelBuilder b)
    {
        b.Entity<User>().HasIndex(u => u.Email).IsUnique();
        b.Entity<Session>().HasOne<User>().WithMany().HasForeignKey(x => x.UserId);
        b.Entity<Session>().Ignore(x => x.Lifetime);
        b.Entity<ErrorLog>().HasIndex(x => x.At);
        b.Entity<PushSubscription>().HasKey(x => x.SessionId);
        b.Entity<PushSubscription>().HasOne<Session>().WithMany().HasForeignKey(x => x.SessionId);
        b.Entity<LoginTry>().HasKey(x => new { x.UserId, x.Ip });
        b.Entity<LoginTry>().HasOne<User>().WithMany().HasForeignKey(x => x.UserId);
        b.Entity<DailyWrite>().HasKey(x => new { x.UserId, x.Day });
        b.Entity<DailyWrite>().HasOne<User>().WithMany().HasForeignKey(x => x.UserId);
        b.Entity<GroupMember>().HasKey(m => new { m.GroupId, m.UserId });
        b.Entity<GroupMember>().HasOne<User>().WithMany().HasForeignKey(m => m.UserId);
        b.Entity<Person>().HasOne<Group>().WithMany().HasForeignKey(p => p.GroupId);
        b.Entity<Person>().HasOne<User>().WithMany().HasForeignKey(p => p.UserId);
        b.Entity<Expense>().HasOne<Group>().WithMany().HasForeignKey(e => e.GroupId);
        // Harcamada geçen kişi silinemez: veritabanı da reddeder.
        b.Entity<Expense>().HasOne<Person>().WithMany().HasForeignKey(e => e.PayerId).OnDelete(DeleteBehavior.Restrict);
        b.Entity<Expense>().ToTable("Expenses").HasOne(e => e.Receipt).WithOne().HasForeignKey<Receipt>(r => r.Id);
        b.Entity<Receipt>(r =>
        {
            r.ToTable("Expenses");
            r.Property(x => x.Bytes).HasColumnName("Receipt");
            r.Property(x => x.Type).HasColumnName("ReceiptType");
            r.Property(x => x.By).HasColumnName("ReceiptBy");
        });
        b.Entity<ExpenseParticipant>().HasKey(p => new { p.ExpenseId, p.PersonId });
        b.Entity<ExpenseParticipant>().HasOne<Person>().WithMany().HasForeignKey(p => p.PersonId).OnDelete(DeleteBehavior.Restrict);
        b.Entity<InviteCode>().HasKey(i => i.Code);
        b.Entity<InviteCode>().HasOne<Group>().WithMany().HasForeignKey(i => i.GroupId);
        b.Entity<Activity>().HasOne<Group>().WithMany().HasForeignKey(a => a.GroupId);
        b.Entity<Activity>().HasOne<User>().WithMany().HasForeignKey(a => a.UserId);
        b.Entity<Activity>().HasIndex(a => new { a.GroupId, a.At });
        b.Entity<Expense>().HasIndex(e => new { e.GroupId, e.Date }); // ayın harcamaları (docs/performans.md)
        b.Entity<Expense>().HasIndex(e => e.GroupId, "IX_Expenses_Fisli").HasFilter("\"Receipt\" IS NOT NULL"); // 15 saniyede bir sorulan fiş sayısı
    }
}

// Yayın veritabanı. Model AppDb ile aynı; migration'lar Migrations/Postgres altında ayrı tutulur
// (SQLite ve PostgreSQL'in SQL'i farklı). Yeni migration: docs/yayin.md.
public class PgDb(DbContextOptions<PgDb> options) : AppDb(options);

// dotnet ef için: migration üretmek canlı veritabanı istemez, bağlantı dizesi yalnız sağlayıcıyı seçer.
public class PgDbDesignFactory : Microsoft.EntityFrameworkCore.Design.IDesignTimeDbContextFactory<PgDb>
{
    public PgDb CreateDbContext(string[] args) =>
        new(new DbContextOptionsBuilder<PgDb>().UseNpgsql("Host=localhost;Database=design").Options);
}

public static class Db
{
    // Veritabanına ulaşılamadı ya da iş yarıda kesildi (kapalı, yeniden başlıyor, zaman aşımı): kayıt hatalı değil, yeniden denenebilir.
    public static bool IsUnavailable(Exception? e) => e is not null && (e is Npgsql.NpgsqlException { IsTransient: true } || IsUnavailable(e.InnerException));

    // Veritabanının reddettiği çakışma: aynı kimlik ya da artık olmayan kişi. Diğer hatalar (bağlantı, zaman aşımı) sayılmaz.
    public static bool IsConstraint(DbUpdateException e) => e.InnerException is Npgsql.PostgresException { SqlState: "23505" or "23503" }
        or Microsoft.Data.Sqlite.SqliteException { SqliteErrorCode: 19 };

    // Barındırma servisleri (Neon, Render, Railway) bağlantıyı postgresql://kullanıcı:şifre@host/db?sslmode=require
    // biçiminde verir; Npgsql anahtar=değer biçimi ister. Zaten anahtar=değer ise olduğu gibi döner.
    public static string NpgsqlConnectionString(string s)
    {
        if (!s.StartsWith("postgres://") && !s.StartsWith("postgresql://")) return s;
        var u = new Uri(s);
        var userInfo = u.UserInfo.Split(':', 2);
        var b = new Npgsql.NpgsqlConnectionStringBuilder
        {
            Host = u.Host,
            Port = u.Port > 0 ? u.Port : 5432,
            Database = Uri.UnescapeDataString(u.AbsolutePath.TrimStart('/')),
            Username = Uri.UnescapeDataString(userInfo[0]),
            Password = userInfo.Length > 1 ? Uri.UnescapeDataString(userInfo[1]) : null,
            SslMode = Npgsql.SslMode.Require, // veritabanı internette; şifresiz bağlantıya izin verme
            ConnectionIdleLifetime = 60, // Neon 5 dakika boşta kalınca uyur ve bağlantıları koparır; kopmuş bağlantıyı alan ilk istek 503 olurdu
        };
        foreach (var kv in u.Query.TrimStart('?').Split('&', StringSplitOptions.RemoveEmptyEntries))
        {
            var (k, v) = (kv.Split('=', 2)[0], Uri.UnescapeDataString(kv.Split('=', 2).ElementAtOrDefault(1) ?? ""));
            if (k == "sslmode" && Enum.TryParse<Npgsql.SslMode>(v.Replace("-", ""), true, out var m) && m >= Npgsql.SslMode.Require) b.SslMode = m;
        }
        return b.ConnectionString;
    }
}

// AppDb için de açık fabrika: yoksa dotnet ef, PgDb fabrikasını (PgDb bir AppDb'dir) SQLite migration'ı için de kullanır.
public class AppDbDesignFactory : Microsoft.EntityFrameworkCore.Design.IDesignTimeDbContextFactory<AppDb>
{
    public AppDb CreateDbContext(string[] args) =>
        new(new DbContextOptionsBuilder<AppDb>().UseSqlite("Data Source=design.db").Options);
}
