# Creates the merge gate's read-only database role and stores its connection URL
# as the GitHub secret PRODUCTION_MIGRATIONS_RO_URL. Run by a person, once.
# The admin URL is typed hidden and the new password is never printed.
# Keep this file ASCII: Windows PowerShell reads .ps1 as ANSI.
param(
    [string]$Repo = 'ripper7375/trading-alerts-saas-public',
    [string]$AdminUrl,
    [switch]$SkipSecret
)
$ErrorActionPreference = 'Stop'

foreach ($tool in 'psql', 'gh') {
    if ($tool -eq 'gh' -and $SkipSecret) { continue }
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
        throw "$tool was not found on PATH."
    }
}

if (-not $AdminUrl) {
    $typed = Read-Host 'Paste DATABASE_PUBLIC_URL of the PRODUCTION Postgres (hidden)' -AsSecureString
    $AdminUrl = (New-Object System.Net.NetworkCredential('', $typed)).Password.Trim()
}
$parsed = $null
if (-not [Uri]::TryCreate($AdminUrl, [UriKind]::Absolute, [ref]$parsed) -or
    $parsed.Scheme -notmatch '^postgres(ql)?$') {
    throw 'That is not a postgresql:// URL.'
}

$bytes = New-Object byte[] 24
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
$rng.GetBytes($bytes)
$password = -join ($bytes | ForEach-Object { $_.ToString('x2') })

$sqlFile = Join-Path $PSScriptRoot '..\..\prisma\roles\merge-gate-role.sql'
$sql = "\set role_password '$password'`n" + (Get-Content -Raw -Encoding UTF8 $sqlFile)
$sql | & psql $AdminUrl -X -q -v ON_ERROR_STOP=1 -f - | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Creating the role failed (see the psql message above).' }
Write-Host 'OK  role merge_gate_ro is ready.'

$query = ''
if ($parsed.Query) { $query = $parsed.Query }
$roleUrl = 'postgresql://merge_gate_ro:{0}@{1}:{2}{3}{4}' -f `
    $password, $parsed.Host, $parsed.Port, $parsed.AbsolutePath, $query

$count = 'SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NOT NULL'
$applied = $count | & psql $roleUrl -X -At -v ON_ERROR_STOP=1 -f -
if ($LASTEXITCODE -ne 0) { throw 'The new role could not read _prisma_migrations.' }
Write-Host "OK  the new role reads _prisma_migrations ($applied applied migrations)."

if ($SkipSecret) {
    Write-Host 'Skipped the GitHub secret (-SkipSecret).'
    return
}
$roleUrl | & gh secret set PRODUCTION_MIGRATIONS_RO_URL --repo $Repo
if ($LASTEXITCODE -ne 0) { throw 'gh secret set failed. Run the script again.' }
Write-Host 'OK  GitHub secret PRODUCTION_MIGRATIONS_RO_URL is set. Done.'
