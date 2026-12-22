<#
  Installs or updates the ERP on the VPS from this PC. You type the server password twice (upload, install);
  it is never stored. No GitHub access is needed on the server.

    First time:  powershell -ExecutionPolicy Bypass -File deploy\vps\deploy.ps1 -Server 203.0.113.10 -Domain erp.example.com -ChangePassword -CopyData
    Update:      powershell -ExecutionPolicy Bypass -File deploy\vps\deploy.ps1 -Server 203.0.113.10

  -Domain          prepares the server (firewall, updates, secrets) for this domain, then installs
  -ChangePassword  asks for a new root password on the server first
  -CopyData        also copies the local database; refused if the server already holds ERP data
  -ReplaceData     with -CopyData: load the local data although the server has data (the old database is kept)
  -AutoDeploy      turns on automatic updates: every tested push to main is installed by the server itself
  -Key             optional SSH private key file, used instead of the password
#>
param(
  [Parameter(Mandatory)][string]$Server,
  [string]$Domain,
  [switch]$ChangePassword,
  [switch]$CopyData,
  [switch]$ReplaceData,
  [switch]$AutoDeploy,
  [string]$Repository = 'Jaydeep-Nadkarni/ERP-System',
  [string]$User = 'root',
  [string]$Key,
  [string]$Container = 'mangesh-erp-db'
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$app = '/opt/mangesh-erp'
if ($Domain -and $Domain -notmatch '^[A-Za-z0-9.-]+\.[A-Za-z]{2,}$') { throw "Not a domain name: $Domain" }
$sshArgs = @('-o', 'StrictHostKeyChecking=accept-new', '-o', 'ServerAliveInterval=30')
if ($Key) { $sshArgs += @('-i', $Key) }

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$backups = Join-Path $root 'backups'   # git-ignored
New-Item -ItemType Directory -Force $backups | Out-Null
$options = ''
if ($ChangePassword) { $options += ' --passwd' }
if ($Domain) { $options += " --domain $Domain" }
if ($AutoDeploy) {
  if ($Repository -notmatch '^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$') { throw "Not a repository: $Repository" }
  $options += " --auto-deploy $Repository"
}

Write-Host '1/3  Packing the application'
$list = Join-Path $backups "vps-$stamp.files.txt"
$tar = Join-Path $backups "vps-$stamp.tar"
$files = git -C $root ls-files -co --exclude-standard -- client server deploy
if ($LASTEXITCODE -or -not $files) { throw 'git ls-files failed' }
$files | Where-Object { Test-Path -LiteralPath (Join-Path $root $_) } | Set-Content -Encoding ascii $list
$tarExe = Join-Path $env:SystemRoot 'System32\tar.exe'

if ($CopyData) {
  Write-Host '     and the local database'
  $vars = @{}
  Get-Content (Join-Path $root 'server\.env') | Where-Object { $_ -match '^\s*([A-Z_]+)=(.*)$' } | ForEach-Object { $vars[$Matches[1]] = $Matches[2].Trim('"') }
  $dump = "to-vps-$stamp.dump"
  docker exec $Container pg_dump -U $vars['POSTGRES_USER'] -d $vars['POSTGRES_DB'] --format=custom --no-owner --no-acl -f "/tmp/$dump"
  if ($LASTEXITCODE) { throw 'pg_dump failed. Is the local database running? (start.bat)' }
  docker cp "${Container}:/tmp/$dump" (Join-Path $backups $dump)
  if ($LASTEXITCODE) { throw 'Could not read the dump from the container' }
  Add-Content -Encoding ascii $list "backups/$dump"
  $options += " --data $app/backups/$dump"
  if ($ReplaceData) { $options += ' --replace' }
}
& $tarExe -cf $tar -C $root -T $list
if ($LASTEXITCODE) { throw 'Packing failed' }
Write-Host ("     {0:N1} MB" -f ((Get-Item $tar).Length / 1MB))

# Exit code 255 (and any scp failure) means the login or connection failed: offer another try.
# The server closes an unanswered password prompt after about 2 minutes, so wait for the user first.
function Connect-WithRetry([string]$Title, [scriptblock]$Action, [scriptblock]$IsLoginFailure) {
  for ($try = 1; $try -le 5; $try++) {
    Write-Host ''
    Write-Host $Title -ForegroundColor Cyan
    if (-not $Key) {
      Write-Host "     Next you type the root password of $Server. Nothing shows while you type. You have 2 minutes."
      Read-Host '     Press Enter when you are ready' | Out-Null
    }
    & $Action
    if (-not $LASTEXITCODE) { return }
    if (-not (& $IsLoginFailure $LASTEXITCODE)) { throw 'Installation did not finish. It is safe to run this command again.' }
    Write-Host '     Could not log in. "Permission denied" = wrong password; "Connection closed" = waited too long.' -ForegroundColor Yellow
  }
  throw 'Could not log in to the server. Nothing more was done.'
}

Connect-WithRetry "2/3  Uploading to $Server" {
  scp @sshArgs $tar "${User}@${Server}:/root/mangesh-erp.tar"
} { $true }

Connect-WithRetry '3/3  Installing on the server (same password again)' {
  ssh -t @sshArgs "$User@$Server" "chmod 600 /root/mangesh-erp.tar && mkdir -p -m 700 $app && tar -xf /root/mangesh-erp.tar -C $app --no-same-owner && bash $app/deploy/vps/install.sh$options"
} { param($code) $code -eq 255 }
Write-Host 'Done.' -ForegroundColor Green
