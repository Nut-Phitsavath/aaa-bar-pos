param(
    [Parameter(Mandatory=$true)][string]$OutputRoot,
    [string]$SqlInstance
)
. (Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) 'common.ps1')
$run = New-RunFolder $OutputRoot 'inspect'
$warnings = @()
$classes = @('Win32_OperatingSystem', 'Win32_ComputerSystem', 'Win32_Processor', 'Win32_BaseBoard', 'Win32_BIOS', 'Win32_DiskDrive', 'Win32_DiskPartition', 'Win32_LogicalDisk', 'Win32_VideoController', 'Win32_Printer', 'Win32_PnPEntity', 'Win32_NetworkAdapterConfiguration')
foreach ($class in $classes) {
    try {
        # Exclude command lines, connection strings and software license keys.
        switch ($class) {
            'Win32_OperatingSystem' { $fields = 'Caption,Version,OSArchitecture,ServicePackMajorVersion,SystemDrive' }
            'Win32_ComputerSystem' { $fields = 'Manufacturer,Model,TotalPhysicalMemory,SystemType' }
            'Win32_Processor' { $fields = 'Name,AddressWidth,NumberOfCores,NumberOfLogicalProcessors,MaxClockSpeed' }
            'Win32_BaseBoard' { $fields = 'Manufacturer,Product,Version' }
            'Win32_BIOS' { $fields = 'Manufacturer,SMBIOSBIOSVersion,ReleaseDate' }
            'Win32_DiskDrive' { $fields = 'Index,Model,Size,InterfaceType,Partitions' }
            'Win32_DiskPartition' { $fields = 'DiskIndex,Index,Name,Size,Type,BootPartition' }
            'Win32_LogicalDisk' { $fields = 'DeviceID,DriveType,FileSystem,Size,FreeSpace,VolumeName' }
            'Win32_VideoController' { $fields = 'Name,DriverVersion,AdapterRAM' }
            'Win32_Printer' { $fields = 'Name,DriverName,PortName,Default,Shared,ShareName' }
            'Win32_PnPEntity' { $fields = 'Name,PNPDeviceID,ConfigManagerErrorCode' }
            'Win32_NetworkAdapterConfiguration' { $fields = 'Description,IPEnabled,DHCPEnabled,IPAddress,IPSubnet,DefaultIPGateway,DNSServerSearchOrder' }
        }
        Get-WmiObject -Class $class | Select-Object -Property $fields.Split(',') | Export-Clixml -Path (Join-Path $run "$class.xml")
        Get-WmiObject -Class $class | Select-Object -Property $fields.Split(',') | Format-List | Out-File -Width 240 -Encoding UTF8 (Join-Path $run "$class.txt")
    } catch { $warnings += "$class unavailable: $($_.Exception.Message)" }
}
try { Get-WmiObject -Namespace 'root\CIMV2\Security\MicrosoftTpm' -Class Win32_Tpm | Select-Object SpecVersion,IsEnabled_InitialValue,IsActivated_InitialValue | Format-List | Out-File (Join-Path $run 'tpm.txt') }
catch { $warnings += 'TPM not exposed to Windows; this does not prove the hardware lacks TPM.' }
foreach ($registry in @('HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\SOFTWARE\Wow6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*')) {
    Get-ItemProperty $registry -ErrorAction SilentlyContinue | Select-Object DisplayName,DisplayVersion,Publisher,InstallLocation | Format-Table -AutoSize | Out-File -Append -Width 240 (Join-Path $run 'software.txt')
}
Get-WmiObject Win32_Service | Where-Object { $_.Name -match 'SQL|Samba|Spooler' } | Select-Object Name,State,StartMode,StartName | Export-Csv -NoTypeInformation (Join-Path $run 'services.csv')
$roots = @("$env:SystemDrive\Users", $env:ProgramData, $env:ProgramFiles, ${env:ProgramFiles(x86)})
foreach ($root in $roots) {
    if ($root -and (Test-Path -LiteralPath $root)) {
        Get-ChildItem -LiteralPath $root -Force | Select-Object FullName,PSIsContainer | Format-Table -AutoSize | Out-File -Append -Width 240 (Join-Path $run 'folder-roots.txt')
        if ($root -like '*Users') {
            Get-ChildItem -LiteralPath $root -Force | Where-Object { $_.PSIsContainer } | ForEach-Object {
                $candidate = Join-Path $_.FullName 'Documents\SambaPOS4'
                if (Test-Path -LiteralPath $candidate) { $candidate | Out-File -Append (Join-Path $run 'samba-folders.txt') }
            }
        }
    }
}
if ($SqlInstance) {
    $connection = Open-MigrationSql $SqlInstance
    try {
        (Invoke-MigrationSql $connection 'SELECT @@VERSION AS Version').WriteXml((Join-Path $run 'sql.xml'))
        (Invoke-MigrationSql $connection 'SELECT name, state_desc FROM sys.databases').WriteXml((Join-Path $run 'sql-databases.xml'))
    } finally { $connection.Dispose() }
}
$warnings += 'Windows 11 eligibility is NOT determined: confirm supported CPU, TPM 2.0, UEFI/Secure Boot capability and drivers manually.'
$warnings += 'In SambaPOS record exact version, title suffix (SQ/CE/TX), server/database or file path, terminal name and printer mappings. Do not share passwords.'
$warnings | Out-File -Encoding UTF8 (Join-Path $run 'READ-ME.txt')
Write-Manifest $run
Write-Host "Inspection saved: $run"
