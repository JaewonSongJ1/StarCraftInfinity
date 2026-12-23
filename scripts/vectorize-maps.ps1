param(
    [switch]$SavePreviews
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Push-Location $Root

try {
    $vecCs = Join-Path $Root "tools\map_vectorizer\MapVectorizer.cs"
    Add-Type -Path $vecCs -ReferencedAssemblies PresentationCore, WindowsBase, System.Xaml, System.Drawing

    # Extract existing taros GeoJSON so we keep Taros-IV intact
    $tarosJson = node -e "const fs=require('fs'); const vm=require('vm'); const ctx={window:{}}; vm.runInNewContext(fs.readFileSync('client/data/maps.js','utf8'), ctx); process.stdout.write(JSON.stringify(ctx.window.MAP_GEOJSON.taros));"
    if ($LASTEXITCODE -ne 0 -or -not $tarosJson) {
        throw "Failed to extract existing taros GeoJSON from client/data/maps.js"
    }

    # Keep the hand-written lines after the bundle (e.g. Valkarion region names on the Taros-IV shapes, T044)
    $mapsPath = Join-Path $Root "client\data\maps.js"
    $extraLines = @([System.IO.File]::ReadAllLines($mapsPath) | Where-Object { $_ -match '^// Valkarion' -or $_ -match '^window\.MAP_GEOJSON\.valkarion' })

    # --- 1. Vectorize Later Han 13-Province & Commandery Map ---
    $hanImg = Join-Path $Root "scenarios\three_kingdoms\reference\han_china_map.webp"
    if (-not (Test-Path $hanImg)) { throw "Missing reference image: $hanImg" }

    $cw = 0; $ch = 0
    $cGray = [MapVectorizer]::LoadGray($hanImg, [ref]$cw, [ref]$ch, $false)
    $cBorderAll = [MapVectorizer]::ThresholdAndFilterBorders($cGray, $cw, $ch, 226, 800, 595, 815, 999, 999, $false)
    $cLabelsAll = $null
    $cCmd = [MapVectorizer]::ExtractRegions($cBorderAll, $cw, $ch, 45, 10, 1.0, "han", "internal", $null, [ref]$cLabelsAll)

    $cBorderMaj = [MapVectorizer]::ThresholdAndFilterBorders($cGray, $cw, $ch, 155, 500, 595, 815, 999, 999, $true)
    $cLabelsMaj = $null
    $cProv = [MapVectorizer]::ExtractRegions($cBorderMaj, $cw, $ch, 900, 6, 1.1, "han_prov", "major", $null, [ref]$cLabelsMaj)

    $hanCmdNames = @{
        "han_001" = "현도"; "han_002" = "거연속국"; "han_003" = "요동"; "han_004" = "요서"; "han_005" = "요동속국";
        "han_007" = "돈황"; "han_008" = "삭방"; "han_009" = "주천"; "han_010" = "상곡"; "han_011" = "어양";
        "han_012" = "오원"; "han_013" = "장액"; "han_014" = "운중"; "han_015" = "대"; "han_016" = "안문";
        "han_017" = "우북평"; "han_018" = "광양"; "han_019" = "서하"; "han_020" = "낙랑"; "han_021" = "정양";
        "han_022" = "탁"; "han_023" = "중산"; "han_024" = "무위"; "han_025" = "상"; "han_026" = "북지";
        "han_028" = "상산"; "han_029" = "발해"; "han_030" = "하간"; "han_031" = "태원"; "han_032" = "안평";
        "han_033" = "상당"; "han_034" = "거록"; "han_035" = "동래"; "han_036" = "안정"; "han_037" = "조";
        "han_038" = "평원"; "han_039" = "금성"; "han_040" = "낙안"; "han_041" = "청하"; "han_042" = "북해";
        "han_043" = "제남"; "han_044" = "제"; "han_045" = "위"; "han_046" = "하동"; "han_047" = "동";
        "han_048" = "한양"; "han_050" = "태산"; "han_051" = "낭야"; "han_052" = "농서"; "han_053" = "하내";
        "han_054" = "동평"; "han_055" = "좌풍익"; "han_056" = "노"; "han_058" = "진류"; "han_060" = "산양";
        "han_061" = "우부풍"; "han_062" = "제음"; "han_064" = "동해"; "han_065" = "하남윤"; "han_066" = "홍농";
        "han_067" = "패"; "han_068" = "팽성"; "han_069" = "양"; "han_070" = "경조윤"; "han_071" = "무도";
        "han_072" = "광릉"; "han_073" = "하비"; "han_074" = "영천"; "han_076" = "진"; "han_078" = "한중";
        "han_079" = "남양"; "han_080" = "여남"; "han_081" = "광한속국"; "han_082" = "촉"; "han_083" = "광한";
        "han_084" = "구강"; "han_085" = "파"; "han_087" = "여강"; "han_088" = "강하"; "han_089" = "오";
        "han_090" = "단양"; "han_091" = "남군"; "han_092" = "촉군속국"; "han_093" = "건위"; "han_094" = "회계";
        "han_095" = "무릉"; "han_096" = "예장"; "han_097" = "장사"; "han_098" = "월수"; "han_099" = "건위속국";
        "han_100" = "영창"; "han_101" = "장가"; "han_102" = "영릉"; "han_103" = "계양"; "han_104" = "익주군";
        "han_105" = "울림"; "han_106" = "창오"; "han_107" = "남해"; "han_108" = "교지"; "han_109" = "합포";
        "han_110" = "구진"; "han_111" = "일남"
    }
    foreach ($r in $cCmd) {
        if ($hanCmdNames.ContainsKey($r.Id)) { $r.Name = $hanCmdNames[$r.Id] }
        else { $r.Name = "중원 구역" }
    }

    $hanProvNames = @{
        "han_prov_001" = "유주"; "han_prov_002" = "량주"; "han_prov_003" = "병주";
        "han_prov_004" = "기주"; "han_prov_005" = "청주"; "han_prov_006" = "사례";
        "han_prov_007" = "연주"; "han_prov_008" = "서주"; "han_prov_009" = "예주";
        "han_prov_010" = "익주"; "han_prov_011" = "형주"; "han_prov_012" = "양주";
        "han_prov_013" = "교주"
    }
    foreach ($p in $cProv) {
        if ($hanProvNames.ContainsKey($p.Id)) { $p.Name = $hanProvNames[$p.Id] }
    }

    # --- 2. Vectorize World Reference Map ---
    $worldImg = Join-Path $Root "scenarios\earth_invasion\reference\world_map.jpg"
    if (-not (Test-Path $worldImg)) { throw "Missing reference image: $worldImg" }

    $ww = 0; $wh = 0
    $wGray = [MapVectorizer]::LoadGray($worldImg, [ref]$ww, [ref]$wh, $true)
    $wBorder = [MapVectorizer]::ThresholdAndFilterBorders($wGray, $ww, $wh, 232, 15, -1, -1, -1, -1, $true)
    # Seed Mediterranean, Red Sea, Black Sea, Caspian Sea as open ocean
    $seaSeeds = [int[][]]@([int[]]@(751,173), [int[]]@(686,165), [int[]]@(622,194), [int[]]@(713,275))
    $wLabels = $null
    $wReg = [MapVectorizer]::ExtractRegions($wBorder, $ww, $wh, 35, 3, 0.9, "wld", "major", $seaSeeds, [ref]$wLabels)

    $worldNames = @{
        "wld_001" = "그린란드"; "wld_004" = "러시아"; "wld_010" = "캐나다"; "wld_011" = "알래스카";
        "wld_013" = "핀란드"; "wld_014" = "노르웨이"; "wld_018" = "스웨덴"; "wld_023" = "영국";
        "wld_026" = "카자흐스탄"; "wld_027" = "독일"; "wld_029" = "폴란드"; "wld_030" = "중국";
        "wld_031" = "우크라이나"; "wld_032" = "몽골"; "wld_033" = "프랑스"; "wld_037" = "미국";
        "wld_043" = "이탈리아"; "wld_051" = "스페인"; "wld_054" = "북한"; "wld_056" = "튀르키예";
        "wld_060" = "일본"; "wld_062" = "이란"; "wld_063" = "대한민국"; "wld_064" = "아프가니스탄";
        "wld_066" = "이라크"; "wld_067" = "알제리"; "wld_069" = "파키스탄"; "wld_071" = "모로코";
        "wld_072" = "인도"; "wld_074" = "리비아"; "wld_076" = "멕시코"; "wld_077" = "사우디아라비아";
        "wld_078" = "이집트"; "wld_084" = "미얀마"; "wld_094" = "수단"; "wld_097" = "태국";
        "wld_108" = "에티오피아"; "wld_110" = "나이지리아"; "wld_114" = "콜롬비아"; "wld_115" = "베네수엘라";
        "wld_126" = "말레이시아·싱가포르"; "wld_128" = "수마트라"; "wld_130" = "콩고"; "wld_131" = "브라질";
        "wld_132" = "케냐"; "wld_134" = "보르네오"; "wld_139" = "페루"; "wld_141" = "탄자니아";
        "wld_143" = "파푸아뉴기니"; "wld_144" = "앙골라"; "wld_147" = "볼리비아"; "wld_149" = "호주";
        "wld_151" = "마다가스카르"; "wld_157" = "아르헨티나"; "wld_158" = "남아프리카공화국"; "wld_161" = "뉴질랜드"
    }
    foreach ($r in $wReg) {
        if ($worldNames.ContainsKey($r.Id)) { $r.Name = $worldNames[$r.Id] }
        else { $r.Name = "지구 구역" }
    }

    # --- 3. Write client/data/maps.js ---
    $chinaJson = [MapVectorizer]::ToGeoJsonArray($cCmd)
    $worldJson = [MapVectorizer]::ToGeoJsonArray($wReg)
    $mapsJs = "// Auto-generated offline GeoJSON bundle vectorized from scenario reference maps (Later Han 13 Provinces/Commanderies + Reference World Map + Taros-IV)`n" +
              "window.MAP_GEOJSON = {`"china`":$chinaJson,`"world`":$worldJson,`"taros`":$tarosJson};`n"
    foreach ($line in $extraLines) { $mapsJs += "$line`n" }
    [System.IO.File]::WriteAllText((Join-Path $Root "client\data\maps.js"), $mapsJs, (New-Object System.Text.UTF8Encoding($false)))

    # --- 4. Write client/data/han_china_map.js (13 Bold Later Han Province Borders & Labels) ---
    $inv = [System.Globalization.CultureInfo]::InvariantCulture
    $provEntries = New-Object System.Collections.Generic.List[string]
    foreach ($p in $cProv) {
        # Use largest ring for province border overlay
        $ring = $p.Rings[0]
        $pts = ($ring | ForEach-Object { "[" + $_[0].ToString($inv) + "," + $_[1].ToString($inv) + "]" }) -join ","
        $provEntries.Add("{`"id`":`"$($p.Id)`",`"name`":`"$($p.Name)`",`"cx`":$($p.CxCoord.ToString($inv)),`"cy`":$($p.CyCoord.ToString($inv)),`"ring`":[$pts]}")
    }
    $hanMetaJs = @"
// Later Han 13-Province Major Borders & Labels vectorized directly from scenarios/three_kingdoms/reference/han_china_map.webp
window.MAP_PROVINCE_BORDERS = window.MAP_PROVINCE_BORDERS || {};
window.MAP_PROVINCE_LABELS = window.MAP_PROVINCE_LABELS || {};
window.MAP_RIVERS = window.MAP_RIVERS || {};

window.MAP_PROVINCE_BORDERS.china = [
$($provEntries -join ",`n")
];

// Province labels are rendered directly via MAP_PROVINCE_BORDERS above
window.MAP_PROVINCE_LABELS.china = [];
window.MAP_RIVERS.china = [];
"@
    [System.IO.File]::WriteAllText((Join-Path $Root "client\data\han_china_map.js"), $hanMetaJs, (New-Object System.Text.UTF8Encoding($false)))

    Write-Host "Updated client/data/maps.js ($([math]::Round((Get-Item 'client\data\maps.js').Length / 1KB, 1)) KB)" -ForegroundColor Green
    Write-Host "  china: $($cCmd.Count) Later Han commanderies + $($cProv.Count) province borders"
    Write-Host "  world: $($wReg.Count) countries/regions (aspect 100 x $([math]::Round($wh * 100.0 / $ww, 2)))"

    if ($SavePreviews) {
        $outDir = Join-Path $Root "work\map_previews"
        New-Item -ItemType Directory -Force -Path $outDir | Out-Null
        [MapVectorizer]::RenderPreview($cCmd, $cProv, $cw, $ch, (Join-Path $outDir "preview_china.png"))
        [MapVectorizer]::RenderPreview($wReg, $null, $ww, $wh, (Join-Path $outDir "preview_world.png"))
        Write-Host "Saved previews to $outDir" -ForegroundColor Cyan
    }
}
finally {
    Pop-Location
}
