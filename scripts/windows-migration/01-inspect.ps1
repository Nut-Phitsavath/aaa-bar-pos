param(
    [string]$OutputRoot = ([Environment]::GetFolderPath('Desktop')),
    [string]$SqlInstance
)
. (Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) 'common.ps1')
if (-not (Test-Path -LiteralPath $OutputRoot -PathType Container)) { throw 'Report destination folder does not exist.' }
$report = Join-Path $OutputRoot ('Shop-PC-Inspection-' + (Get-Date -Format 'yyyyMMdd-HHmmss-fff') + '.txt')
@('Shop PC inspection', "Computer: $env:COMPUTERNAME", "Windows user: $env:USERNAME", "PowerShell: $($PSVersionTable.PSVersion)", "Created: $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')") | Out-File -Encoding UTF8 -Width 240 $report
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
        "`r`n[$class]" | Out-File -Append -Encoding UTF8 $report
        Get-WmiObject -Class $class | Select-Object -Property $fields.Split(',') | Format-List | Out-File -Append -Width 240 -Encoding UTF8 $report
    } catch { $warnings += "$class unavailable: $($_.Exception.Message)" }
}
"`r`n[TPM]" | Out-File -Append -Encoding UTF8 $report
try { Get-WmiObject -Namespace 'root\CIMV2\Security\MicrosoftTpm' -Class Win32_Tpm | Select-Object SpecVersion,IsEnabled_InitialValue,IsActivated_InitialValue | Format-List | Out-File -Append -Width 240 -Encoding UTF8 $report }
catch { $warnings += 'TPM not exposed to Windows; this does not prove the hardware lacks TPM.' }
"`r`n[Installed software]" | Out-File -Append -Encoding UTF8 $report
foreach ($registry in @('HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\SOFTWARE\Wow6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*')) {
    Get-ItemProperty $registry -ErrorAction SilentlyContinue | Select-Object DisplayName,DisplayVersion,Publisher,InstallLocation | Format-List | Out-File -Append -Width 240 -Encoding UTF8 $report
}
"`r`n[SQL, SambaPOS and printer services]" | Out-File -Append -Encoding UTF8 $report
Get-WmiObject Win32_Service | Where-Object { $_.Name -match 'SQL|Samba|Spooler' } | Select-Object Name,State,StartMode,StartName | Format-List | Out-File -Append -Width 240 -Encoding UTF8 $report
"`r`n[Folder hints]" | Out-File -Append -Encoding UTF8 $report
$roots = @("$env:SystemDrive\Users", $env:ProgramData, $env:ProgramFiles, ${env:ProgramFiles(x86)})
foreach ($root in $roots) {
    if ($root -and (Test-Path -LiteralPath $root)) {
        Get-ChildItem -LiteralPath $root -Force | Select-Object FullName,PSIsContainer | Format-List | Out-File -Append -Width 240 -Encoding UTF8 $report
        if ($root -like '*Users') {
            Get-ChildItem -LiteralPath $root -Force | Where-Object { $_.PSIsContainer } | ForEach-Object {
                $candidate = Join-Path $_.FullName 'Documents\SambaPOS4'
                if (Test-Path -LiteralPath $candidate) { "SambaPOS folder: $candidate" | Out-File -Append -Encoding UTF8 $report }
            }
        }
    }
}
if ($SqlInstance) {
    try {
        $connection = Open-MigrationSql $SqlInstance
        try {
            "`r`n[SQL Server: $SqlInstance]" | Out-File -Append -Encoding UTF8 $report
            (Invoke-MigrationSql $connection 'SELECT @@VERSION AS Version').Rows | Format-List | Out-File -Append -Width 240 -Encoding UTF8 $report
            (Invoke-MigrationSql $connection 'SELECT name, state_desc FROM sys.databases').Rows | Format-List | Out-File -Append -Width 240 -Encoding UTF8 $report
        } finally { $connection.Dispose() }
    } catch { $warnings += "SQL inspection unavailable: $($_.Exception.Message)" }
}
$warnings += 'Windows 11 eligibility is NOT determined: confirm supported CPU, TPM 2.0, UEFI/Secure Boot capability and drivers manually.'
$warnings += 'In SambaPOS record exact version, title suffix (SQ/CE/TX), server/database or file path, terminal name and printer mappings. Do not share passwords.'
"`r`n[Warnings and manual checks]" | Out-File -Append -Encoding UTF8 $report
$warnings | Out-File -Append -Width 240 -Encoding UTF8 $report
Write-Host "Inspection saved: $report"
