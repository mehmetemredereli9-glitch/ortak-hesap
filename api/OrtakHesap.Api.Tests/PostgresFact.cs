namespace OrtakHesap.Api.Tests;

// Yalnız PostgreSQL'de anlamlı testler: TEST_POSTGRES yoksa geçti değil, atlandı görünür.
static class OnlyPostgres
{
    public static readonly string? Skip = Environment.GetEnvironmentVariable("TEST_POSTGRES") is { Length: > 0 } ? null : "TEST_POSTGRES tanımlı değil";
}

public sealed class PostgresFactAttribute : FactAttribute { public PostgresFactAttribute() => Skip = OnlyPostgres.Skip; }
public sealed class PostgresTheoryAttribute : TheoryAttribute { public PostgresTheoryAttribute() => Skip = OnlyPostgres.Skip; }
