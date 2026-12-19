param(
    [Parameter(Mandatory=$true)][string]$SqlInstance,
    [Parameter(Mandatory=$true)][string]$Database,
    [Parameter(Mandatory=$true)][string]$SqlBackupDirectory,
    [Parameter(Mandatory=$true)][string]$BackupRoot
)
. (Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) 'common.ps1')
if (@('master','model','msdb','tempdb') -contains $Database) { throw 'Select the SambaPOS application database.' }
$run = New-RunFolder $BackupRoot 'sql'
$file = 'samba-' + [Guid]::NewGuid().ToString('N') + '.bak'
$serverFile = Join-Path $SqlBackupDirectory $file
if (Test-Path -LiteralPath $serverFile) { throw 'Backup file already exists.' }
$connection = Open-MigrationSql $SqlInstance
try {
    $db = Sql-Identifier $Database
    $disk = Sql-Literal $serverFile
    [void](Invoke-MigrationSql $connection "BACKUP DATABASE $db TO DISK = $disk WITH COPY_ONLY, CHECKSUM;")
    [void](Invoke-MigrationSql $connection "RESTORE VERIFYONLY FROM DISK = $disk WITH CHECKSUM;")
    (Invoke-MigrationSql $connection 'SELECT @@VERSION AS Version').WriteXml((Join-Path $run 'sql-version.xml'))
} finally { $connection.Dispose() }
# Run on the SQL host so both the SQL service and this user see this path.
$copy = Join-Path $run $file
Copy-Item -LiteralPath $serverFile -Destination $copy
if ((Get-Sha256 $serverFile) -ne (Get-Sha256 $copy)) { throw "The copied .bak differs from $serverFile. Run this step again." }
@("Instance=$SqlInstance", "Database=$Database", "UTC=$([DateTime]::UtcNow.ToString('o'))", "ServerBackup=$serverFile", 'COPY_ONLY, CHECKSUM and RESTORE VERIFYONLY completed. A restore rehearsal is still required.') | Out-File -Encoding UTF8 (Join-Path $run 'database.txt')
if ((Write-Manifest $run) -gt 0) { throw "SQL backup run is incomplete: read $(Join-Path $run 'INCOMPLETE.txt')." }
Test-Manifest $run
Write-Host "SQL backup ready: $run"
