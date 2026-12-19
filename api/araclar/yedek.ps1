# Yayindaki veritabanini %USERPROFILE%\OrtakHesap-yedek klasorune yedekler (README, Yedek).
# Adres Neon CLI'dan alinir (once bir kez: neon auth); hicbir yere yazilmaz.
$ErrorActionPreference = 'Stop'
$env:DB_URL = neon connection-string production --project-id muddy-term-73172534 | Select-Object -Last 1
if (-not $env:DB_URL) { throw 'Neon baglantisi alinamadi' }
try { dotnet run "$PSScriptRoot\yedek.cs" -- al "$env:USERPROFILE\OrtakHesap-yedek"; exit $LASTEXITCODE }
finally { $env:DB_URL = $null }
