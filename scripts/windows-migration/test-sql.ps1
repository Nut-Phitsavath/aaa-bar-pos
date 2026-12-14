# Run on a Windows PC with SQL Server LocalDB; uses a throwaway database and a fresh temporary folder.
$ErrorActionPreference = 'Stop'
$kit = Split-Path -Parent $MyInvocation.MyCommand.Path
. (Join-Path $kit 'common.ps1')
if (-not (Get-Command sqllocaldb.exe -ErrorAction SilentlyContinue)) { Write-Host 'SKIP: SQL Server LocalDB is not installed.'; return }
$name = @(& sqllocaldb.exe info)[0]
& sqllocaldb.exe start $name | Out-Null
$instance = "(localdb)\$name"
$source = 'MigrationTest_' + [Guid]::NewGuid().ToString('N').Substring(0, 8)
$restored = $source + '_Rehearsal'
$lao = -join [char[]](0x0E9A, 0x0EB4, 0x0E99)
$scratch = Join-Path ([IO.Path]::GetTempPath()) ('migration-test-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $scratch | Out-Null
try {
    $connection = Open-MigrationSql $instance
    try {
        [void](Invoke-MigrationSql $connection "CREATE DATABASE [$source] ON (NAME = [$source], FILENAME = $(Sql-Literal (Join-Path $scratch "$source.mdf")));")
        [void](Invoke-MigrationSql $connection "CREATE TABLE [$source].dbo.Tickets (Id int, Name nvarchar(50)); INSERT [$source].dbo.Tickets VALUES (1, $(Sql-Literal $lao)), (2, N'receipt');")
    } finally { $connection.Dispose() }
    & (Join-Path $kit '03-backup-sql.ps1') -SqlInstance $instance -Database $source -SqlBackupDirectory $scratch -BackupRoot (Join-Path $scratch 'archive')
    $run = @(Get-ChildItem -LiteralPath (Join-Path $scratch 'archive'))[0].FullName
    & (Join-Path $kit '04-verify.ps1') -RunFolder $run
    & (Join-Path $kit '06-restore-sql.ps1') -RunFolder $run -SqlInstance $instance -NewDatabase $restored -SqlDataDirectory $scratch
    $connection = Open-MigrationSql $instance
    try {
        $rows = (Invoke-MigrationSql $connection "SELECT Id, Name FROM [$restored].dbo.Tickets ORDER BY Id").Rows
        if ($rows.Count -ne 2) { throw 'Restored row count differs.' }
        if ([string]$rows[0].Name -ne $lao) { throw 'Lao text did not survive the SQL round trip.' }
    } finally { $connection.Dispose() }
    $blocked = $false
    try { & (Join-Path $kit '06-restore-sql.ps1') -RunFolder $run -SqlInstance $instance -NewDatabase $restored -SqlDataDirectory $scratch } catch { $blocked = $true }
    if (-not $blocked) { throw 'Existing database was not blocked.' }
    Write-Host 'PASS: SQL backup, verify, restore, CHECKDB, Lao text and overwrite refusal.'
} finally {
    $connection = Open-MigrationSql $instance
    try {
        foreach ($db in @($source, $restored)) {
            [void](Invoke-MigrationSql $connection "IF DB_ID($(Sql-Literal $db)) IS NOT NULL BEGIN ALTER DATABASE [$db] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [$db]; END")
        }
    } finally { $connection.Dispose() }
    Remove-Item -LiteralPath $scratch -Recurse -Force
}
