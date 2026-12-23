# Yayindaki veritabanini %USERPROFILE%\OrtakHesap-yedek klasorune yedekler (docs/yayin.md, Yedek).
# Adres Neon CLI'dan alinir (once bir kez: npx neon@9.22.2 auth); hicbir yere yazilmaz.
# Ikinci kopya Neon'un kendisinde: gunluk "yedek-YYYYAAGG" dali, en yeni 3'u durur (bilgisayar bozulursa).
# Ucuncu kopya OneDrive'daki OrtakHesap-yedek klasorunde: ayni sifreli dosyalar, en yeni 30'u durur. Anahtar oraya gitmez.
# Olmazsa 3 kez dener; yine olmazsa Windows bildirimi gosterir ve klasore YEDEK-ALINAMADI.txt yazar.
# Yedekler sifrelidir. Anahtar bu klasorde degil, %USERPROFILE%\.ortakhesap\yedek-anahtar.txt icinde ve yalniz bu Windows
# hesabinin acabilecegi bicimde (DPAPI) durur. Yedegi baska bilgisayarda acmak icin: yedek.ps1 -AnahtariGoster
# Yedegi bos bir veritabanina yuklemek icin: DB_URL ayarliyken yedek.ps1 -Yukle <dosya>
param([int]$Bekle = 600, [switch]$AnahtariGoster, [string]$Yukle)
$ErrorActionPreference = 'Stop'
$klasor = "$env:USERPROFILE\OrtakHesap-yedek"
$disKlasor = "$env:OneDrive\OrtakHesap-yedek"
$uyari = "$klasor\YEDEK-ALINAMADI.txt"
# Ayri npm onbellegi: ortak onbellek (AppData) uygulama icinden ve normal terminalden farkli gorunup bozulabiliyor.
$env:npm_config_cache = "$klasor\npm-onbellek"
$proje = 'muddy-term-73172534'
$anahtarDosyasi = "$env:USERPROFILE\.ortakhesap\yedek-anahtar.txt"

function Get-Anahtar {
    if (Test-Path $anahtarDosyasi) {
        $gizli = Get-Content $anahtarDosyasi | ConvertTo-SecureString
        return [Net.NetworkCredential]::new('', $gizli).Password
    }
    # Anahtar kaybolduysa sessizce yenisi uretilmez: eski yedekler acilamaz hale gelirdi.
    if (Test-Path "$klasor\*.sifreli") { throw "Yedek anahtari yok: $anahtarDosyasi" }
    $bayt = New-Object byte[] 32
    $uretec = [Security.Cryptography.RandomNumberGenerator]::Create()
    $uretec.GetBytes($bayt); $uretec.Dispose()
    $yeni = [Convert]::ToBase64String($bayt)
    New-Item -ItemType Directory -Force (Split-Path $anahtarDosyasi) | Out-Null
    ConvertTo-SecureString $yeni -AsPlainText -Force | ConvertFrom-SecureString | Out-File $anahtarDosyasi -Encoding ascii
    $yeni
}

if ($AnahtariGoster) { Get-Anahtar; exit 0 }
if ($Yukle) {
    try { $env:YEDEK_ANAHTAR = Get-Anahtar; dotnet run "$PSScriptRoot\yedek.cs" -- yukle $Yukle; exit $LASTEXITCODE }
    finally { $env:YEDEK_ANAHTAR = $null }
}

function Get-Dal {
    $json = npx --yes neon@9.22.2 branches list --project-id $proje -o json
    if ($LASTEXITCODE) { throw 'Neon dallari alinamadi' }
    # Ad kalibi sart: production ve elle acilan dallara dokunulmaz.
    @(($json | Out-String | ConvertFrom-Json) | ForEach-Object { $_.name } | Where-Object { $_ -match '^yedek-\d{8}$' } | Sort-Object -Descending)
}

function Invoke-Arac($komut, $hedef) {
    $env:DB_URL = npx --yes neon@9.22.2 connection-string production --project-id $proje | Select-Object -Last 1
    if (-not $env:DB_URL) { throw 'Neon baglantisi alinamadi (internet yok ya da Neon oturumu bitmis: npx neon@9.22.2 auth)' }
    try { $env:YEDEK_ANAHTAR = Get-Anahtar; dotnet run "$PSScriptRoot\yedek.cs" -- $komut $hedef | Out-Host; if ($LASTEXITCODE) { throw "yedek.cs hata verdi ($LASTEXITCODE)" } }
    finally { $env:DB_URL = $null; $env:YEDEK_ANAHTAR = $null }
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

function Copy-DisKopya {
    # OneDrive kapaliyken kopya bilgisayardan disari cikmaz; sessizce basarili sayilmasin.
    if (-not $env:OneDrive -or -not (Get-Process OneDrive -ErrorAction SilentlyContinue)) { throw 'OneDrive calismiyor, dis kopya alinamadi' }
    New-Item -ItemType Directory -Force $disKlasor | Out-Null
    foreach ($dosya in (Get-ChildItem "$klasor\ortakhesap-*.zip.sifreli" | Sort-Object Name -Descending | Select-Object -First 30)) {
        $hedef = "$disKlasor\$($dosya.Name)"
        if (Test-Path $hedef) { continue }
        Copy-Item $dosya.FullName "$hedef.yarim" -Force
        Move-Item "$hedef.yarim" $hedef
    }
    # Yereldeki silinmeler buraya yansitilmaz: yerel klasor bosalirsa dis kopyalar durur.
    Get-ChildItem "$disKlasor\ortakhesap-*.zip.sifreli" | Sort-Object Name -Descending | Select-Object -Skip 30 | Remove-Item
    "OneDrive kopyalari: $(@(Get-ChildItem "$disKlasor\ortakhesap-*.zip.sifreli").Count)" | Out-Host
}

# Adimlar ayri denenir: Neon kopyasi acilamazsa dosya yeniden yazilip eski yedekleri itmesin.
$adimlar = @({ Invoke-Arac al $klasor }, { Invoke-Arac sifrele $klasor }, { New-NeonKopya }, { Copy-DisKopya }, { Invoke-Arac isaretle son-yedek })
$adim = 0
for ($i = 1; $i -le 3; $i++) {
    try {
        while ($adim -lt $adimlar.Count) { & $adimlar[$adim]; $adim++ }
        if (Test-Path $uyari) { Remove-Item $uyari }
        exit 0
    }
    catch { $hata = "$_"; if ($i -lt 3) { Start-Sleep -Seconds $Bekle } }
}

$son = Get-ChildItem "$klasor\ortakhesap-*.zip*" -ErrorAction SilentlyContinue | Sort-Object Name | Select-Object -Last 1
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
