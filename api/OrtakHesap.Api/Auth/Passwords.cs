using System.Net.Mail;
using Microsoft.AspNetCore.Identity;

namespace OrtakHesap.Api;

// Şifre ve e-posta kuralları.
public static class Passwords
{
    internal static readonly PasswordHasher<User> hasher = new PasswordHasher<User>();
    internal static readonly User dummyUser = new User { Email = "", Name = "" };
    internal static readonly string dummyHash = hasher.HashPassword(dummyUser, "zamanlama-icin-sahte-sifre");
    static readonly string[] commonPasswords = ["12345678", "123456789", "1234567890", "password", "password1", "qwertyui", "qwerty123", "11111111",
        "00000000", "87654321", "abcd1234", "iloveyou", "sifre123", "parola123", "asdfghjk", "galatasaray", "fenerbahce", "besiktas"];

    // Boyut sınırı: çok uzun şifre hash'i sunucuyu yorar. Yaygın/tahmin edilir şifreler reddedilir.
    internal static string? PasswordProblem(string? p, string email)
    {
        if (p is null || p.Length < 8) return "Şifre en az 8 karakter olmalı";
        if (p.Length > 128) return "Şifre en fazla 128 karakter olabilir";
        if (p.Distinct().Count() < 4 || commonPasswords.Contains(p.ToLowerInvariant()) || p.Equals(email, StringComparison.OrdinalIgnoreCase)
            || p.Equals(email.Split('@')[0], StringComparison.OrdinalIgnoreCase))
            return "Bu şifre çok kolay tahmin edilir; başka bir şifre seçin";
        return null;
    }

    internal static bool ValidEmail(string email) => email.Length <= 254 && MailAddress.TryCreate(email, out var addr) && addr.Address == email && email.Contains('.');
}
