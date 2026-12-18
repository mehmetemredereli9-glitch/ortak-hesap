using System.Net.Mail;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;
using OrtakHesap.Api;

var builder = WebApplication.CreateBuilder(args);

// Anahtar kodda değil: geliştirmede user-secrets (README), testte test ayarı, yayında ortam değişkeni Jwt__Key.
var jwtKey = builder.Configuration["Jwt:Key"];
if (string.IsNullOrEmpty(jwtKey) || Encoding.UTF8.GetByteCount(jwtKey) < 32)
    throw new InvalidOperationException("Jwt:Key ayarı yok veya 32 bayttan kısa. README'deki user-secrets adımına bakın.");
var signingKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtKey));

builder.Services.AddDbContext<AppDb>(o => o.UseSqlite(builder.Configuration.GetConnectionString("Db") ?? "Data Source=ortakhesap.db"));
builder.Services.AddAuthentication().AddJwtBearer(o =>
{
    o.MapInboundClaims = false; // "sub" adıyla kalsın
    o.TokenValidationParameters = new() { IssuerSigningKey = signingKey, ValidateIssuer = false, ValidateAudience = false };
});
builder.Services.AddAuthorization();
// Token Authorization başlığında gider, çerez yok; bu yüzden her kaynağa açık CORS güvenli.
builder.Services.AddCors(o => o.AddDefaultPolicy(p => p.AllowAnyOrigin().AllowAnyHeader().AllowAnyMethod()));

var app = builder.Build();

// shortcut: EnsureCreated şema değişikliğini uygulamaz; PostgreSQL'e geçerken EF migrations'a geçilecek.
using (var scope = app.Services.CreateScope())
    scope.ServiceProvider.GetRequiredService<AppDb>().Database.EnsureCreated();

app.UseCors();
app.UseAuthentication();
app.UseAuthorization();

var hasher = new PasswordHasher<User>();
string[] kinds = ["expense", "settlement"], methods = ["card", "cash", "transfer"],
    categories = ["market", "food", "bills", "rent", "transport", "fun", "other"],
    imageTypes = ["image/jpeg", "image/png", "image/webp", "image/heic"];
const int MaxReceiptBytes = 5 * 1024 * 1024;
const long MaxAmountCents = 100_000_000_000; // 1 milyar ₺; JS'in güvenli tam sayı sınırının çok altında

static IResult Error(string message, int status = 400) => Results.Json(new { error = message }, statusCode: status);
static Guid UserId(ClaimsPrincipal u) => Guid.Parse(u.FindFirstValue("sub")!);

string Token(User u) => new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
{
    Claims = new Dictionary<string, object> { ["sub"] = u.Id.ToString() },
    Expires = DateTime.UtcNow.AddDays(30),
    SigningCredentials = new(signingKey, SecurityAlgorithms.HmacSha256),
});

// ---- Hesap ----

app.MapPost("/auth/register", async (RegisterReq r, AppDb db) =>
{
    var email = r.Email?.Trim().ToLowerInvariant() ?? "";
    var name = r.Name?.Trim() ?? "";
    if (!MailAddress.TryCreate(email, out var addr) || addr.Address != email || !email.Contains('.'))
        return Error("Geçerli bir e-posta girin");
    if ((r.Password?.Length ?? 0) < 8) return Error("Şifre en az 8 karakter olmalı");
    if (name.Length is 0 or > 50) return Error("İsim girin");
    if (await db.Users.AnyAsync(u => u.Email == email)) return Error("Bu e-posta zaten kayıtlı", 409);
    var user = new User { Email = email, Name = name };
    user.PasswordHash = hasher.HashPassword(user, r.Password!);
    db.Users.Add(user);
    await db.SaveChangesAsync();
    return Results.Ok(new { token = Token(user) });
});

app.MapPost("/auth/login", async (LoginReq r, AppDb db) =>
{
    var email = r.Email?.Trim().ToLowerInvariant() ?? "";
    var user = await db.Users.FirstOrDefaultAsync(u => u.Email == email);
    if (user is null || hasher.VerifyHashedPassword(user, user.PasswordHash, r.Password ?? "") == PasswordVerificationResult.Failed)
        return Error("E-posta veya şifre hatalı", 401);
    return Results.Ok(new { token = Token(user) });
});

app.MapGet("/me", async (ClaimsPrincipal u, AppDb db) =>
{
    var uid = UserId(u);
    var me = await db.Users.Where(x => x.Id == uid).Select(x => new { x.Id, x.Email, x.Name }).FirstOrDefaultAsync();
    return me is null ? Results.Unauthorized() : Results.Ok(me);
}).RequireAuthorization();

// ---- Gruplar ----

app.MapGet("/groups", async (ClaimsPrincipal u, AppDb db) =>
{
    var uid = UserId(u);
    return await db.Groups.Where(g => g.Members.Any(m => m.UserId == uid)).OrderBy(g => g.Name).Select(g => new { g.Id, g.Name }).ToListAsync();
}).RequireAuthorization();

app.MapPost("/groups", async (NameReq r, ClaimsPrincipal u, AppDb db) =>
{
    var name = r.Name?.Trim() ?? "";
    if (name.Length is 0 or > 50) return Error("Grup adı girin");
    var user = await db.Users.FindAsync(UserId(u));
    if (user is null) return Results.Unauthorized();
    var group = new Group { Name = name };
    group.Members.Add(new GroupMember { UserId = user.Id });
    db.Groups.Add(group);
    db.People.Add(new Person { GroupId = group.Id, UserId = user.Id, Name = user.Name });
    await db.SaveChangesAsync();
    return Results.Ok(new { group.Id, group.Name });
}).RequireAuthorization();

app.MapPost("/groups/join", async (CodeReq r, ClaimsPrincipal u, AppDb db) =>
{
    var code = r.Code?.Trim().ToUpperInvariant() ?? "";
    var invite = await db.Invites.FirstOrDefaultAsync(i => i.Code == code);
    if (invite is null) return Error("Davet kodu bulunamadı", 404);
    var user = await db.Users.FindAsync(UserId(u));
    if (user is null) return Results.Unauthorized();
    if (!await db.Members.AnyAsync(m => m.GroupId == invite.GroupId && m.UserId == user.Id))
        db.Members.Add(new GroupMember { GroupId = invite.GroupId, UserId = user.Id });
    if (!await db.People.AnyAsync(p => p.GroupId == invite.GroupId && p.UserId == user.Id))
        db.People.Add(new Person { GroupId = invite.GroupId, UserId = user.Id, Name = user.Name });
    await db.SaveChangesAsync();
    var group = await db.Groups.FindAsync(invite.GroupId);
    return Results.Ok(new { group!.Id, group.Name });
}).RequireAuthorization();

// Bu yolun altındaki her uç nokta: kullanıcı grubun üyesi değilse 403.
var grp = app.MapGroup("/groups/{groupId:guid}").RequireAuthorization().AddEndpointFilter(async (ctx, next) =>
{
    var http = ctx.HttpContext;
    var groupId = Guid.Parse((string)http.Request.RouteValues["groupId"]!);
    var uid = UserId(http.User);
    var db = http.RequestServices.GetRequiredService<AppDb>();
    if (!await db.Members.AnyAsync(m => m.GroupId == groupId && m.UserId == uid)) return Results.Forbid();
    return await next(ctx);
});

grp.MapGet("", async (Guid groupId, AppDb db) =>
{
    var group = await db.Groups.FindAsync(groupId);
    var people = await db.People.Where(p => p.GroupId == groupId).OrderBy(p => p.CreatedAt)
        .Select(p => new { p.Id, p.Name, p.UserId }).ToListAsync();
    var expenses = await db.Expenses.Where(e => e.GroupId == groupId).OrderByDescending(e => e.Date)
        .Select(e => new
        {
            e.Id, e.Title, e.AmountCents, e.PayerId, e.Kind, e.Method, e.Category,
            Date = DateTime.SpecifyKind(e.Date, DateTimeKind.Utc), // SQLite Kind'ı kaybeder; istemci yerel saat sanmasın
            HasReceipt = e.Receipt != null,
            ParticipantIds = e.Participants.OrderBy(p => p.Pos).Select(p => p.PersonId).ToList(),
        }).ToListAsync();
    return Results.Ok(new { group!.Id, group.Name, people, expenses });
});

grp.MapPost("/invite", async (Guid groupId, AppDb db) =>
{
    // Grubun tek bir kodu olur; tekrar istenince aynısı döner.
    var invite = await db.Invites.FirstOrDefaultAsync(i => i.GroupId == groupId);
    if (invite is null)
    {
        // 31 harf/rakam, 10 hane ≈ 50 bit: tahmin edilemez. Karışan 0/O, 1/I/L yok.
        invite = new InviteCode { GroupId = groupId, Code = RandomNumberGenerator.GetString("ABCDEFGHJKMNPQRSTUVWXYZ23456789", 10) };
        db.Invites.Add(invite);
        await db.SaveChangesAsync();
    }
    return Results.Ok(new { code = invite.Code });
});

// ---- Kişiler ----

grp.MapPost("/people", async (Guid groupId, NameReq r, AppDb db) =>
{
    var name = r.Name?.Trim() ?? "";
    if (name.Length is 0 or > 50) return Error("İsim girin");
    var tr = System.Globalization.CultureInfo.GetCultureInfo("tr-TR");
    var names = await db.People.Where(p => p.GroupId == groupId).Select(p => p.Name).ToListAsync();
    if (names.Any(n => string.Compare(n, name, tr, System.Globalization.CompareOptions.IgnoreCase) == 0)) return Error("Bu isim zaten var", 409);
    var person = new Person { GroupId = groupId, Name = name };
    db.People.Add(person);
    await db.SaveChangesAsync();
    return Results.Ok(new { person.Id, person.Name });
});

grp.MapDelete("/people/{id:guid}", async (Guid groupId, Guid id, AppDb db) =>
{
    var person = await db.People.FirstOrDefaultAsync(p => p.Id == id && p.GroupId == groupId);
    if (person is null) return Results.NotFound();
    if (person.UserId is not null) return Error("Grup üyesi silinemez", 409);
    if (await db.Expenses.AnyAsync(e => e.PayerId == id) || await db.Participants.AnyAsync(p => p.PersonId == id))
        return Error("Kişinin harcaması var", 409);
    db.People.Remove(person);
    await db.SaveChangesAsync();
    return Results.NoContent();
});

// ---- Harcamalar ----

grp.MapPost("/expenses", async (Guid groupId, ExpenseReq r, AppDb db) =>
{
    var title = r.Title?.Trim() ?? "";
    var ids = r.ParticipantIds ?? [];
    if (title.Length is 0 or > 100) return Error("Açıklama girin");
    if (r.AmountCents is <= 0 or > MaxAmountCents) return Error("Tutar 0'dan büyük olmalı");
    if (!kinds.Contains(r.Kind) || !methods.Contains(r.Method) || !categories.Contains(r.Category)) return Error("Geçersiz tür, yöntem veya kategori");
    if (ids.Length == 0 || ids.Distinct().Count() != ids.Length) return Error("Katılımcılar boş veya tekrarlı");
    if (r.Kind == "settlement" && (ids.Length != 1 || ids[0] == r.PayerId)) return Error("Ödeme tek bir başka kişiye yapılır");
    var groupPeople = await db.People.Where(p => p.GroupId == groupId).Select(p => p.Id).ToListAsync();
    if (!groupPeople.Contains(r.PayerId) || ids.Any(id => !groupPeople.Contains(id))) return Error("Ödeyen ve katılımcılar bu grubun kişileri olmalı");
    var e = new Expense
    {
        GroupId = groupId, Title = title, AmountCents = r.AmountCents, PayerId = r.PayerId,
        Kind = r.Kind!, Method = r.Method!, Category = r.Category!, // yukarıda listelerle doğrulandı
        Participants = ids.Select((id, pos) => new ExpenseParticipant { PersonId = id, Pos = pos }).ToList(),
    };
    db.Expenses.Add(e);
    await db.SaveChangesAsync();
    return Results.Ok(new { e.Id });
});

grp.MapDelete("/expenses/{id:guid}", async (Guid groupId, Guid id, AppDb db) =>
{
    var n = await db.Expenses.Where(e => e.Id == id && e.GroupId == groupId).ExecuteDeleteAsync();
    return n == 0 ? Results.NotFound() : Results.NoContent();
});

// ---- Fiş ----

grp.MapPut("/expenses/{id:guid}/receipt", async (Guid groupId, Guid id, HttpRequest req, AppDb db) =>
{
    var e = await db.Expenses.FirstOrDefaultAsync(x => x.Id == id && x.GroupId == groupId);
    if (e is null) return Results.NotFound();
    var type = req.ContentType?.Split(';')[0].Trim().ToLowerInvariant();
    if (type is null || !imageTypes.Contains(type)) return Error("Fiş JPEG, PNG, WEBP veya HEIC olmalı");
    if (req.ContentLength > MaxReceiptBytes) return Error("Fiş en fazla 5 MB olabilir", 413);
    using var ms = new MemoryStream();
    await req.Body.CopyToAsync(ms);
    if (ms.Length is 0 or > MaxReceiptBytes) return Error("Fiş boş veya 5 MB'tan büyük", 413);
    e.Receipt = ms.ToArray();
    e.ReceiptType = type;
    await db.SaveChangesAsync();
    return Results.NoContent();
});

grp.MapGet("/expenses/{id:guid}/receipt", async (Guid groupId, Guid id, HttpResponse res, AppDb db) =>
{
    var e = await db.Expenses.FirstOrDefaultAsync(x => x.Id == id && x.GroupId == groupId);
    if (e?.Receipt is null) return Results.NotFound();
    res.Headers.XContentTypeOptions = "nosniff";
    return Results.File(e.Receipt, e.ReceiptType);
});

app.Run();

record RegisterReq(string? Email, string? Password, string? Name);
record LoginReq(string? Email, string? Password);
record NameReq(string? Name);
record CodeReq(string? Code);
record ExpenseReq(string? Title, long AmountCents, Guid PayerId, Guid[]? ParticipantIds, string? Kind, string? Method, string? Category);

public partial class Program;
