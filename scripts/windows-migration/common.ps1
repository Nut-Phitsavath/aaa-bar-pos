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
    # Clear(), not Dispose(): .NET 3.5 may expose Dispose only through IDisposable.
    finally { $stream.Dispose(); $hash.Clear() }
}

# Returns how many items were left out; when any were, INCOMPLETE.txt lists them and is sealed in the manifest.
function Write-Manifest([string]$Folder, [string[]]$Skipped = @()) {
    $base = (Get-Item -LiteralPath $Folder -Force).FullName.TrimEnd('\') + '\'
    $missed = New-Object System.Collections.ArrayList
    foreach ($item in $Skipped) { [void]$missed.Add($item) }
    # Paths over 260 characters cannot be listed or hashed on .NET 3.5; record them instead of failing the batch.
    $listErrors = $null
    $rows = @(Get-ChildItem -LiteralPath $Folder -Recurse -Force -ErrorAction SilentlyContinue -ErrorVariable listErrors | Where-Object { -not $_.PSIsContainer -and $_.FullName -ne ($base + 'manifest.csv') } | ForEach-Object {
        $file = $_
        try { New-Object PSObject -Property @{ Path = $file.FullName.Substring($base.Length); Bytes = $file.Length; SHA256 = (Get-Sha256 $file.FullName) } }
        catch { [void]$missed.Add('Not verified: ' + $file.FullName + ' (' + $_.Exception.Message + ')') }
    })
    foreach ($e in @($listErrors)) { if ($e) { [void]$missed.Add('Not verified: ' + $e.Exception.Message) } }
    if ($rows.Count -eq 0) { throw 'Cannot seal an empty backup.' }
    if ($missed.Count -gt 0) {
        $marker = Join-Path $base 'INCOMPLETE.txt'
        @('INCOMPLETE batch. These items are missing (not copied) or unchecked (not verified). Copy them by hand and keep this list with the backup.', '') + @($missed) | Out-File -Encoding UTF8 $marker
        $rows += New-Object PSObject -Property @{ Path = 'INCOMPLETE.txt'; Bytes = (Get-Item -LiteralPath $marker -Force).Length; SHA256 = (Get-Sha256 $marker) }
    }
    $rows | Select-Object Path, Bytes, SHA256 | Export-Csv -NoTypeInformation -Encoding UTF8 -Path (Join-Path $Folder 'manifest.csv')
    return $missed.Count
}

function Assert-Complete([string]$Folder) {
    if (Test-Path -LiteralPath (Join-Path $Folder 'INCOMPLETE.txt')) { throw "INCOMPLETE batch: read INCOMPLETE.txt in $Folder." }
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
    if (@($rows | Where-Object { $_.Path -eq 'INCOMPLETE.txt' }).Count -gt 0) { Write-Warning "INCOMPLETE batch: read INCOMPLETE.txt in $Folder." }
}

function Read-Manifest([string]$Folder) {
    # Decode UTF-8 explicitly so Lao filenames survive older PowerShell defaults.
    [IO.File]::ReadAllLines((Join-Path $Folder 'manifest.csv'), [Text.Encoding]::UTF8) | ConvertFrom-Csv
}

function Open-MigrationSql([string]$Instance) {
    $builder = New-Object System.Data.SqlClient.SqlConnectionStringBuilder
    # PowerShell treats the builder as a dictionary, so use its real keys, not property names.
    $builder['Data Source'] = $Instance
    $builder['Initial Catalog'] = 'master'
    $builder['Integrated Security'] = $true
    $builder['Connect Timeout'] = 15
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
