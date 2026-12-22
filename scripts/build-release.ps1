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
    $launcherOut = Join-Path $Root "StarCraftInfinity.exe"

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
    Copy-Item (Join-Path $Root "campaign\campaign_state.json") (Join-Path $campaignOut "campaign_state.json")

    $baseMapsOut = Join-Path $stageDir "base_maps"
    New-Item -ItemType Directory -Force -Path $baseMapsOut | Out-Null
    $copiedMaps = 0
    foreach ($srcMapDir in @((Join-Path $Root "base_maps"), (Join-Path $Root "work\base_maps"))) {
        if (Test-Path $srcMapDir) {
            $maps = Get-ChildItem -Path $srcMapDir -Filter "*.scx" -File -ErrorAction SilentlyContinue
            foreach ($m in $maps) {
                Copy-Item $m.FullName (Join-Path $baseMapsOut $m.Name) -Force
                $copiedMaps++
            }
            if ($copiedMaps -gt 0) { break }
        }
    }

    if ($copiedMaps -eq 0) {
        $mapReadme = @"
StarCraft Infinity — base_maps 폴더 안내

이 폴더에 4인용 스타크래프트 공식 브루드 워 맵(.scx) 파일을 넣어두면 미션 생성 시 기본 지형으로 사용됩니다.
(예: (4)Polypoid 1.75.scx, (4)Fighting Spirit.scx 등)

이 폴더가 비어 있어도, StarCraft가 설치되어 있으면 환경 설정의 설치 경로(Maps 폴더)에서
공식 .scx 맵을 자동으로 찾아 사용합니다.
"@
        Set-Content -Path (Join-Path $baseMapsOut "README.txt") -Value $mapReadme -Encoding UTF8
        Write-Host "Note: No local .scx base maps found; created base_maps/README.txt." -ForegroundColor Yellow
    }
    else {
        Write-Host "Copied $copiedMaps base map(s) into base_maps/." -ForegroundColor Green
    }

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
