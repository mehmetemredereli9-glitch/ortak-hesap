# Yayindaki veritabanini %USERPROFILE%\OrtakHesap-yedek klasorune yedekler (README, Yedek).
# Adres Neon CLI'dan alinir (once bir kez: npx neon@9.22.2 auth); hicbir yere yazilmaz.
$ErrorActionPreference = 'Stop'
# Ayri npm onbellegi: ortak onbellek (AppData) uygulama icinden ve normal terminalden farkli gorunup bozulabiliyor.
$env:npm_config_cache = "$env:USERPROFILE\OrtakHesap-yedek\npm-onbellek"
$env:DB_URL = npx --yes neon@9.22.2 connection-string production --project-id muddy-term-73172534 | Select-Object -Last 1
if (-not $env:DB_URL) { throw 'Neon baglantisi alinamadi' }
try { dotnet run "$PSScriptRoot\yedek.cs" -- al "$env:USERPROFILE\OrtakHesap-yedek"; exit $LASTEXITCODE }
finally { $env:DB_URL = $null }
