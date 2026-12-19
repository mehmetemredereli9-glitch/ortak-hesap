# Yayindaki veritabanini %USERPROFILE%\OrtakHesap-yedek klasorune yedekler (README, Yedek).
# Adres Neon CLI'dan alinir (once bir kez: npx neon@9.22.2 auth); hicbir yere yazilmaz.
# Olmazsa 3 kez dener; yine olmazsa Windows bildirimi gosterir ve klasore YEDEK-ALINAMADI.txt yazar.
param([int]$Bekle = 600)
$ErrorActionPreference = 'Stop'
$klasor = "$env:USERPROFILE\OrtakHesap-yedek"
$uyari = "$klasor\YEDEK-ALINAMADI.txt"
# Ayri npm onbellegi: ortak onbellek (AppData) uygulama icinden ve normal terminalden farkli gorunup bozulabiliyor.
$env:npm_config_cache = "$klasor\npm-onbellek"

function Invoke-Yedek {
    $env:DB_URL = npx --yes neon@9.22.2 connection-string production --project-id muddy-term-73172534 | Select-Object -Last 1
    if (-not $env:DB_URL) { throw 'Neon baglantisi alinamadi (internet yok ya da Neon oturumu bitmis: npx neon@9.22.2 auth)' }
    try { dotnet run "$PSScriptRoot\yedek.cs" -- al $klasor | Out-Host; if ($LASTEXITCODE) { throw "yedek.cs hata verdi ($LASTEXITCODE)" } }
    finally { $env:DB_URL = $null }
}

for ($i = 1; $i -le 3; $i++) {
    try { Invoke-Yedek; if (Test-Path $uyari) { Remove-Item $uyari }; exit 0 }
    catch { $hata = "$_"; if ($i -lt 3) { Start-Sleep -Seconds $Bekle } }
}

$son = Get-ChildItem "$klasor\ortakhesap-*.zip" -ErrorAction SilentlyContinue | Sort-Object Name | Select-Object -Last 1
$metin = "$hata. Son yedek: $(if ($son) { $son.LastWriteTime.ToString('dd.MM.yyyy HH:mm') } else { 'yok' })"
New-Item -ItemType Directory -Force $klasor | Out-Null
"$(Get-Date -Format 'dd.MM.yyyy HH:mm') $metin" | Out-File $uyari -Encoding utf8
$null = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
$xml = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
$satir = $xml.GetElementsByTagName('text')
$null = $satir.Item(0).AppendChild($xml.CreateTextNode('Ortak Hesap: yedek alinamadi'))
$null = $satir.Item(1).AppendChild($xml.CreateTextNode($metin))
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe').Show([Windows.UI.Notifications.ToastNotification]::new($xml))
exit 1
