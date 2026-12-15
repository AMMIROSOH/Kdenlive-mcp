[CmdletBinding()]
param(
    [ValidateSet('User', 'System')][string]$EffectsScope = 'User',
    [switch]$SkipPython,
    [switch]$SkipSkills,
    [switch]$SkipEnv,
    [switch]$DryRun,
    [string]$KdenliveRoot = ''
)

. (Join-Path $PSScriptRoot 'lib.ps1')

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$stateDir = Join-Path $repoRoot '.kdenlive-mcp\toolchain'
if (-not (Test-Path $stateDir)) { New-Item -ItemType Directory -Path $stateDir -Force | Out-Null }

$results = New-Object System.Collections.Generic.List[object]

function Add-Result {
    param([string]$Component, [string]$Status, [string]$Detail)
    $results.Add([pscustomobject]@{ component = $Component; status = $Status; detail = $Detail })
    switch ($Status) {
        'ok' { Write-Ok $Detail }
        'warn' { Write-Warn $Detail }
        'fail' { Write-Fail $Detail }
        default { Write-Note $Detail }
    }
}

Write-Section 'Local editing toolchain install'
if ($DryRun) { Write-Note 'Dry run: no change will be written.' }

# --- 1. Kdenlive runtime ---------------------------------------------------
Write-Section 'Kdenlive runtime'
$root = Resolve-KdenliveRoot -Explicit $KdenliveRoot
if (-not $root) {
    Add-Result 'kdenlive' 'fail' 'Kdenlive not found. Pass -KdenliveRoot or set KDENLIVE_ROOT.'
    exit 1
}
Add-Result 'kdenlive' 'ok' "Kdenlive root: $root"

$melt = Get-ToolPath -Name 'melt' -KdenliveRoot $root
if (-not $melt) {
    Add-Result 'melt' 'fail' 'melt.exe not found; rendering and plugin checks will not work.'
}
else {
    Add-Result 'melt' 'ok' "melt: $melt"
}

# --- 2. Environment variables ---------------------------------------------
Write-Section 'Environment variables'
$frei0rDir = Join-Path $root 'lib\frei0r-1'
if (-not (Test-Path $frei0rDir)) {
    Add-Result 'FREI0R_PATH' 'warn' "Frei0r directory missing: $frei0rDir"
}
elseif ($SkipEnv) {
    Add-Result 'FREI0R_PATH' 'skip' 'Skipped (-SkipEnv).'
}
else {
    $current = [Environment]::GetEnvironmentVariable('FREI0R_PATH', 'User')
    if ($current -eq $frei0rDir) {
        Add-Result 'FREI0R_PATH' 'ok' "Already set to $frei0rDir"
    }
    else {
        if ($current) { Write-Note "Previous value: $current" }
        if (-not $DryRun) {
            [Environment]::SetEnvironmentVariable('FREI0R_PATH', $frei0rDir, 'User')
        }
        Add-Result 'FREI0R_PATH' 'ok' "Set (user scope) to $frei0rDir"
    }
    $env:FREI0R_PATH = $frei0rDir
}

if ($SkipEnv -and (Test-Path $frei0rDir)) {
    $env:FREI0R_PATH = $frei0rDir
    Write-Note 'Using the Frei0r directory for this run only.'
}

if ($melt) {
    $count = Get-MltFrei0rCount -Melt $melt
    if ($count -gt 0) {
        Add-Result 'frei0r-runtime' 'ok' "$count Frei0r filters available to melt"
    }
    else {
        Add-Result 'frei0r-runtime' 'fail' 'melt loads no Frei0r filters; check FREI0R_PATH and the Kdenlive install.'
    }
}

# --- 3. Effect wrappers ----------------------------------------------------
Write-Section 'Kdenlive effect wrappers'
$sourceDir = Join-Path $repoRoot 'tools\frei0r\xml'
$targetDir = Join-Path $env:APPDATA 'kdenlive\effects'
if ($EffectsScope -eq 'System') {
    if (Test-IsAdmin) {
        $targetDir = Join-Path $root 'bin\data\kdenlive\effects'
    }
    else {
        Add-Result 'effects-scope' 'warn' 'System scope needs an elevated shell; falling back to the user effects folder.'
    }
}

if (-not (Test-Path $sourceDir)) {
    Add-Result 'effects' 'warn' "No wrappers to install in $sourceDir"
}
elseif (-not (Test-Path $targetDir) -and -not $DryRun) {
    New-Item -ItemType Directory -Path $targetDir -Force | Out-Null
}

$wrappers = Get-ChildItem -Path $sourceDir -Filter '*.xml' -File -ErrorAction SilentlyContinue
foreach ($wrapper in $wrappers) {
    $content = Get-Content -Path $wrapper.FullName -Raw
    $match = [regex]::Match($content, 'tag="([^"]+)"')
    $identifier = if ($match.Success) { $match.Groups[1].Value } else { $null }
    if (-not $identifier) {
        Add-Result ('effect:' + $wrapper.Name) 'warn' 'No tag attribute found; skipped.'
        continue
    }
    if ($melt -and -not (Test-MltFilter -Melt $melt -Identifier $identifier)) {
        Add-Result ('effect:' + $identifier) 'warn' 'Plugin does not load in this MLT build; wrapper skipped.'
        continue
    }
    $destination = Join-Path $targetDir $wrapper.Name
    if ((Test-Path $destination) -and ((Get-FileHash $destination).Hash -eq (Get-FileHash $wrapper.FullName).Hash)) {
        Add-Result ('effect:' + $identifier) 'ok' "Already installed: $destination"
        continue
    }
    if (-not $DryRun) {
        $backup = New-FileBackup -Path $destination
        if ($backup) { Write-Note "Backup: $backup" }
        Copy-Item -Path $wrapper.FullName -Destination $destination -Force
    }
    Add-Result ('effect:' + $identifier) 'ok' "Installed: $destination"
}
Write-Note 'Restart Kdenlive to pick up new effect definitions.'

# --- 4. Python tools -------------------------------------------------------
Write-Section 'Python tools'
if ($SkipPython) {
    Add-Result 'python' 'skip' 'Skipped (-SkipPython).'
}
else {
    $python = Get-Command python -ErrorAction SilentlyContinue
    if (-not $python) {
        Add-Result 'python' 'fail' 'python not found in PATH.'
    }
    else {
        $scriptsDir = Get-PythonScriptsDir
        $autoEditor = if ($scriptsDir) { Join-Path $scriptsDir 'auto-editor.exe' } else { $null }
        if ($autoEditor -and (Test-Path $autoEditor)) {
            Add-Result 'auto-editor' 'ok' "Found: $autoEditor"
            $userPath = [Environment]::GetEnvironmentVariable('PATH', 'User')
            if (-not $userPath) { $userPath = '' }
            if ($userPath -notlike ('*' + $scriptsDir + '*')) {
                if (-not $DryRun) {
                    $backupFile = Join-Path $stateDir 'path-backup.txt'
                    if (-not (Test-Path $backupFile)) {
                        Set-Content -Path $backupFile -Value $userPath -Encoding UTF8
                        Write-Note "PATH backup: $backupFile"
                    }
                    [Environment]::SetEnvironmentVariable('PATH', ($userPath.TrimEnd(';') + ';' + $scriptsDir), 'User')
                }
                Add-Result 'python-path' 'ok' "Added $scriptsDir to the user PATH (new shells only)."
            }
            else {
                Add-Result 'python-path' 'ok' 'Python Scripts directory already on the user PATH.'
            }
            $env:PATH = $scriptsDir + ';' + $env:PATH
        }
        else {
            Add-Result 'auto-editor' 'warn' 'Not installed. Run: python -m pip install --user auto-editor'
        }

        $librosa = Invoke-Captured -FilePath $python.Source -Arguments @(
            '-c', 'import librosa, sys; sys.stdout.write(librosa.__version__)'
        )
        if ($librosa.ExitCode -eq 0) {
            Add-Result 'librosa' 'ok' ('librosa ' + $librosa.StdOut.Trim() + ' (beat guides)')
        }
        else {
            Add-Result 'librosa' 'warn' 'Not installed. Run: python -m pip install --user librosa'
        }
    }
}

# --- 5. Skills -------------------------------------------------------------
Write-Section 'Agent skills'
if ($SkipSkills) {
    Add-Result 'skills' 'skip' 'Skipped (-SkipSkills).'
}
else {
    $skillSource = Join-Path $repoRoot '.opencode\skills'
    $skillTarget = Join-Path $HOME '.config\opencode\skills'
    if (-not (Test-Path $skillSource)) {
        Add-Result 'skills' 'warn' "No repository skills in $skillSource"
    }
    else {
        if (-not (Test-Path $skillTarget) -and -not $DryRun) {
            New-Item -ItemType Directory -Path $skillTarget -Force | Out-Null
        }
        foreach ($skill in Get-ChildItem -Path $skillSource -Directory) {
            $destination = Join-Path $skillTarget $skill.Name
            if ((Test-Path $destination) -and -not $DryRun) {
                $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
                Move-Item -Path $destination -Destination ($destination + '.bak-' + $stamp) -Force
                Write-Note "Backup: $destination.bak-$stamp"
            }
            if (-not $DryRun) {
                Copy-Item -Path $skill.FullName -Destination $destination -Recurse -Force
            }
            Add-Result ('skill:' + $skill.Name) 'ok' "Mirrored to $destination"
        }
    }
}

# --- 6. Summary ------------------------------------------------------------
Write-Section 'Summary'
$report = [pscustomobject]@{
    generatedAt = (Get-Date).ToUniversalTime().ToString('o')
    kdenliveRoot = $root
    effectsScope = $EffectsScope
    effectsDir   = $targetDir
    dryRun       = [bool]$DryRun
    results      = $results
}
$reportPath = Join-Path $stateDir 'install-report.json'
if (-not $DryRun) {
    $report | ConvertTo-Json -Depth 6 | Set-Content -Path $reportPath -Encoding UTF8
    Write-Note "Report: $reportPath"
}

$failures = @($results | Where-Object { $_.status -eq 'fail' }).Count
Write-Host ''
Write-Host ("{0} ok, {1} warn, {2} fail" -f @($results | Where-Object { $_.status -eq 'ok' }).Count, @($results | Where-Object { $_.status -eq 'warn' }).Count, $failures)
if ($failures -gt 0) { exit 1 }
exit 0
