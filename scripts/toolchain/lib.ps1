# Shared helpers for the local toolchain scripts. Windows PowerShell 5.1+ compatible.
$ErrorActionPreference = 'Stop'

function Write-Section {
    param([string]$Message)
    Write-Host ''
    Write-Host "==> $Message" -ForegroundColor Cyan
}

function Write-Ok {
    param([string]$Message)
    Write-Host "  [ok]   $Message" -ForegroundColor Green
}

function Write-Warn {
    param([string]$Message)
    Write-Host "  [warn] $Message" -ForegroundColor Yellow
}

function Write-Fail {
    param([string]$Message)
    Write-Host "  [fail] $Message" -ForegroundColor Red
}

function Write-Note {
    param([string]$Message)
    Write-Host "         $Message" -ForegroundColor DarkGray
}

function Test-IsAdmin {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($identity)
    return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function ConvertTo-ArgumentLine {
    param([string[]]$Arguments)
    $parts = @()
    foreach ($argument in $Arguments) {
        if ($null -eq $argument) { continue }
        if ($argument -match '[\s"]') {
            $escaped = $argument -replace '\\', '\\' -replace '"', '\"'
            $parts += '"' + $escaped + '"'
        }
        else {
            $parts += $argument
        }
    }
    return ($parts -join ' ')
}

function Invoke-Captured {
    param(
        [Parameter(Mandatory = $true)][string]$FilePath,
        [string[]]$Arguments = @()
    )
    $start = New-Object System.Diagnostics.ProcessStartInfo
    $start.FileName = $FilePath
    $start.Arguments = ConvertTo-ArgumentLine -Arguments $Arguments
    $start.RedirectStandardOutput = $true
    $start.RedirectStandardError = $true
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $process = [System.Diagnostics.Process]::Start($start)
    $stdout = $process.StandardOutput.ReadToEnd()
    $stderr = $process.StandardError.ReadToEnd()
    $process.WaitForExit()
    return [pscustomobject]@{
        ExitCode = $process.ExitCode
        StdOut   = $stdout
        StdErr   = $stderr
    }
}

function Resolve-KdenliveRoot {
    param([string]$Explicit)
    $candidates = New-Object System.Collections.Generic.List[string]
    if ($Explicit) { $candidates.Add($Explicit) }
    if ($env:KDENLIVE_ROOT) { $candidates.Add($env:KDENLIVE_ROOT) }
    if ($env:ProgramFiles) { $candidates.Add((Join-Path $env:ProgramFiles 'Kdenlive')) }
    if (${env:ProgramFiles(x86)}) { $candidates.Add((Join-Path ${env:ProgramFiles(x86)} 'Kdenlive')) }
    $command = Get-Command kdenlive.exe -ErrorAction SilentlyContinue
    if ($command) { $candidates.Add((Split-Path (Split-Path $command.Source -Parent) -Parent)) }
    foreach ($candidate in $candidates) {
        if (-not $candidate) { continue }
        if (Test-Path (Join-Path $candidate 'bin\melt.exe')) {
            return (Resolve-Path $candidate).Path
        }
    }
    return $null
}

function Get-ToolPath {
    param(
        [Parameter(Mandatory = $true)][string]$Name,
        [string]$KdenliveRoot
    )
    $override = [Environment]::GetEnvironmentVariable(($Name.ToUpper() + '_PATH'))
    if ($override -and (Test-Path $override)) { return $override }
    if ($KdenliveRoot) {
        $candidate = Join-Path $KdenliveRoot ('bin\' + $Name + '.exe')
        if (Test-Path $candidate) { return $candidate }
    }
    $command = Get-Command $Name -ErrorAction SilentlyContinue
    if ($command) { return $command.Source }
    return $null
}

function Get-PythonScriptsDir {
    $python = Get-Command python -ErrorAction SilentlyContinue
    if (-not $python) { return $null }
    $result = Invoke-Captured -FilePath $python.Source -Arguments @(
        '-c', "import sysconfig; print(sysconfig.get_path('scripts', 'nt_user'))"
    )
    if ($result.ExitCode -ne 0) { return $null }
    $path = $result.StdOut.Trim()
    if (-not $path) { return $null }
    return $path
}

function Test-MltFilter {
    param(
        [Parameter(Mandatory = $true)][string]$Melt,
        [Parameter(Mandatory = $true)][string]$Identifier
    )
    $result = Invoke-Captured -FilePath $Melt -Arguments @('-query', ('filter=' + $Identifier))
    if ($result.ExitCode -ne 0) { return $false }
    return ($result.StdOut -match ('identifier:\s*' + [regex]::Escape($Identifier)))
}

function Get-MltFrei0rCount {
    param([Parameter(Mandatory = $true)][string]$Melt)
    $result = Invoke-Captured -FilePath $Melt -Arguments @('-query', 'filters')
    if ($result.ExitCode -ne 0) { return 0 }
    $matches = [regex]::Matches($result.StdOut, '(?m)^\s*-\s*frei0r\.')
    return $matches.Count
}

function New-FileBackup {
    param([Parameter(Mandatory = $true)][string]$Path)
    if (-not (Test-Path $Path)) { return $null }
    $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
    $backup = "$Path.bak-$stamp"
    Copy-Item -Path $Path -Destination $backup -Force
    return $backup
}
