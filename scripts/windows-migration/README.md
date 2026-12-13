# Windows migration / SambaPOS 4

Prepare over several visits. Keep SambaPOS 4 as the production POS after Windows is replaced; train staff on the new app separately. These scripts do not install Windows or change the current SambaPOS configuration.

```text
Old PC -> inspection -> file batches + database backups -> external copy
                                                        |
                                                        v
New/test PC <- install same SambaPOS 4 <- restore rehearsal
                                                        |
Closed shop -> final files + database + system image -> verify
                                                        |
Windows install -> drivers -> SambaPOS 4 -> restore -> shop checks
```

## Before the first visit

Copy this entire folder to `C:\MigrationKit` on the old PC. Do not install this Next.js repository on Windows 7. Open **Windows PowerShell as Administrator**. Scripts target PowerShell 2.0 and .NET 3.5; no downloads or third-party modules are required. Do not run all stages at once.

Examples assume `E:` is an external NTFS disk on a different physical device. Replace drive letters and paths with the actual ones. A second partition on the old disk is not a backup. Keep a second verified copy off the PC before reinstalling. Backup folders contain private shop/customer data and may contain saved application credentials; keep them out of Git and public uploads. These scripts do not extract passwords or license keys.

## Visit 1: inspect only

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File C:\MigrationKit\01-inspect.ps1
```

Connect through AnyDesk and run the command on the Windows 7 PC. It creates one `Shop-PC-Inspection-<timestamp>.txt` on that Windows user's Desktop, including redirected Desktops. Retrieve it through AnyDesk file transfer or open it in Notepad and copy its contents. If elevation uses another Windows account, check that account's Desktop. No external drive is needed for inspection.

The report includes hardware, disk/partition, installed software, device, printer, network and SQL service inventories, followed by warnings and manual checks. No applications are installed, stopped or reconfigured. Registry software inventory covers machine installations and the current user, not every user's software. Folder hints are not an exhaustive search.

In SambaPOS, record the exact version and title suffix: `SQ` = SQL Server, `CE` = SQL Compact `.sdf`, `TX` = text mode. In Management > Local Settings, record the server/database name or file path privately. An empty connection setting can mean the default `Documents\SambaPOS4\SambaPOS4.sdf`. Check every Windows user that runs the shop, redirected Documents, custom folders and other drives. Do not post connection strings or passwords here. If the database is on another PC, back it up on that host; reinstalling this terminal does not migrate that server.

Record terminal names, printer names/ports, kitchen routing, cash drawer, receipt layout, display scaling, language, fonts, regional formats, shares, static IPs, remote-access setup and other business software. Save screenshots privately. Confirm who has the Windows, SQL and remote-access logins; do not reset them as part of inspection.

If SQL uses Windows authentication and you know its instance, optionally inspect it:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File C:\MigrationKit\01-inspect.ps1 -SqlInstance '.\SQLEXPRESS'
```

Share the hardware text reports and SambaPOS version/mode for the OS decision. Review network/device identifiers before sharing. CPU support, UEFI/Secure Boot capability and TPM must be confirmed separately; these scripts do not declare Windows 11 eligibility. Missing TPM output on Windows 7 is inconclusive. Windows 10 normal support ended October 14, 2025; check the applicable commercial ESU/licensing route before choosing it for the shop.

## Visits 2 onward: copy one batch at a time

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File C:\MigrationKit\02-backup-files.ps1 -Source C:\Users\Cashier\Documents -BackupRoot E:\ShopMigration -Label cashier-documents
powershell -NoProfile -ExecutionPolicy Bypass -File C:\MigrationKit\02-backup-files.ps1 -Source C:\Users\Cashier\Desktop -BackupRoot E:\ShopMigration -Label cashier-desktop
```

Each run makes a new dated folder, copy log and SHA-256 manifest. Nothing is pruned or mirrored. Reruns create full independent batches, so budget disk space. Split large archives into smaller source folders across visits. Live documents can change during copying; these batches are provisional until the final closed-shop pass.

Use inspection to make a written coverage list: every user's Desktop, Documents, Downloads, Pictures, AppData, Public files, ProgramData, SambaPOS install folder, custom image/template/backup folders, business files on every drive, installers and existing backups. Include the new app's data if present, using its own consistent database backup. Do not rely on a folder name to find every database. Record missing or inaccessible folders and resolve copy failures. Junctions are skipped to avoid loops, so copy their actual targets separately. EFS-encrypted files need a tested certificate/private-key recovery plan before reinstalling.

For SambaPOS CE/TX and settings, close SambaPOS on **all terminals**, keep it closed through the copy, and back up the complete active data folder plus installation/configuration/resource folders. `-SambaClosed` checks local processes only; it cannot check other terminals.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File C:\MigrationKit\02-backup-files.ps1 -Source C:\Users\Cashier\Documents\SambaPOS4 -BackupRoot E:\ShopMigration -Label samba-data -SambaClosed
```

Program Files archives preserve custom files; copying installed program folders does not reinstall programs. File copies omit ACLs/ownership, junctions and OS recovery state. The separate system image covers rollback of the old machine.

## Each database visit: SQL Server branch only

Run on the **SQL host** with an authorized Windows account that has SQL backup permissions. Both SQL Server's service account and your Windows user need access to `SqlBackupDirectory`; SQL writes the file there first. Use its existing backup directory, not a guessed folder. The external destination needs access only for your user. No `sqlcmd` installation is needed.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File C:\MigrationKit\03-backup-sql.ps1 -SqlInstance '.\SQLEXPRESS' -Database SambaPOS4 -SqlBackupDirectory 'C:\SQLBackups' -BackupRoot E:\ShopMigration
```

Replace both instance and database with the recorded values. This takes a full `COPY_ONLY` backup with checksums and runs `RESTORE VERIFYONLY`, then archives and hashes the `.bak`. It leaves the server's temporary `.bak` in place; manage those files manually after verifying off-device copies. Do not copy live `.mdf`/`.ldf` files as your database backup. Earlier SQL backups may run during service; the final one must be after every terminal stops trading. SQL authentication-only installations need an authorized login through SSMS/SambaPOS's backup module; do not change authentication or put passwords in scripts. Archive that module's backup separately and rehearse its restore through the same module.

## Before reinstalling: rehearse restoration

Use a spare PC or isolated VM, with the intended Windows version, the **same SambaPOS 4 version** and required runtimes/drivers. Save the original installer and dependent installers offline. Do not upgrade to SambaPOS 5. For SQL, select a SQL version compatible with both the target OS and SambaPOS 4, at least as new as the source engine. Compatibility must be proved in rehearsal; a successful SQL restore alone is insufficient.

Verify each chosen run, including the second off-device copy:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File C:\MigrationKit\04-verify.ps1 -RunFolder E:\ShopMigration\files-samba-data-REPLACE
powershell -NoProfile -ExecutionPolicy Bypass -File C:\MigrationKit\05-restore-files.ps1 -RunFolder E:\ShopMigration\files-samba-data-REPLACE -Destination C:\RestoredSambaData
```

File restore requires a new destination and hashes the restored payload. Install programs normally. Move only the needed resources/settings into the new installation; do not overwrite the new Windows profile, registry or Program Files tree wholesale. CE/TX: with SambaPOS closed, restore the whole data folder, configure the recorded data path and confirm the existing data opens. Do not accept a newly generated empty/demo database as a successful restore.

For a SQL archive produced by stage 03, run this on the **destination SQL host**. SQL's service account must be able to read the selected `.bak` and write to its existing data directory:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File C:\MigrationKit\06-restore-sql.ps1 -RunFolder E:\ShopMigration\sql-REPLACE -SqlInstance '.\SQLEXPRESS' -NewDatabase SambaPOS4_Rehearsal -SqlDataDirectory 'C:\SQLData'
```

Restore refuses an existing database, moves data/log files to new unique names and runs `DBCC CHECKDB`. A failure may leave a partially restored database; investigate it and use a new name for a retry. It does not recreate server logins, permissions or linked services. Provision the authorized SambaPOS login separately and set SambaPOS's local connection to this restored database. Restore rehearsal must be isolated from production printers, payment devices and other terminals.

Test staff login, menu/prices/modifiers, tables, open tickets, accounts/balances, latest sales, work periods, historical reports, kitchen/receipt printing and drawer. Compare totals and latest transaction timestamps against the old PC. Rehearsal transactions must never become the final production data. Record which backup, Windows/SQL versions, installers and steps passed.

## Final closed-shop visit: freeze and recovery image

Arrange someone onsite. Remote access will disconnect during the Windows installation; prepare LAN/storage/printer drivers, remote-access installer, legitimate Windows installation media/license and recovery media offline. Check every volume against the coverage list. Keep the original disk untouched as rollback if replacing it with an SSD is possible.

1. Stop trading on every terminal. Record closing totals, open tickets and the last transaction. Keep SambaPOS closed until the migration finishes.
2. Repeat the SambaPOS data/configuration/resource batches and database backup. Refresh all other changed business files. Mark the exact final run folders in an off-device note. Earlier dated backups are history, not the final state.
3. Verify the final runs and second external copy. Retain the tested earlier backup too.
4. Create a whole-machine recovery image with all business-data volumes included, in addition to critical Windows volumes:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File C:\MigrationKit\07-system-image.ps1 -BackupDrive E: -IncludeVolumes C:,D:
```

Replace `C:,D:` with the actual source volumes. The script asks you to check the external target is on a different physical disk, then uses `wbadmin` with its confirmation enabled. Windows 7 edition/storage limitations can prevent imaging. If unavailable, use Windows Backup's supported system-image workflow or a trusted offline imaging tool and test recovery. Do not treat a failed image as a completed backup. Do not format the external drive to make this script work.

5. Boot recovery media onsite and confirm it sees the image and required disks; ideally test image recovery to a spare disk. An image enumeration alone does not prove recovery works. Keep the whole `WindowsImageBackup` structure, not individual files.
6. Proceed only when file coverage is complete, final database backups verify, the SambaPOS rehearsal passes and the recovery path is usable. Windows installation/partition deletion is deliberately manual. Disconnect backup disks before selecting the install disk.

## After Windows installation

Install offline network/storage/printer drivers, updates and remote access, then the exact rehearsed SambaPOS 4 stack. Verify final backups again. Repeat stages 05/06 using **final** runs and a fresh production database name, then configure SambaPOS to use it. Recreate required SQL permissions, printer names/ports, network shares, terminal names and resource paths using the inventory. Don't reapply every old driver or registry setting blindly.

Repeat the operational checks with the shop, compare closing totals and the final transaction, then test the receipt/kitchen printer and drawer onsite. If it fails, stop trading and recover using the retained old disk/image rather than improvising against the only copy of the data. Keep archives until the shop has signed off and completed a normal trading cycle. Establish fresh routine SambaPOS backups; this kit is a migration workflow, not a scheduled backup service.

## References

Validation: `test-files.ps1` exercises synthetic file backup/restore, Lao filenames, hidden files, a user's `manifest.csv`, overwrite/overlap refusal and missing/corrupt files. SQL, imaging and actual Windows 7 execution require the device/rehearsal environment; they have not been exercised on the shop PC.

- [SambaPOS 4 database modes and configuration](https://forum.sambapos.com/t/sambapos-database-configuration/356)
- [SambaPOS 4 database backup module](https://forum.sambapos.com/t/how-to-use-database-backup-module/850)
- [SQL copy-only backups](https://learn.microsoft.com/en-us/sql/relational-databases/backup-restore/copy-only-backups-sql-server)
- [SQL restore version restrictions](https://learn.microsoft.com/en-us/troubleshoot/sql/database-engine/backup-restore/backup-restore-operations)
- [VERIFYONLY limitations](https://learn.microsoft.com/en-us/sql/t-sql/statements/restore-statements-verifyonly-transact-sql)
- [wbadmin parameters](https://learn.microsoft.com/en-us/windows-server/administration/windows-commands/wbadmin-start-backup)
- [Windows 11 requirements and Windows 10 support](https://www.microsoft.com/en-us/windows/windows-11-specifications)
