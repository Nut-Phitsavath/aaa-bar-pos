# Compatible with Windows PowerShell 2.0 / .NET 3.5 on Windows 7.
Set-StrictMode -Version 2
$ErrorActionPreference = 'Stop'

function New-RunFolder([string]$Root, [string]$Stage) {
    $path = Join-Path $Root ($Stage + '-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [Guid]::NewGuid().ToString('N').Substring(0, 6))
    New-Item -ItemType Directory -Path $path -Force | Out-Null
    return (Get-Item -LiteralPath $path).FullName
}

function Get-Sha256([string]$Path) {
    $stream = [IO.File]::OpenRead($Path)
    $hash = [Security.Cryptography.SHA256]::Create()
    try { return [BitConverter]::ToString($hash.ComputeHash($stream)).Replace('-', '').ToLowerInvariant() }
    finally { $stream.Dispose(); $hash.Dispose() }
}

function Write-Manifest([string]$Folder) {
    $base = (Get-Item -LiteralPath $Folder -Force).FullName.TrimEnd('\') + '\'
    $rows = @(Get-ChildItem -LiteralPath $Folder -Recurse -Force | Where-Object { -not $_.PSIsContainer -and $_.FullName -ne ($base + 'manifest.csv') } | ForEach-Object {
        New-Object PSObject -Property @{ Path = $_.FullName.Substring($base.Length); Bytes = $_.Length; SHA256 = (Get-Sha256 $_.FullName) }
    })
    if ($rows.Count -eq 0) { throw 'Cannot seal an empty backup.' }
    $rows | Select-Object Path, Bytes, SHA256 | Export-Csv -NoTypeInformation -Encoding UTF8 -Path (Join-Path $Folder 'manifest.csv')
}

function Test-Manifest([string]$Folder) {
    $base = (Get-Item -LiteralPath $Folder -Force).FullName.TrimEnd('\') + '\'
    $manifest = Join-Path $base 'manifest.csv'
    if (-not (Test-Path -LiteralPath $manifest)) { throw "No manifest: $Folder" }
    $rows = @(Read-Manifest $Folder)
    if ($rows.Count -eq 0) { throw 'Empty manifest.' }
    foreach ($row in $rows) {
        $path = [IO.Path]::GetFullPath((Join-Path $base $row.Path))
        if (-not $path.StartsWith($base, [StringComparison]::OrdinalIgnoreCase)) { throw 'Invalid manifest path.' }
        if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "Missing: $path" }
        if ((Get-Item -LiteralPath $path -Force).Length -ne [Int64]$row.Bytes -or (Get-Sha256 $path) -ne $row.SHA256) { throw "Backup differs: $path" }
    }
    Write-Host "Verified $($rows.Count) files: $Folder"
}

function Read-Manifest([string]$Folder) {
    # Decode UTF-8 explicitly so Lao filenames survive older PowerShell defaults.
    [IO.File]::ReadAllLines((Join-Path $Folder 'manifest.csv'), [Text.Encoding]::UTF8) | ConvertFrom-Csv
}

function Open-MigrationSql([string]$Instance) {
    $builder = New-Object System.Data.SqlClient.SqlConnectionStringBuilder
    $builder.DataSource = $Instance
    $builder.InitialCatalog = 'master'
    $builder.IntegratedSecurity = $true
    $builder.ConnectTimeout = 15
    $connection = New-Object System.Data.SqlClient.SqlConnection $builder.ConnectionString
    $connection.Open()
    return $connection
}

function Invoke-MigrationSql($Connection, [string]$Query) {
    $command = $Connection.CreateCommand()
    $command.CommandText = $Query
    $command.CommandTimeout = 0
    $table = New-Object System.Data.DataTable
    $table.TableName = 'Result'
    $adapter = New-Object System.Data.SqlClient.SqlDataAdapter $command
    try { [void]$adapter.Fill($table); return ,$table }
    finally { $adapter.Dispose(); $command.Dispose() }
}

function Sql-Literal([string]$Value) { return "N'" + $Value.Replace("'", "''") + "'" }
function Sql-Identifier([string]$Value) { return '[' + $Value.Replace(']', ']]') + ']' }

function Assert-SambaClosed {
    if (@(Get-Process | Where-Object { $_.ProcessName -like '*Samba*' }).Count -gt 0) { throw 'Close SambaPOS on this PC first.' }
}
