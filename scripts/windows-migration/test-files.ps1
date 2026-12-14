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

    # A locked file leaves a sealed INCOMPLETE batch instead of no batch.
    $lockedSource = Join-Path $scratch 'locked-source'
    New-Item -ItemType Directory -Path $lockedSource | Out-Null
    [IO.File]::WriteAllText((Join-Path $lockedSource 'ok.txt'), 'ok')
    [IO.File]::WriteAllText((Join-Path $lockedSource 'locked.txt'), 'locked')
    $lockedArchive = Join-Path $scratch 'locked-archive'
    $lock = [IO.File]::Open((Join-Path $lockedSource 'locked.txt'), 'Open', 'ReadWrite', 'None')
    try { & (Join-Path $kit '02-backup-files.ps1') -Source $lockedSource -BackupRoot $lockedArchive -Label locked } finally { $lock.Dispose() }
    if ($LASTEXITCODE -ne 2) { throw "Locked file did not report INCOMPLETE (exit $LASTEXITCODE)." }
    $lockedRun = @(Get-ChildItem -LiteralPath $lockedArchive)[0].FullName
    if (-not ([IO.File]::ReadAllText((Join-Path $lockedRun 'INCOMPLETE.txt')) -match 'locked\.txt')) { throw 'INCOMPLETE.txt does not name the locked file.' }
    & (Join-Path $kit '04-verify.ps1') -RunFolder $lockedRun
    $blocked = $false
    try { & (Join-Path $kit '05-restore-files.ps1') -RunFolder $lockedRun -Destination (Join-Path $scratch 'locked-restored') } catch { $blocked = $true }
    if (-not $blocked) { throw 'Incomplete batch restored without -AllowIncomplete.' }
    & (Join-Path $kit '05-restore-files.ps1') -RunFolder $lockedRun -Destination (Join-Path $scratch 'locked-restored') -AllowIncomplete
    if ([IO.File]::ReadAllText((Join-Path $scratch 'locked-restored\ok.txt')) -ne 'ok') { throw 'Incomplete restore lost the copied file.' }

    # A path over 260 characters must not void the batch: it is either hashed or listed in INCOMPLETE.txt.
    $longSource = Join-Path $scratch 'long-source'
    $deepFolder = $longSource + '\' + ((('a' * 50) + '\') * 6).TrimEnd('\')
    cmd /c "mkdir `"\\?\$deepFolder`"" | Out-Null
    cmd /c "echo deep> `"\\?\$deepFolder\receipt.txt`""
    $longArchive = Join-Path $scratch 'long-archive'
    & (Join-Path $kit '02-backup-files.ps1') -Source $longSource -BackupRoot $longArchive -Label long
    $longRun = @(Get-ChildItem -LiteralPath $longArchive)[0].FullName
    $hashed = @(Read-Manifest $longRun | Where-Object { $_.Path -like '*receipt.txt' }).Count -eq 1
    if (-not $hashed -and -not (Test-Path -LiteralPath (Join-Path $longRun 'INCOMPLETE.txt'))) { throw 'Long path was neither hashed nor listed.' }

    # An empty or wrong source folder must fail, not look like a good backup.
    $emptySource = Join-Path $scratch 'empty-source'
    New-Item -ItemType Directory -Path $emptySource | Out-Null
    $blocked = $false
    try { & (Join-Path $kit '02-backup-files.ps1') -Source $emptySource -BackupRoot (Join-Path $scratch 'empty-archive') -Label empty } catch { $blocked = $true }
    if (-not $blocked) { throw 'Empty source was accepted.' }

    Write-Host 'PASS: round trip, overwrite refusal, overlap refusal, corruption, missing file, manifest traversal, locked file, long path and empty source.'
} finally {
    $resolved = (Get-Item -LiteralPath $scratch).FullName
    $tempRoot = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\') + '\'
    if ($resolved.StartsWith($tempRoot, [StringComparison]::OrdinalIgnoreCase) -and (Split-Path -Leaf $resolved) -like 'migration-test-*') {
        # rmdir with \\?\ also removes the long-path fixture, which Remove-Item cannot.
        cmd /c "rmdir /s /q `"\\?\$resolved`""
    }
}
