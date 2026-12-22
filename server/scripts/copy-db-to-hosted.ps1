<#
  Copies the local ERP database (Docker container "mangesh-erp-db") into a hosted Postgres such as Neon.

    powershell -ExecutionPolicy Bypass -File server\scripts\copy-db-to-hosted.ps1

  - Asks for the target connection string (not saved anywhere). Use Neon's DIRECT string (no "-pooler"),
    ending in ?sslmode=require.
  - The target database must be EMPTY (a new Neon project). Nothing local is changed.
  - Owners and grants are not copied; the server recreates the read-only reporting roles on start.
  - The dump file is written to backups\ (git-ignored) and kept as a snapshot of what was copied.
#>
param(
  [string]$Target,
  [string]$Container = 'mangesh-erp-db'
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$envFile = Join-Path $root 'server\.env'
$vars = @{}
Get-Content $envFile | Where-Object { $_ -match '^\s*([A-Z_]+)=(.*)$' } | ForEach-Object { $vars[$Matches[1]] = $Matches[2].Trim('"') }
$user = $vars['POSTGRES_USER']; $db = if ($vars['POSTGRES_DB']) { $vars['POSTGRES_DB'] } else { 'mangesh_erp' }

if (-not $Target) { $Target = Read-Host 'Paste the hosted (Neon) connection string' }
if ($Target -notmatch '^postgres(ql)?://') { throw 'That does not look like a postgres:// connection string.' }

$dir = Join-Path $root 'backups'
New-Item -ItemType Directory -Force $dir | Out-Null
$stamp = Get-Date -Format 'yyyyMMdd-HHmm'
$dump = Join-Path $dir "to-hosted-$stamp.dump"

Write-Host "1/3  Dumping local database '$db' from container $Container ..."
docker exec $Container pg_dump -U $user -d $db --format=custom --no-owner --no-acl -f /tmp/erp.dump
if ($LASTEXITCODE) { throw 'pg_dump failed' }
docker cp "${Container}:/tmp/erp.dump" $dump | Out-Null
docker exec $Container rm -f /tmp/erp.dump | Out-Null
Write-Host ("     {0:N1} MB -> {1}" -f ((Get-Item $dump).Length / 1MB), $dump)

Write-Host '2/3  Checking the target is empty ...'
# use client tools of the target's major version (Neon: 16 or 17), never older than the local server (16)
$ver = docker run --rm postgres:17-alpine psql $Target -tAc "SHOW server_version_num"
if ($LASTEXITCODE) { throw 'Cannot connect to the target database' }
$major = [Math]::Max(16, [int]([int]$ver.Trim() / 10000))
$img = "postgres:$major-alpine"
Write-Host "     target is PostgreSQL $major"
$count = docker run --rm $img psql $Target -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'"
if ([int]$count.Trim() -gt 0) { throw "The target already has $($count.Trim()) tables in 'public'. Use a new, empty database." }

Write-Host '3/3  Restoring into the hosted database (a few minutes) ...'
docker run --rm -v "${dir}:/d" $img pg_restore --no-owner --no-acl --exit-on-error -d $Target "/d/$(Split-Path -Leaf $dump)"
if ($LASTEXITCODE) { throw 'pg_restore failed - fix the error above, empty the target database and run again' }

$tables = docker run --rm $img psql $Target -tAc "SELECT (SELECT count(*) FROM users) || ' users, ' || (SELECT count(*) FROM production_entries) || ' production entries, ' || (SELECT count(*) FROM _prisma_migrations) || ' migrations'"
Write-Host "Done: $($tables.Trim())" -ForegroundColor Green
