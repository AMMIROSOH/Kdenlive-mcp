[CmdletBinding()]
param(
    [switch]$Quiet
)

. (Join-Path $PSScriptRoot 'lib.ps1')

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$stateDir = Join-Path $repoRoot '.kdenlive-mcp\toolchain'
if (-not (Test-Path $stateDir)) { New-Item -ItemType Directory -Path $stateDir -Force | Out-Null }

$checks = New-Object System.Collections.Generic.List[object]

function Add-Check {
    param([string]$Component, [string]$Status, [string]$Detail)
    $checks.Add([pscustomobject]@{ component = $Component; status = $Status; detail = $Detail })
    if ($Quiet) { return }
    switch ($Status) {
        'ok' { Write-Ok ("{0}: {1}" -f $Component, $Detail) }
        'warn' { Write-Warn ("{0}: {1}" -f $Component, $Detail) }
        'fail' { Write-Fail ("{0}: {1}" -f $Component, $Detail) }
        default { Write-Note ("{0}: {1}" -f $Component, $Detail) }
    }
}

if (-not $Quiet) { Write-Section 'Local editing toolchain' }

# --- commands --------------------------------------------------------------
foreach ($tool in @('node', 'pnpm', 'git')) {
    $command = Get-Command $tool -ErrorAction SilentlyContinue
    if ($command) { Add-Check $tool 'ok' 'available' }
    else { Add-Check $tool 'warn' 'not found in PATH' }
}

$root = Resolve-KdenliveRoot
if ($root) { Add-Check 'kdenlive' 'ok' $root } else { Add-Check 'kdenlive' 'fail' 'not found' }

$melt = Get-ToolPath -Name 'melt' -KdenliveRoot $root
$ffmpeg = Get-ToolPath -Name 'ffmpeg' -KdenliveRoot $root
$ffprobe = Get-ToolPath -Name 'ffprobe' -KdenliveRoot $root
foreach ($pair in @(@('melt', $melt), @('ffmpeg', $ffmpeg), @('ffprobe', $ffprobe))) {
    $name = $pair[0]
    $path = $pair[1]
    if (-not $path) {
        Add-Check $name 'fail' 'not found (check the Kdenlive install and *_PATH variables)'
        continue
    }
    $version = Invoke-Captured -FilePath $path -Arguments @('-version')
    $firstLine = ($version.StdOut -split "`r?`n" | Where-Object { $_ } | Select-Object -First 1)
    if ($version.ExitCode -eq 0 -and $firstLine) {
        Add-Check $name 'ok' ("{0} ({1})" -f $firstLine.Trim(), $path)
    }
    else {
        Add-Check $name 'warn' ("present but did not report a version: {0}" -f $path)
    }
}

# --- Frei0r ---------------------------------------------------------------
$frei0rDir = if ($root) { Join-Path $root 'lib\frei0r-1' } else { $null }
$configured = [Environment]::GetEnvironmentVariable('FREI0R_PATH', 'User')
if ($configured -and (Test-Path $configured)) {
    Add-Check 'FREI0R_PATH' 'ok' $configured
}
elseif ($frei0rDir -and (Test-Path $frei0rDir)) {
    Add-Check 'FREI0R_PATH' 'warn' ('not set for new shells; expected ' + $frei0rDir)
}
else {
    Add-Check 'FREI0R_PATH' 'fail' 'no Frei0r directory found'
}

if ($frei0rDir -and (Test-Path $frei0rDir)) { $env:FREI0R_PATH = $frei0rDir }

if ($melt) {
    $count = Get-MltFrei0rCount -Melt $melt
    if ($count -gt 0) { Add-Check 'frei0r-runtime' 'ok' "$count filters load in melt" }
    else { Add-Check 'frei0r-runtime' 'fail' 'melt loads no Frei0r filters' }

    foreach ($identifier in @('frei0r.camerashake', 'frei0r.ntsc', 'frei0r.glitch0r', 'frei0r.scanline0r')) {
        if (Test-MltFilter -Melt $melt -Identifier $identifier) {
            Add-Check $identifier 'ok' 'plugin loads'
        }
        else {
            Add-Check $identifier 'warn' 'plugin not available in this MLT build'
        }
    }
}

# --- wrappers --------------------------------------------------------------
$userEffects = Join-Path $env:APPDATA 'kdenlive\effects'
$systemEffects = if ($root) { Join-Path $root 'bin\data\kdenlive\effects' } else { $null }
$cameraShakeWrapper = @()
foreach ($dir in @($userEffects, $systemEffects)) {
    if (-not $dir) { continue }
    $candidate = Join-Path $dir 'frei0r_camerashake.xml'
    if (Test-Path $candidate) { $cameraShakeWrapper += $candidate }
}
if ($cameraShakeWrapper.Count -gt 0) {
    Add-Check 'wrapper:camerashake' 'ok' ($cameraShakeWrapper -join '; ')
}
else {
    Add-Check 'wrapper:camerashake' 'warn' 'not installed; run: node scripts/toolchain/cli.mjs install'
}

# --- python ----------------------------------------------------------------
$python = Get-Command python -ErrorAction SilentlyContinue
if (-not $python) {
    Add-Check 'python' 'warn' 'not found in PATH'
}
else {
    $scriptsDir = Get-PythonScriptsDir
    $autoEditor = if ($scriptsDir) { Join-Path $scriptsDir 'auto-editor.exe' } else { $null }
    if ($autoEditor -and (Test-Path $autoEditor)) {
        $version = Invoke-Captured -FilePath $autoEditor -Arguments @('--version')
        Add-Check 'auto-editor' 'ok' (($version.StdOut + $version.StdErr).Trim() + " ($autoEditor)")
    }
    else {
        Add-Check 'auto-editor' 'warn' 'not installed (python -m pip install --user auto-editor)'
    }
    $librosa = Invoke-Captured -FilePath $python.Source -Arguments @(
        '-c', 'import librosa, sys; sys.stdout.write(librosa.__version__)'
    )
    if ($librosa.ExitCode -eq 0) { Add-Check 'librosa' 'ok' $librosa.StdOut.Trim() }
    else { Add-Check 'librosa' 'warn' 'not installed (python -m pip install --user librosa)' }
}

# --- repository surface ----------------------------------------------------
foreach ($path in @('AGENTS.md', 'docs\local-toolchain.md', 'docs\skills\video-editing-skill.md', '.opencode\skills\kdenlive-mcp-edit\SKILL.md')) {
    $full = Join-Path $repoRoot $path
    if (Test-Path $full) { Add-Check ('file:' + $path) 'ok' 'present' }
    else { Add-Check ('file:' + $path) 'fail' 'missing' }
}

$globalSkill = Join-Path $HOME '.config\opencode\skills\kdenlive-mcp-edit\SKILL.md'
if (Test-Path $globalSkill) { Add-Check 'skill:global' 'ok' $globalSkill }
else { Add-Check 'skill:global' 'warn' 'not mirrored; run: node scripts/toolchain/cli.mjs install' }

$serverBundle = Join-Path $repoRoot 'apps\mcp-server\dist\cli.js'
if (Test-Path $serverBundle) { Add-Check 'mcp-server:build' 'ok' $serverBundle }
else { Add-Check 'mcp-server:build' 'warn' 'not built locally (pnpm build)' }

# --- report ----------------------------------------------------------------
$report = [pscustomobject]@{
    generatedAt = (Get-Date).ToUniversalTime().ToString('o')
    kdenliveRoot = $root
    frei0rFilters = if ($melt) { Get-MltFrei0rCount -Melt $melt } else { 0 }
    checks       = $checks
}
$reportPath = Join-Path $stateDir 'toolchain-report.json'
$report | ConvertTo-Json -Depth 6 | Set-Content -Path $reportPath -Encoding UTF8

$fails = @($checks | Where-Object { $_.status -eq 'fail' })
$warns = @($checks | Where-Object { $_.status -eq 'warn' })
if (-not $Quiet) {
    Write-Host ''
    Write-Host ("{0} ok, {1} warn, {2} fail" -f @($checks | Where-Object { $_.status -eq 'ok' }).Count, $warns.Count, $fails.Count)
    Write-Note "Report: $reportPath"
}
if ($fails.Count -gt 0) { exit 1 }
exit 0
