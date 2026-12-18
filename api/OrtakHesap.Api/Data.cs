using Microsoft.EntityFrameworkCore;

namespace OrtakHesap.Api;

public class User
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public required string Email { get; set; } // küçük harfe çevrilmiş, benzersiz
    public required string Name { get; set; }
    public string PasswordHash { get; set; } = "";
    // Art arda hatalı giriş sayısı; sınır aşılınca hesap LockedUntil'e kadar kilitlenir.
    public int FailedLogins { get; set; }
    public DateTime? LockedUntil { get; set; }
}

public class Group
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public required string Name { get; set; }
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
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class Expense
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid GroupId { get; set; }
    public required string Title { get; set; }
    public long AmountCents { get; set; }
    public Guid PayerId { get; set; }
    public required string Kind { get; set; } // expense | settlement
    public required string Method { get; set; }
    public required string Category { get; set; }
    public DateTime Date { get; set; } = DateTime.UtcNow;
    public byte[]? Receipt { get; set; }
    public string? ReceiptType { get; set; }
    // İtiraz: bir üye "bu kayıt yanlış" diye not düşer; kaldırılana kadar harcamada uyarı görünür.
    public Guid? DisputedBy { get; set; }
    public string? DisputeNote { get; set; }
    public DateTime? DisputedAt { get; set; }
    public List<ExpenseParticipant> Participants { get; set; } = [];
}

// Pos: kalan kuruşun kime düşeceği sıraya bağlı (splitCents), sıra korunur.
public class ExpenseParticipant
{
    public Guid ExpenseId { get; set; }
    public Guid PersonId { get; set; }
    public int Pos { get; set; }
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
}

public class AppDb(DbContextOptions<AppDb> options) : DbContext(options)
{
    public DbSet<User> Users => Set<User>();
    public DbSet<Group> Groups => Set<Group>();
    public DbSet<GroupMember> Members => Set<GroupMember>();
    public DbSet<Person> People => Set<Person>();
    public DbSet<Expense> Expenses => Set<Expense>();
    public DbSet<ExpenseParticipant> Participants => Set<ExpenseParticipant>();
    public DbSet<InviteCode> Invites => Set<InviteCode>();
    public DbSet<Activity> Activities => Set<Activity>();

    protected override void OnModelCreating(ModelBuilder b)
    {
        b.Entity<User>().HasIndex(u => u.Email).IsUnique();
        b.Entity<GroupMember>().HasKey(m => new { m.GroupId, m.UserId });
        b.Entity<GroupMember>().HasOne<User>().WithMany().HasForeignKey(m => m.UserId);
        b.Entity<Person>().HasOne<Group>().WithMany().HasForeignKey(p => p.GroupId);
        b.Entity<Person>().HasOne<User>().WithMany().HasForeignKey(p => p.UserId);
        b.Entity<Expense>().HasOne<Group>().WithMany().HasForeignKey(e => e.GroupId);
        // Harcamada geçen kişi silinemez: veritabanı da reddeder.
        b.Entity<Expense>().HasOne<Person>().WithMany().HasForeignKey(e => e.PayerId).OnDelete(DeleteBehavior.Restrict);
        b.Entity<ExpenseParticipant>().HasKey(p => new { p.ExpenseId, p.PersonId });
        b.Entity<ExpenseParticipant>().HasOne<Person>().WithMany().HasForeignKey(p => p.PersonId).OnDelete(DeleteBehavior.Restrict);
        b.Entity<InviteCode>().HasKey(i => i.Code);
        b.Entity<InviteCode>().HasOne<Group>().WithMany().HasForeignKey(i => i.GroupId);
        b.Entity<Activity>().HasOne<Group>().WithMany().HasForeignKey(a => a.GroupId);
        b.Entity<Activity>().HasOne<User>().WithMany().HasForeignKey(a => a.UserId);
        b.Entity<Activity>().HasIndex(a => new { a.GroupId, a.At });
    }
}
