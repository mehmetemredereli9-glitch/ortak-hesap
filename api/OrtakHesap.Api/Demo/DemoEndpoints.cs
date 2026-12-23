using Microsoft.EntityFrameworkCore;

namespace OrtakHesap.Api;

// Kayıtsız deneme hesabı ve örnek verisi.
public static class DemoEndpoints
{
    public static void MapDemo(this WebApplication app)
    {
        var tokens = app.Services.GetRequiredService<Tokens>();
        // Tek dokunuşla deneme: her istekte ziyaretçiye özel bir hesap ve örnek verili "Demo Ev" grubu açılır; kimse başkasının
        // demosunu görmez ya da bozmaz. Yalnız Demo:Enabled açıkken vardır. 24 saati geçen demolar yeni demo açılırken silinir.
        if (app.Configuration.GetValue("Demo:Enabled", false))
        {
            // Tek bağlantı bütün demo yerlerini doldurup düğmeyi herkese kapatamasın.
            var perIp = EmailVerification.MailLimit(x => x.Ip, app.Configuration.GetValue("Demo:PerIpPerDay", 40), TimeSpan.FromDays(1));
            app.MapPost("/auth/demo", async (AppDb db, HttpContext http) =>
            {
                if (!perIp.AttemptAcquire((default, ClientIp.Key(http.Connection.RemoteIpAddress))).IsAcquired) return Error("Bu bağlantıdan bugün çok fazla demo açıldı. Ücretsiz kayıt olup deneyebilirsin.", 429);
                var now = DateTime.UtcNow;
                await Demo.DeleteOlderThan(db, now.AddHours(-24));
                // Ücretsiz veritabanı küçük: demo düğmesine art arda basan biri onu dolduramasın.
                if (await Demo.Users(db).CountAsync() >= 500 * 3) return Error("Demo şu an çok yoğun. Ücretsiz kayıt olup deneyebilirsin.", 503);
                const string DemoName = "Deniz";
                // Şifre özeti boş kalır: hiçbir şifre boş özetle eşleşmez, yani bu hesaplara şifreyle girilemez.
                User NewUser(string name) => new() { Email = Demo.NewEmail(now), Name = name };
                // Ev arkadaşlarının da hesabı var (kimse giremez): geçmişte kimin ne yaptığı görünsün.
                User user = NewUser(DemoName), ayseUser = NewUser("Ayşe"), boraUser = NewUser("Bora");
                var group = new Group { Name = "Demo Ev", BudgetCents = 150_000 };
                group.Members.AddRange(new[] { user, ayseUser, boraUser }.Select(u => new GroupMember { UserId = u.Id }));
                Person me = new() { GroupId = group.Id, UserId = user.Id, Name = DemoName },
                    ayse = new() { GroupId = group.Id, UserId = ayseUser.Id, Name = "Ayşe", CreatedAt = me.CreatedAt.AddSeconds(1) },
                    bora = new() { GroupId = group.Id, UserId = boraUser.Id, Name = "Bora", CreatedAt = me.CreatedAt.AddSeconds(2) };
                db.Users.AddRange(user, ayseUser, boraUser);
                db.Groups.Add(group);
                db.People.AddRange(me, ayse, bora);
                db.Expenses.AddRange(
                    DemoSample(group.Id, "Market", 45_000, me, "card", "market", now.AddDays(-1), me, ayse, bora),
                    DemoSample(group.Id, "Elektrik faturası", 30_000, ayse, "transfer", "bills", now.AddDays(-4), me, ayse, bora),
                    DemoSample(group.Id, "Pizza", 18_000, bora, "cash", "food", now.AddDays(-2), me, bora),
                    DemoSample(group.Id, "Taksi", 12_000, me, "card", "transport", now.AddDays(-9), me, ayse));
                AddDemoPast(db, group.Id, now, me, ayse, bora);
                // Değişiklik geçmişi boş görünmesin: her harcamayı ödeyen eklemiş gibi kaydedilir.
                var list = db.Expenses.Local.ToList();
                db.Activities.Add(new Activity { GroupId = group.Id, UserId = user.Id, Kind = "group_created", Title = group.Name, At = list.Min(e => e.Date).AddDays(-1) });
                db.Activities.AddRange(list.Select(e => new Activity { GroupId = group.Id, UserId = e.PayerId == ayse.Id ? ayseUser.Id : e.PayerId == bora.Id ? boraUser.Id : user.Id, Kind = "expense_added", Title = e.Title, AmountCents = e.AmountCents, At = e.Date }));
                // Denenecek iki örnek: düzeltilmiş bir tutar ve açık bir itiraz.
                var (market, bill) = (list.First(e => e.Title == "Market"), list.First(e => e.Title == "Elektrik faturası"));
                (bill.DisputedBy, bill.DisputeNote, bill.DisputedAt) = (boraUser.Id, "Fatura 280 ₺ değil miydi?", now.AddDays(-3));
                db.Activities.AddRange(
                    new Activity { GroupId = group.Id, UserId = ayseUser.Id, Kind = "budget_set", AmountCents = 150_000, Detail = $"Bütçe: {Tl(120_000)} → {Tl(150_000)}", At = now.AddDays(-6) },
                    new Activity { GroupId = group.Id, UserId = boraUser.Id, Kind = "expense_disputed", Title = bill.Title, AmountCents = bill.AmountCents, At = now.AddDays(-3) },
                    new Activity { GroupId = group.Id, UserId = user.Id, Kind = "expense_edited", Title = market.Title, AmountCents = 42_000, Detail = $"Tutar: {Tl(42_000)} → {Tl(45_000)}\nYöntem: Nakit → Kart", At = now.AddHours(-20) });
                await db.SaveChangesAsync();
                return await tokens.SignIn(http, db, user);
            }).RequireRateLimiting("auth");
        }
    }

    static Expense DemoSample(Guid groupId, string title, long cents, Person payer, string method, string category, DateTime date, params Person[] who) => new()
    {
        GroupId = groupId, Title = title, AmountCents = cents, PayerId = payer.Id, Kind = "expense", Method = method, Category = category, Date = date,
        Participants = who.Select((p, pos) => new ExpenseParticipant { PersonId = p.Id, Pos = pos }).ToList(),
    };

    // İstatistik grafiği boş görünmesin: demo grubuna önceki 5 aydan örnek harcamalar.
    static void AddDemoPast(AppDb db, Guid groupId, DateTime now, Person me, Person ayse, Person bora)
    {
        DateTime At(int monthsAgo, int day, int hour) => new DateTime(now.Year, now.Month, 1, hour, 15, 0, DateTimeKind.Utc).AddMonths(-monthsAgo).AddDays(day - 1);
        db.Expenses.AddRange(
            DemoSample(groupId, "Market", 38_000, me, "card", "market", At(5, 6, 18), me, ayse, bora),
            DemoSample(groupId, "Doğalgaz faturası", 26_000, ayse, "transfer", "bills", At(5, 14, 10), me, ayse, bora),
            DemoSample(groupId, "Kahvaltı", 15_000, bora, "cash", "food", At(5, 22, 11), me, ayse, bora),
            DemoSample(groupId, "Market", 42_000, ayse, "card", "market", At(4, 3, 19), me, ayse, bora),
            DemoSample(groupId, "İnternet faturası", 31_000, me, "transfer", "bills", At(4, 12, 9), me, ayse, bora),
            DemoSample(groupId, "Sinema", 24_000, bora, "card", "fun", At(4, 18, 21), me, ayse, bora),
            DemoSample(groupId, "Otobüs bileti", 9_000, me, "cash", "transport", At(4, 25, 8), me, bora),
            DemoSample(groupId, "Market", 51_000, bora, "card", "market", At(3, 5, 17), me, ayse, bora),
            DemoSample(groupId, "Elektrik faturası", 29_000, ayse, "transfer", "bills", At(3, 13, 12), me, ayse, bora),
            DemoSample(groupId, "Akşam yemeği", 32_000, me, "card", "food", At(3, 20, 20), me, ayse, bora),
            DemoSample(groupId, "Market", 36_000, me, "card", "market", At(2, 4, 18), me, ayse, bora),
            DemoSample(groupId, "Su faturası", 28_000, bora, "transfer", "bills", At(2, 11, 10), me, ayse, bora),
            DemoSample(groupId, "Konser", 45_000, ayse, "card", "fun", At(2, 17, 22), me, ayse),
            DemoSample(groupId, "Taksi", 14_000, bora, "cash", "transport", At(2, 24, 23), me, bora),
            DemoSample(groupId, "Market", 47_000, ayse, "card", "market", At(1, 2, 19), me, ayse, bora),
            DemoSample(groupId, "Doğalgaz faturası", 33_000, me, "transfer", "bills", At(1, 10, 9), me, ayse, bora),
            DemoSample(groupId, "Pide", 21_000, bora, "cash", "food", At(1, 16, 20), me, ayse, bora),
            DemoSample(groupId, "Taksi", 11_000, ayse, "card", "transport", At(1, 23, 1), ayse, bora));
    }
}
