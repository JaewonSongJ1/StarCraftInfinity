param(
    [switch]$FrameworkDependent,
    [switch]$SkipZip,
    [string]$OutputDir = "dist\StarCraftInfinity"
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

$Root = Split-Path -Parent $PSScriptRoot
Push-Location $Root

try {
    Write-Host "=== 1. Building StarCraftInfinity.exe (Launcher) ===" -ForegroundColor Cyan
    $csc = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
    if (-not (Test-Path $csc)) {
        throw "csc.exe not found at $csc"
    }
    $iconPath = Join-Path $Root "client\assets\branding\icon.ico"
    $launcherSrc = Join-Path $Root "tools\Launcher\Program.cs"
    # Build into a scratch folder: overwriting the tracked StarCraftInfinity.exe would leave a
    # binary-only change in git every time a release is packaged.
    $launcherBuildDir = Join-Path $Root "dist\launcher-build"
    New-Item -ItemType Directory -Force -Path $launcherBuildDir | Out-Null
    $launcherOut = Join-Path $launcherBuildDir "StarCraftInfinity.exe"

    $cscArgs = @(
        "/nologo",
        "/target:winexe",
        "/optimize+",
        "/codepage:65001",
        "/r:System.Windows.Forms.dll",
        "/out:$launcherOut"
    )
    if (Test-Path $iconPath) {
        $cscArgs += "/win32icon:$iconPath"
    }
    $cscArgs += $launcherSrc

    & $csc @cscArgs
    if ($LASTEXITCODE -ne 0) {
        throw "Failed to compile StarCraftInfinity.exe (exit code $LASTEXITCODE)"
    }
    Write-Host "Built: $launcherOut" -ForegroundColor Green

    Write-Host "`n=== 2. Publishing ScxTool (Local Server Engine) ===" -ForegroundColor Cyan
    $stageDir = Join-Path $Root $OutputDir
    if (Test-Path $stageDir) {
        Remove-Item -Recurse -Force $stageDir
    }
    $appDir = Join-Path $stageDir "app"
    New-Item -ItemType Directory -Force -Path $appDir | Out-Null

    $csproj = Join-Path $Root "tools\ScxTool\ScxTool.csproj"
    if ($FrameworkDependent) {
        Write-Host "Mode: Framework-dependent (ASP.NET Core Runtime 8 required on target PC)" -ForegroundColor Yellow
        dotnet publish $csproj -c Release -o $appDir
    }
    else {
        Write-Host "Mode: Self-contained single-file win-x64 (No .NET runtime required on target PC)" -ForegroundColor Green
        dotnet publish $csproj -c Release -r win-x64 --self-contained true `
            -p:PublishSingleFile=true `
            -p:IncludeNativeLibrariesForSelfExtract=true `
            -p:DebugType=none `
            -p:DebugSymbols=false `
            --source "https://api.nuget.org/v3/index.json" `
            -o $appDir
    }
    if ($LASTEXITCODE -ne 0) {
        throw "dotnet publish failed (exit code $LASTEXITCODE). If offline, retry with -FrameworkDependent."
    }

    Write-Host "`n=== 3. Staging Release Files ===" -ForegroundColor Cyan
    Copy-Item $launcherOut (Join-Path $stageDir "StarCraftInfinity.exe")
    Copy-Item (Join-Path $Root "README.md") (Join-Path $stageDir "README.md")
    Copy-Item -Recurse (Join-Path $Root "client") (Join-Path $stageDir "client")
    Copy-Item -Recurse (Join-Path $Root "scenarios") (Join-Path $stageDir "scenarios")

    $campaignOut = Join-Path $stageDir "campaign"
    New-Item -ItemType Directory -Force -Path $campaignOut | Out-Null

    # Base maps: the tournament maps kept in Git (base_maps/original: each .scx with its .layers terrain file, which
    # places units without the game's tileset files, and catalog.json). The full pool in work/base_maps stays out.
    $originalMapsSrc = Join-Path $Root "base_maps\original"
    $originalMapsOut = Join-Path $stageDir "base_maps\original"
    New-Item -ItemType Directory -Force -Path $originalMapsOut | Out-Null
    $maps = @(Get-ChildItem -Path $originalMapsSrc -File -ErrorAction SilentlyContinue |
        Where-Object { $_.Extension -eq ".scx" -or $_.Extension -eq ".layers" -or $_.Name -eq "catalog.json" })
    $mapCount = @($maps | Where-Object { $_.Extension -eq ".scx" }).Count
    if ($mapCount -eq 0) {
        throw "No base maps in base_maps\original (the tournament maps kept in Git). Check out the repository's base_maps folder; a release without maps cannot build missions."
    }
    foreach ($m in $maps) {
        Copy-Item $m.FullName (Join-Path $originalMapsOut $m.Name) -Force
    }
    $layerCount = @($maps | Where-Object { $_.Extension -eq ".layers" }).Count
    Write-Host "Copied $mapCount base map(s) and $layerCount terrain layer file(s) into base_maps/original." -ForegroundColor Green

    if (-not $SkipZip) {
        Write-Host "`n=== 4. Creating Release Archive ===" -ForegroundColor Cyan
        $zipPath = Join-Path $Root "dist\StarCraftInfinity-win-x64.zip"
        if (Test-Path $zipPath) {
            Remove-Item -Force $zipPath
        }
        Compress-Archive -Path (Join-Path $stageDir "*") -DestinationPath $zipPath -CompressionLevel Optimal
        $zipSizeMb = [math]::Round((Get-Item $zipPath).Length / 1MB, 2)
        Write-Host "Release ZIP ready: $zipPath ($zipSizeMb MB)" -ForegroundColor Green
    }

    Write-Host "`nDone! Output directory: $stageDir" -ForegroundColor Green
}
finally {
    Pop-Location
}
