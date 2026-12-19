param(
    [Parameter(Mandatory=$true)][string]$Source,
    [Parameter(Mandatory=$true)][string]$BackupRoot,
    [Parameter(Mandatory=$true)][ValidatePattern('^[A-Za-z0-9_-]+$')][string]$Label,
    [switch]$SambaClosed
)
. (Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) 'common.ps1')
if ($SambaClosed) { Assert-SambaClosed }
$sourceItem = Get-Item -LiteralPath $Source -Force
if (-not $sourceItem.PSIsContainer) { throw 'Source must be a folder.' }
$sourcePath = $sourceItem.FullName.TrimEnd('\') + '\'
$backupPath = [IO.Path]::GetFullPath($BackupRoot).TrimEnd('\') + '\'
if ($backupPath.StartsWith($sourcePath, [StringComparison]::OrdinalIgnoreCase) -or $sourcePath.StartsWith($backupPath, [StringComparison]::OrdinalIgnoreCase)) { throw 'Source and backup must not overlap.' }
$run = New-RunFolder $BackupRoot "files-$Label"
$payload = Join-Path $run 'payload'
$log = Join-Path $run 'robocopy.log'
# Each visit is independent; /MIR would propagate accidental deletions.
# UNILOG keeps Lao file names readable in the log.
& robocopy.exe $sourceItem.FullName $payload /E /XJ /COPY:DAT /DCOPY:T /R:1 /W:1 /NP "/UNILOG:$log"
$code = $LASTEXITCODE
$listErrors = $null
$copied = @(Get-ChildItem -LiteralPath $payload -Recurse -Force -ErrorAction SilentlyContinue -ErrorVariable listErrors | Where-Object { -not $_.PSIsContainer })
# A listing error means files exist too deep to list, so the copy is not empty.
if (-not (Test-Path -LiteralPath $payload) -or ($copied.Count -eq 0 -and @($listErrors).Count -eq 0)) { throw "Nothing was copied from $Source (robocopy code $code). Check the path, then delete $run." }
$skipped = @()
if ($code -ge 8) {
    # Locked or unreadable files: keep what copied and list the rest, so one locked file does not void the batch.
    $skipped = @([IO.File]::ReadAllLines($log) | Where-Object { $_ -match ' ERROR \d+ ' } | ForEach-Object { 'Not copied: ' + ($_ -replace '^.*? ERROR ', 'ERROR ') } | Select-Object -Unique)
    if ($skipped.Count -eq 0) { $skipped = @("Not copied: robocopy failed ($code); read robocopy.log.") }
}
@("Source=$($sourceItem.FullName)", "Computer=$env:COMPUTERNAME", "UTC=$([DateTime]::UtcNow.ToString('o'))", "SambaClosed=$SambaClosed", "RobocopyExit=$code", 'Junctions excluded; locked and over-long paths are listed in INCOMPLETE.txt. This is a file archive, not a system image.') | Out-File -Encoding UTF8 (Join-Path $run 'source.txt')
$missed = Write-Manifest $run $skipped
Test-Manifest $run
if ($missed -gt 0) {
    Write-Warning "INCOMPLETE: $missed item(s) not in this batch. Read $(Join-Path $run 'INCOMPLETE.txt') and copy them by hand."
    exit 2
}
Write-Host "File batch ready: $run"
