# Patron'un Jarvis (OpenJarvis fork'u) kurulumu — PowerShell'de tek komut:
#   irm https://raw.githubusercontent.com/oguzgunay48/Jarvis/main/patron/kurulum.ps1 | iex
# Yaptıkları:
#   1) Kurulum ve ayar klasörünü ASCII bir yola koyar: C:\OpenJarvis
#      (kullanıcı adındaki Türkçe harf, C:\Users\oğuz, yerel kütüphaneleri bozabiliyor)
#   2) Gerekirse Visual Studio C++ derleme araçlarını kurar (OpenJarvis'in zorunlu Rust eklentisi için)
#   3) OpenJarvis'in kendi Windows kurulumunu SENİN fork'undan çalıştırır (uv, Python ortamı, Ollama, başlangıç modeli)
#   4) RF ekibini (Müdür + 7 kişi) ajan şablonu olarak ekler, RF hesap araçlarını kopyalar
#   5) İstersen daha güçlü yerel model indirir, masaüstüne "Jarvis" kısayolu koyar
& {   # ayrı kapsam: oturumundaki ayarları kirletmesin; 'return' sadece kurulumu durdurur
$ErrorActionPreference = 'Stop'
$Kok  = 'C:\OpenJarvis'
$Repo = 'https://github.com/oguzgunay48/Jarvis.git'
$Ham  = 'https://raw.githubusercontent.com/oguzgunay48/Jarvis/main'
function Bilgi($m) { Write-Host "[Müdür] $m" -ForegroundColor Cyan }
function Uyari($m) { Write-Host "[Müdür] $m" -ForegroundColor Yellow }
function Yolu-Yenile {
    $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' +
                [Environment]::GetEnvironmentVariable('Path', 'User')
}
function Evet($soru) { return ((Read-Host "$soru (E/H)") -match '^[eEyY]') }

Bilgi "Jarvis kurulumu başlıyor. Klasör: $Kok"

# 1) ASCII yol: kurulum + ayar klasörü (kalıcı kullanıcı değişkeni)
[Environment]::SetEnvironmentVariable('OPENJARVIS_HOME', $Kok, 'User')
$env:OPENJARVIS_HOME = $Kok
$env:OPENJARVIS_REPO_URL = $Repo
New-Item -ItemType Directory -Force -Path $Kok | Out-Null
# TEMP kısa yol (C:\Users\OUZ~1\...) olunca projenin betiğinde Remove-Item hata veriyor: ASCII geçici klasör kullan
$env:TEMP = Join-Path $Kok 'tmp'; $env:TMP = $env:TEMP
New-Item -ItemType Directory -Force -Path $env:TEMP | Out-Null

# 2) MSVC derleme araçları
function Test-Msvc {
    $vsw = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
    if (-not (Test-Path $vsw)) { return $false }
    $yol = & $vsw -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath 2>$null
    return [bool]$yol
}
if (-not (Test-Msvc)) {
    Uyari "OpenJarvis'in derlenmesi için Visual Studio C++ derleme araçları gerekiyor (birkaç GB, bir izin penceresi çıkar)."
    if (-not (Evet "Şimdi kurulsun mu?")) { Uyari "Derleme araçları olmadan kurulum tamamlanamaz. Hazır olunca komutu tekrar çalıştır."; return }
    winget install --id Microsoft.VisualStudio.2022.BuildTools -e --accept-package-agreements --accept-source-agreements `
        --override "--wait --quiet --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
    if (-not (Test-Msvc)) { Uyari "Derleme araçları görünmüyor. Bilgisayarı yeniden başlatıp komutu tekrar çalıştır."; return }
}
Bilgi "Derleme araçları hazır."

# 2b) Ollama'yı ÖNCEDEN kur: projenin betiği OllamaSetup'ı "Start-Process -Wait" ile çalıştırıyor; kurulum
#     Ollama uygulamasını açınca PowerShell o uygulama kapanana kadar bekliyor (takılma). Biz beklemeden kurup
#     ollama.exe'nin oluşmasını izliyoruz; projenin betiği Ollama'yı hazır bulup atlıyor.
Yolu-Yenile
$ollamaYol = Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama.exe'
if (-not (Get-Command ollama -ErrorAction SilentlyContinue) -and -not (Test-Path $ollamaYol)) {
    Bilgi "Ollama indiriliyor (~150 MB)..."
    $kur = Join-Path $Kok 'OllamaSetup.exe'
    Invoke-WebRequest 'https://ollama.com/download/OllamaSetup.exe' -OutFile $kur -UseBasicParsing
    Start-Process -FilePath $kur -ArgumentList '/S'          # -Wait YOK (bilerek)
    $son = (Get-Date).AddMinutes(5)
    while (-not (Test-Path $ollamaYol) -and (Get-Date) -lt $son) { Start-Sleep -Seconds 3 }
    Start-Sleep -Seconds 5
    if (-not (Test-Path $ollamaYol)) { Uyari "Ollama kurulamadı; ollama.com'dan elle kurup komutu tekrar çalıştır."; return }
    Bilgi "Ollama kuruldu. Açılan Ollama penceresini kapatabilirsin."
}
$env:Path = (Split-Path $ollamaYol) + ';' + $env:Path

# 3) OpenJarvis'in kendi Windows kurulumu (senin fork'undan)
$betik = Join-Path $Kok 'openjarvis-install.ps1'
Invoke-WebRequest "$Ham/deploy/windows/install.ps1" -OutFile $betik -UseBasicParsing
Bilgi "OpenJarvis kuruluyor (uv, Python ortamı, Ollama, başlangıç modeli; birkaç dakika)..."
& powershell -NoProfile -ExecutionPolicy Bypass -File $betik -SkipService
if ($LASTEXITCODE -ne 0) { Uyari "OpenJarvis kurulumu hata verdi; yukarıdaki mesajın ekran görüntüsünü Müdür'e gönder."; return }
Yolu-Yenile
$Src = Join-Path $Kok 'src'

# 4) RF ekibi + RF hesap araçları
New-Item -ItemType Directory -Force -Path (Join-Path $Kok 'templates'), (Join-Path $Kok 'araclar') | Out-Null
Copy-Item (Join-Path $Src 'patron\ekip\*.toml') (Join-Path $Kok 'templates') -Force
Copy-Item (Join-Path $Src 'patron\araclar\*.py') (Join-Path $Kok 'araclar') -Force
$isaret = Join-Path $Kok '.boss_ekip'
if (-not (Test-Path $isaret)) {
    Push-Location $Src
    $ekip = [ordered]@{ mudur='Müdür'; haki='Haki Abi'; doruk='Doruk Abi'; alper='Alper Hoca';
                        yusuf='Yusuf Abi'; seyit='Seyit Abi'; burak='Burak'; mehmet='Mehmet' }
    foreach ($k in $ekip.Keys) {
        & uv run jarvis agents create --name $ekip[$k] --template "boss_$k"
    }
    Pop-Location
    Set-Content -Path $isaret -Value 'ok'
    Bilgi "RF ekibi eklendi (Müdür + 7 kişi)."
} else {
    Bilgi "RF ekibi zaten ekli; şablonlar güncellendi."
}

# 5) Daha güçlü yerel model (isteğe bağlı) ve kısayol
Uyari "Başlangıç modeli küçük (qwen3.5:2b); Türkçe ve RF'te zayıf kalabilir."
if (Evet "Daha güçlü qwen3.5:9b modeli indirilsin mi? (~6 GB, bilgisayar hızına göre yavaş olabilir)") {
    & ollama pull 'qwen3.5:9b'
    if ($LASTEXITCODE -eq 0) {
        Push-Location $Src
        & uv run jarvis config set intelligence.default_model 'qwen3.5:9b'
        Pop-Location
    }
}
# Masaüstü kısayolları (Jarvis + Jarvis Arayuz)
& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Src 'patron\kisayollar.ps1')
# Arayüz (jarvis gui) için Node.js 22+ gerekir
Yolu-Yenile
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    if (Evet "Mavi arayüz için Node.js kurulsun mu?") {
        winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements
        Yolu-Yenile
    }
}
if ((Get-Command npm.cmd -ErrorAction SilentlyContinue) -and -not (Test-Path (Join-Path $Src 'frontend\node_modules'))) {
    Bilgi "Arayüz dosyaları hazırlanıyor (npm install)..."
    Push-Location (Join-Path $Src 'frontend'); & npm.cmd install; Pop-Location
}

Bilgi "Kurulum tamam. Masaüstündeki 'Jarvis Arayuz' (mavi ekran) ya da 'Jarvis' (sohbet) simgesiyle başlat."
Bilgi "Ekip listesi: uv run jarvis agents list   ·   Durum: uv run jarvis doctor"
}
