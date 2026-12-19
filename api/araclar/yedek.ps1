# Yayindaki veritabanini %USERPROFILE%\OrtakHesap-yedek klasorune yedekler (README, Yedek).
# Adres Neon CLI'dan alinir (once bir kez: npx neon@9.22.2 auth); hicbir yere yazilmaz.
# Ikinci kopya Neon'un kendisinde: gunluk "yedek-YYYYAAGG" dali, en yeni 3'u durur (bilgisayar bozulursa).
# Olmazsa 3 kez dener; yine olmazsa Windows bildirimi gosterir ve klasore YEDEK-ALINAMADI.txt yazar.
param([int]$Bekle = 600)
$ErrorActionPreference = 'Stop'
$klasor = "$env:USERPROFILE\OrtakHesap-yedek"
$uyari = "$klasor\YEDEK-ALINAMADI.txt"
# Ayri npm onbellegi: ortak onbellek (AppData) uygulama icinden ve normal terminalden farkli gorunup bozulabiliyor.
$env:npm_config_cache = "$klasor\npm-onbellek"
$proje = 'muddy-term-73172534'

function Get-Dal {
    $json = npx --yes neon@9.22.2 branches list --project-id $proje -o json
    if ($LASTEXITCODE) { throw 'Neon dallari alinamadi' }
    # Ad kalibi sart: production ve elle acilan dallara dokunulmaz.
    @(($json | Out-String | ConvertFrom-Json) | ForEach-Object { $_.name } | Where-Object { $_ -match '^yedek-\d{8}$' } | Sort-Object -Descending)
}

function Invoke-Arac($komut, $hedef) {
    $env:DB_URL = npx --yes neon@9.22.2 connection-string production --project-id $proje | Select-Object -Last 1
    if (-not $env:DB_URL) { throw 'Neon baglantisi alinamadi (internet yok ya da Neon oturumu bitmis: npx neon@9.22.2 auth)' }
    try { dotnet run "$PSScriptRoot\yedek.cs" -- $komut $hedef | Out-Host; if ($LASTEXITCODE) { throw "yedek.cs hata verdi ($LASTEXITCODE)" } }
    finally { $env:DB_URL = $null }
}

function New-NeonKopya {
    $bugun = "yedek-$(Get-Date -Format yyyyMMdd)"
    if ((Get-Dal) -notcontains $bugun) {
        npx --yes neon@9.22.2 branches create --project-id $proje --name $bugun --parent production --no-compute --no-secrets | Out-Null
        if ($LASTEXITCODE -or (Get-Dal) -notcontains $bugun) { throw 'Neon kopyasi acilamadi' }
    }
    foreach ($eski in (Get-Dal | Select-Object -Skip 3)) { npx --yes neon@9.22.2 branches delete $eski --project-id $proje | Out-Null }
    "Neon kopyalari: $((Get-Dal) -join ', ')" | Out-Host
}

# Adimlar ayri denenir: Neon kopyasi acilamazsa dosya yeniden yazilip eski yedekleri itmesin.
$adimlar = @({ Invoke-Arac al $klasor }, { New-NeonKopya }, { Invoke-Arac isaretle son-yedek })
$adim = 0
for ($i = 1; $i -le 3; $i++) {
    try {
        while ($adim -lt $adimlar.Count) { & $adimlar[$adim]; $adim++ }
        if (Test-Path $uyari) { Remove-Item $uyari }
        exit 0
    }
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
