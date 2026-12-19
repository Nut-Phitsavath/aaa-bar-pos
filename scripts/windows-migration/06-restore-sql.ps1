param(
    [Parameter(Mandatory=$true)][string]$RunFolder,
    [Parameter(Mandatory=$true)][string]$SqlInstance,
    [Parameter(Mandatory=$true)][ValidatePattern('^[A-Za-z][A-Za-z0-9_]{0,99}$')][string]$NewDatabase,
    [Parameter(Mandatory=$true)][string]$SqlDataDirectory
)
. (Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) 'common.ps1')
Assert-SambaClosed
Test-Manifest $RunFolder
Assert-Complete $RunFolder
$backups = @(Get-ChildItem -LiteralPath $RunFolder -Filter '*.bak')
if ($backups.Count -ne 1) { throw 'Expected exactly one SQL backup.' }
$connection = Open-MigrationSql $SqlInstance
try {
    $exists = Invoke-MigrationSql $connection ('SELECT name FROM sys.databases WHERE name = ' + (Sql-Literal $NewDatabase))
    if ($exists.Rows.Count -gt 0) { throw 'Target database exists. Use a new name; overwriting is disabled.' }
    $disk = Sql-Literal $backups[0].FullName
    [void](Invoke-MigrationSql $connection "RESTORE VERIFYONLY FROM DISK = $disk WITH CHECKSUM;")
    $files = Invoke-MigrationSql $connection "RESTORE FILELISTONLY FROM DISK = $disk;"
    $moves = @()
    $index = 0
    foreach ($row in $files.Rows) {
        $index++
        if (@('D','L') -notcontains [string]$row.Type) { throw 'Special SQL file types require a manual restore plan.' }
        $extension = '.ndf'
        if ($index -eq 1) { $extension = '.mdf' }
        if ($row.Type -eq 'L') { $extension = '.ldf' }
        $target = Join-Path $SqlDataDirectory ($NewDatabase + '_' + [Guid]::NewGuid().ToString('N') + $extension)
        if (Test-Path -LiteralPath $target) { throw "Target file exists: $target" }
        $moves += ('MOVE ' + (Sql-Literal ([string]$row.LogicalName)) + ' TO ' + (Sql-Literal $target))
    }
    if ($moves.Count -eq 0) { throw 'Backup has no SQL files.' }
    $db = Sql-Identifier $NewDatabase
    [void](Invoke-MigrationSql $connection ("RESTORE DATABASE $db FROM DISK = $disk WITH RECOVERY, " + ($moves -join ', ') + ';'))
    [void](Invoke-MigrationSql $connection "DBCC CHECKDB ($db) WITH NO_INFOMSGS, ALL_ERRORMSGS;")
    Write-Host "Restored and CHECKDB completed: $SqlInstance / $NewDatabase"
    Write-Host 'Now point SambaPOS 4 at this database and complete the operational checks in MIGRATION.md.'
} finally { $connection.Dispose() }
