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
& robocopy.exe $sourceItem.FullName $payload /E /XJ /COPY:DAT /DCOPY:T /R:1 /W:1 /NP "/LOG:$log"
$code = $LASTEXITCODE
if ($code -ge 8) { throw "Copy failed ($code). Inspect $log. This run is incomplete." }
@("Source=$($sourceItem.FullName)", "Computer=$env:COMPUTERNAME", "UTC=$([DateTime]::UtcNow.ToString('o'))", "SambaClosed=$SambaClosed", 'Junctions excluded; locked files fail. This is a file archive, not a system image.') | Out-File -Encoding UTF8 (Join-Path $run 'source.txt')
Write-Manifest $run
Test-Manifest $run
Write-Host "File batch ready: $run"
