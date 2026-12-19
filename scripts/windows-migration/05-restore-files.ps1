param(
    [Parameter(Mandatory=$true)][string]$RunFolder,
    [Parameter(Mandatory=$true)][string]$Destination,
    [switch]$AllowIncomplete
)
. (Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) 'common.ps1')
Assert-SambaClosed
Test-Manifest $RunFolder
if (-not $AllowIncomplete) { Assert-Complete $RunFolder }
if (Test-Path -LiteralPath $Destination) { throw 'Destination must not exist. Restore to a new staging folder first.' }
$payload = Join-Path $RunFolder 'payload'
if (-not (Test-Path -LiteralPath $payload -PathType Container)) { throw 'Not a file backup run.' }
& robocopy.exe $payload $Destination /E /XJ /COPY:DAT /DCOPY:T /R:1 /W:1 /NP
if ($LASTEXITCODE -ge 8) { throw 'Restore copy failed.' }
$base = (Get-Item -LiteralPath $Destination -Force).FullName.TrimEnd('\') + '\'
foreach ($row in @(Read-Manifest $RunFolder | Where-Object { $_.Path.StartsWith('payload\') })) {
    $path = Join-Path $base $row.Path.Substring(8)
    if ((Get-Sha256 $path) -ne $row.SHA256) { throw "Restored file differs: $path" }
}
Write-Host "Restored and hashed: $Destination. Install applications normally; select only the settings/data to migrate."
