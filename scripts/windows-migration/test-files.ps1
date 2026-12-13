# Run on Windows; uses only a fresh temporary folder and synthetic data.
$ErrorActionPreference = 'Stop'
$kit = Split-Path -Parent $MyInvocation.MyCommand.Path
. (Join-Path $kit 'common.ps1')
$scratch = Join-Path ([IO.Path]::GetTempPath()) ('migration-test-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $scratch | Out-Null
$source = Join-Path $scratch 'source'
$archive = Join-Path $scratch 'archive'
$restored = Join-Path $scratch 'restored'
New-Item -ItemType Directory -Path (Join-Path $source 'nested') -Force | Out-Null
[IO.File]::WriteAllText((Join-Path $source 'nested\receipt.txt'), 'original receipt')
[IO.File]::WriteAllText((Join-Path $source 'empty.txt'), '')
[IO.File]::WriteAllText((Join-Path $source 'manifest.csv'), 'a user file,not the backup manifest')
$laoFile = ([string][char]0x0E9A) + ([string][char]0x0EB4) + ([string][char]0x0E99) + '.txt'
[IO.File]::WriteAllText((Join-Path $source $laoFile), 'Lao filename')
[IO.File]::SetAttributes((Join-Path $source 'empty.txt'), [IO.FileAttributes]::Hidden)
try {
    & (Join-Path $kit '02-backup-files.ps1') -Source $source -BackupRoot $archive -Label fixture
    $run = @(Get-ChildItem -LiteralPath $archive)[0].FullName
    & (Join-Path $kit '04-verify.ps1') -RunFolder $run
    & (Join-Path $kit '05-restore-files.ps1') -RunFolder $run -Destination $restored
    if ([IO.File]::ReadAllText((Join-Path $restored 'nested\receipt.txt')) -ne 'original receipt') { throw 'Restore content mismatch.' }
    if ([IO.File]::ReadAllText((Join-Path $restored $laoFile)) -ne 'Lao filename') { throw 'Lao filename did not survive.' }
    if (@(Read-Manifest $run | Where-Object { $_.Path -eq 'payload\manifest.csv' }).Count -ne 1) { throw 'User manifest.csv was omitted.' }
    $blocked = $false
    try { & (Join-Path $kit '05-restore-files.ps1') -RunFolder $run -Destination $restored } catch { $blocked = $true }
    if (-not $blocked) { throw 'Existing destination was not blocked.' }
    $blocked = $false
    try { & (Join-Path $kit '02-backup-files.ps1') -Source $source -BackupRoot (Join-Path $source 'bad') -Label fixture } catch { $blocked = $true }
    if (-not $blocked) { throw 'Overlapping paths were not blocked.' }
    [IO.File]::WriteAllText((Join-Path $run 'payload\nested\receipt.txt'), 'changed receipt!')
    $blocked = $false
    try { Test-Manifest $run } catch { $blocked = $true }
    if (-not $blocked) { throw 'Corruption was not detected.' }
    [IO.File]::WriteAllText((Join-Path $run 'payload\nested\receipt.txt'), 'original receipt')
    Remove-Item -LiteralPath (Join-Path $run 'payload\empty.txt') -Force
    $blocked = $false
    try { Test-Manifest $run } catch { $blocked = $true }
    if (-not $blocked) { throw 'Missing file was not detected.' }
    $rows = @(Read-Manifest $run)
    $rows[0].Path = '..\outside.txt'
    $rows | Export-Csv -NoTypeInformation -Path (Join-Path $run 'manifest.csv')
    $blocked = $false
    try { Test-Manifest $run } catch { $blocked = $true }
    if (-not $blocked) { throw 'Manifest path traversal was not blocked.' }
    Write-Host 'PASS: round trip, overwrite refusal, overlap refusal, corruption, missing file and manifest traversal.'
} finally {
    $resolved = (Get-Item -LiteralPath $scratch).FullName
    $tempRoot = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\') + '\'
    if ($resolved.StartsWith($tempRoot, [StringComparison]::OrdinalIgnoreCase) -and (Split-Path -Leaf $resolved) -like 'migration-test-*') {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
