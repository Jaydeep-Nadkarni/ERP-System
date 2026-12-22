<#
  Installs or updates the ERP on the VPS from this PC (committed code only; no GitHub access needed on the server).

    First time:  powershell -ExecutionPolicy Bypass -File deploy\vps\deploy.ps1 -Server 203.0.113.10 -Domain erp.example.com -CopyData
    Update:      powershell -ExecutionPolicy Bypass -File deploy\vps\deploy.ps1 -Server 203.0.113.10

  -Domain        prepares the server (firewall, updates, secrets) for this domain, then deploys
  -CopyData      also copies the local database; refused if the server already holds ERP data
  -ReplaceData   with -CopyData: load the local data although the server has data (the old database is kept)
#>
param(
  [Parameter(Mandatory)][string]$Server,
  [string]$Domain,
  [switch]$CopyData,
  [switch]$ReplaceData,
  [string]$User = 'root',
  [string]$Key = "$env:USERPROFILE\.ssh\mangesh_vps",
  [string]$Container = 'mangesh-erp-db'
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$app = '/opt/mangesh-erp'
if (-not (Test-Path $Key)) { throw "SSH key not found: $Key" }
if ($Domain -and $Domain -notmatch '^[A-Za-z0-9.-]+\.[A-Za-z]{2,}$') { throw "Not a domain name: $Domain" }

function Invoke-Remote([string]$Command) {
  ssh -i $Key "$User@$Server" $Command
  if ($LASTEXITCODE) { throw "Failed on the server: $Command" }
}
function Send-File([string]$From, [string]$To) {
  scp -i $Key $From "${User}@${Server}:$To"
  if ($LASTEXITCODE) { throw "Could not copy $From to the server" }
}

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
Write-Host '== Sending the committed code'
$tar = Join-Path $env:TEMP "mangesh-erp-$stamp.tar"
git -C $root archive --format=tar -o $tar HEAD client server deploy
if ($LASTEXITCODE) { throw 'git archive failed' }
Invoke-Remote "mkdir -p $app"
Send-File $tar "$app/code.tar"
Invoke-Remote "tar -xf $app/code.tar -C $app"

if ($Domain) {
  Write-Host '== Preparing the server'
  Invoke-Remote "bash $app/deploy/vps/setup-server.sh $Domain"
}

Write-Host '== Building and starting (several minutes the first time)'
Invoke-Remote "cd $app/deploy/vps && docker compose up -d --build --wait"

if ($CopyData) {
  Write-Host '== Copying the local database'
  $vars = @{}
  Get-Content (Join-Path $root 'server\.env') | Where-Object { $_ -match '^\s*([A-Z_]+)=(.*)$' } | ForEach-Object { $vars[$Matches[1]] = $Matches[2].Trim('"') }
  $name = "to-vps-$stamp.dump"
  $dump = Join-Path $root "backups\$name"
  docker exec $Container pg_dump -U $vars['POSTGRES_USER'] -d $vars['POSTGRES_DB'] --format=custom --no-owner --no-acl -f "/tmp/$name"
  if ($LASTEXITCODE) { throw "pg_dump failed. Is the local database running? (start.bat)" }
  docker cp "${Container}:/tmp/$name" $dump
  if ($LASTEXITCODE) { throw 'Could not read the dump from the container' }
  Invoke-Remote "mkdir -p -m 700 $app/incoming"
  Send-File $dump "$app/incoming/$name"
  $flag = if ($ReplaceData) { ' --replace' } else { '' }
  Invoke-Remote "bash $app/deploy/vps/restore-data.sh $app/incoming/$name$flag"
}
Invoke-Remote "cd $app/deploy/vps && docker compose ps"
Write-Host 'Done.' -ForegroundColor Green
