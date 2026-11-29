# Masaustu kisayollari: "Jarvis" (sohbet) ve "Jarvis Arayuz" (mavi ekran: sunucu + tarayici arayuzu).
# Tek basina: irm https://raw.githubusercontent.com/oguzgunay48/Jarvis/main/patron/kisayollar.ps1 | iex
# (Bilerek sadece ASCII: PowerShell 5.1 BOM'suz UTF-8'i yanlis okuyabiliyor.)
& {
    $Kok = if ($env:OPENJARVIS_HOME) { $env:OPENJARVIS_HOME } else { 'C:\OpenJarvis' }
    $Src = Join-Path $Kok 'src'
    $ikon = Join-Path $Src 'frontend\src-tauri\icons\icon.ico'
    $masaustu = [Environment]::GetFolderPath('Desktop')
    $sh = New-Object -ComObject WScript.Shell
    $ortam = "`$env:OPENJARVIS_HOME='$Kok'; Set-Location '$Src'"

    $k = $sh.CreateShortcut((Join-Path $masaustu 'Jarvis.lnk'))
    $k.TargetPath = 'powershell.exe'
    $k.Arguments = "-NoProfile -NoExit -Command `"$ortam; uv run jarvis`""
    $k.WorkingDirectory = $Src
    $k.Description = 'Jarvis sohbet (komut satiri)'
    if (Test-Path $ikon) { $k.IconLocation = $ikon }
    $k.Save()

    # Arayuz: sunucuyu ve mavi ekrani acar; PowerShell penceresi kucuk (simge durumunda) kalir.
    # O pencereyi kapatirsan arayuz de kapanir.
    $k = $sh.CreateShortcut((Join-Path $masaustu 'Jarvis Arayuz.lnk'))
    $k.TargetPath = 'powershell.exe'
    $k.Arguments = "-NoProfile -WindowStyle Minimized -Command `"$ortam; uv run jarvis gui`""
    $k.WorkingDirectory = $Src
    $k.Description = 'Jarvis arayuzu (tarayicida acilir)'
    if (Test-Path $ikon) { $k.IconLocation = $ikon }
    $k.Save()

    Write-Host "[Mudur] Masaustune 'Jarvis' ve 'Jarvis Arayuz' kisayollari kondu." -ForegroundColor Cyan
}
