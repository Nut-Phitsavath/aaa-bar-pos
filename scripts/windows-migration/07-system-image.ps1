param(
    [Parameter(Mandatory=$true)][ValidatePattern('^[A-Za-z]:$')][string]$BackupDrive,
    [Parameter(Mandatory=$true)][ValidatePattern('^[A-Za-z]:(,[A-Za-z]:)*$')][string]$IncludeVolumes
)
. (Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) 'common.ps1')
Assert-SambaClosed
$target = Get-WmiObject Win32_LogicalDisk -Filter ("DeviceID='" + $BackupDrive + "'")
if (-not $target -or $target.FileSystem -ne 'NTFS') { throw 'Use an attached NTFS backup drive.' }
if (@($IncludeVolumes.Split(',')) -contains $BackupDrive -or $BackupDrive -eq $env:SystemDrive) { throw 'Backup drive cannot be a source/system volume.' }
Write-Host 'Confirm in Disk Management that the target is a DIFFERENT physical external disk.'
Write-Host 'wbadmin retains its own history on the target; keep a separate off-device copy too.'
if ((Read-Host 'Type EXTERNAL after checking the physical disks') -cne 'EXTERNAL') { throw 'Cancelled.' }
# Keep wbadmin confirmation enabled; edition support must be checked on the old PC.
& wbadmin.exe start backup "-backupTarget:$BackupDrive" "-include:$IncludeVolumes" -allCritical -vssCopy
if ($LASTEXITCODE -ne 0) { throw 'System image failed. Do not reinstall Windows.' }
& wbadmin.exe get versions "-backupTarget:$BackupDrive"
if ($LASTEXITCODE -ne 0) { throw 'Cannot enumerate recovery image.' }
Write-Host 'Image command completed. Test recovery media can see this image before reinstalling.'
