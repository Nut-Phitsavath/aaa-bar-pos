# Windows migration / SambaPOS 4

Keep SambaPOS 4 in production after replacing Windows. Train staff on the new app separately.

> **Handoff for Claude Code**
>
> - **Start at [step 1](#1-inspect-via-anydesk).** On a newer Windows PC (PowerShell 5.1): the inspection script produced one text report, `test-files.ps1` and `test-sql.ps1` (SQL Server 2012 LocalDB) passed. Windows 7 / PowerShell 2.0 execution, the shop's SQL version and system image recovery still need verification.
> - **Use the shop's results to plan the next AnyDesk visit.** Get the Desktop report and exact SambaPOS 4 version and mode (`SQ`, `CE`, or `TX`). Then confirm the target Windows version, active database location, and off-device backup paths. Use those details to tailor the commands below. Keep reports, credentials, and shop backups out of Git.
> - **Before reinstalling**, rehearse the restore with the same SambaPOS 4 version. Take fresh backups after trading stops, verify both copies, check the recovery image, and arrange someone onsite for Windows setup.

```text
AnyDesk visits     Inspect -> Copy batches -> Back up SambaPOS
                                                    |
                                                    v
Spare PC / VM                                Rehearse restore
                                                    |
                                                    v
Closed shop        Final backup + image -> Verify -> Install Windows
                                                            |
                                                            v
Reopen            Check sales + printers <- Restore SambaPOS 4
```

| When | Where | Done when |
| --- | --- | --- |
| [1. Inspect](#1-inspect-via-anydesk) | Windows 7 PC via AnyDesk | Desktop report retrieved and SambaPOS version and mode recorded |
| [2. Back up in batches](#2-back-up-in-batches) | Old PC and SQL host, if separate | Files and database copied off the PC |
| [3. Rehearse](#3-rehearse-the-restore) | Spare PC or isolated VM | Existing data opens in SambaPOS 4 and shop checks pass |
| [4. Final backup and image](#4-final-backup-and-image) | Closed shop, with someone onsite | Final backups verified and recovery media sees the image |
| [5. Restore and reopen](#5-restore-and-reopen) | Reinstalled PC | Final sales match and shop hardware works |

## 1. Inspect via AnyDesk

1. On your computer, open `aaa-bar-pos\scripts\windows-migration` in your checkout.
2. On the Windows 7 PC, create `C:\MigrationKit`. Use AnyDesk to copy the **contents** of `windows-migration` directly into `C:\MigrationKit`. Check that `C:\MigrationKit\01-inspect.ps1` and `C:\MigrationKit\common.ps1` are side by side.
3. On the Windows 7 PC, open **Windows PowerShell as Administrator** and run the command below. The scripts target PowerShell 2.0 and .NET 3.5.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File C:\MigrationKit\01-inspect.ps1
```

**Look on the Desktop for `Shop-PC-Inspection-<timestamp>.txt`.** Retrieve it via AnyDesk file transfer. If you elevated with another account, check that account's Desktop. You can do this while the shop is trading.

The report includes hardware, disk/partition, installed software, device, printer, network and SQL service inventories, followed by warnings and manual checks. No applications are installed, stopped or reconfigured. Registry software inventory covers machine installations and the current user, not every user's software. Folder hints are not an exhaustive search.

- [ ] Record the exact SambaPOS version and title suffix (`SQ`, `CE`, or `TX`).
- [ ] In **Management > Local Settings**, record the server and database name or active file path privately. An empty connection setting can mean `Documents\SambaPOS4\SambaPOS4.sdf`. Check redirected Documents, other shop accounts, and custom paths.
- [ ] Save terminal names, printer names and ports, kitchen routing, drawer and receipt settings, display and regional settings, network shares, static IPs, and AnyDesk setup. Confirm who has the Windows, SQL, and remote access logins.

<details>
<summary>Optional SQL inventory and Windows eligibility notes</summary>

If SQL uses Windows authentication and you know its instance, optionally inspect it:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File C:\MigrationKit\01-inspect.ps1 -SqlInstance '.\SQLEXPRESS'
```

Share the text report and SambaPOS version and mode for the OS decision. Review network and device identifiers before sharing. Confirm CPU support, UEFI/Secure Boot, and TPM separately. Missing TPM output on Windows 7 is inconclusive. Windows 10 normal support ended October 14, 2025. Check commercial ESU eligibility if considering Windows 10.

</details>

## 2. Back up in batches

Examples use `E:` for an external NTFS drive on a separate physical disk. Substitute your actual paths. Keep a second verified copy off the PC. Backup folders may contain customer data and saved credentials, so keep them private.

| SambaPOS suffix | Database | Backup to take | Restore with |
| --- | --- | --- | --- |
| `SQ` | SQL Server | [SQL backup](#sql-server-sq) on the database host | `06-restore-sql.ps1` |
| `CE` | SQL Compact | [File backup](#file-batches) of the active `.sdf` folder with SambaPOS closed | `05-restore-files.ps1` |
| `TX` | Text mode | [File backup](#file-batches) of the active data folder with SambaPOS closed | `05-restore-files.ps1` |

### File batches

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File C:\MigrationKit\02-backup-files.ps1 -Source C:\Users\Cashier\Documents -BackupRoot E:\ShopMigration -Label cashier-documents
powershell -NoProfile -ExecutionPolicy Bypass -File C:\MigrationKit\02-backup-files.ps1 -Source C:\Users\Cashier\Desktop -BackupRoot E:\ShopMigration -Label cashier-desktop
```

Each run makes a new dated folder, copy log and SHA-256 manifest. Nothing is pruned or mirrored. Reruns create full independent batches, so budget disk space. Split large archives into smaller source folders across visits. Live documents can change during copying; these batches are provisional until the final closed-shop pass.

**If the script warns `INCOMPLETE` (exit code 2)**, the batch is still sealed and verifiable, but some items are not in it: locked files (not copied) or paths over 260 characters (copied, not verified). `INCOMPLETE.txt` in the run folder lists them. Close the program holding them and run the batch again, or copy those items by hand and keep the list with the backup. An empty or wrong source folder stops with `Nothing was copied`.

- [ ] Each user's Desktop, Documents, Downloads, Pictures and AppData.
- [ ] Public files, ProgramData and business files on every drive. Copy junction targets separately.
- [ ] SambaPOS installation, settings, images, templates, data and existing backups.
- [ ] App and driver installers. Include the new app's data if present, using its own database backup.
- [ ] Review copy logs and resolve missing or inaccessible files. For EFS-encrypted files, test recovery with the certificate and private key.

For SambaPOS CE/TX and settings, close SambaPOS on **all terminals**, keep it closed through the copy, and back up the complete active data folder plus installation/configuration/resource folders. `-SambaClosed` checks local processes only; it cannot check other terminals.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File C:\MigrationKit\02-backup-files.ps1 -Source C:\Users\Cashier\Documents\SambaPOS4 -BackupRoot E:\ShopMigration -Label samba-data -SambaClosed
```

Program Files archives preserve custom files; copying installed program folders does not reinstall programs. File copies omit ACLs/ownership, junctions and OS recovery state. The separate system image covers rollback of the old machine.

### SQL Server (SQ)

Run on the **SQL host** with an authorized Windows account that has SQL backup permissions. Both SQL Server's service account and your Windows user need access to `SqlBackupDirectory`; SQL writes the file there first. Use its existing backup directory, not a guessed folder. The external destination needs access only for your user. No `sqlcmd` installation is needed.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File C:\MigrationKit\03-backup-sql.ps1 -SqlInstance '.\SQLEXPRESS' -Database SambaPOS4 -SqlBackupDirectory 'C:\SQLBackups' -BackupRoot E:\ShopMigration
```

Replace both instance and database with the recorded values. This takes a full `COPY_ONLY` backup with checksums and runs `RESTORE VERIFYONLY`, then archives and hashes the `.bak`. It leaves the server's temporary `.bak` in place; manage those files manually after verifying off-device copies. Do not copy live `.mdf`/`.ldf` files as your database backup. Earlier SQL backups may run during service; the final one must be after every terminal stops trading. SQL authentication-only installations need an authorized login through SSMS/SambaPOS's backup module; do not change authentication or put passwords in scripts. Archive that module's backup separately and rehearse its restore through the same module.

## 3. Rehearse the restore

Use a spare PC or isolated VM, with the intended Windows version, the **same SambaPOS 4 version** and required runtimes/drivers. Save the original installer and dependent installers offline. Do not upgrade to SambaPOS 5. For SQL, select a SQL version compatible with both the target OS and SambaPOS 4, at least as new as the source engine. Compatibility must be proved in rehearsal; a successful SQL restore alone is insufficient.

Verify each chosen run, including the second off-device copy:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File C:\MigrationKit\04-verify.ps1 -RunFolder E:\ShopMigration\files-samba-data-REPLACE
powershell -NoProfile -ExecutionPolicy Bypass -File C:\MigrationKit\05-restore-files.ps1 -RunFolder E:\ShopMigration\files-samba-data-REPLACE -Destination C:\RestoredSambaData
```

File restore requires a new destination and hashes the restored payload. It refuses an `INCOMPLETE` batch unless you add `-AllowIncomplete`; SQL restore always refuses one. Install programs normally. Move only the needed resources/settings into the new installation; do not overwrite the new Windows profile, registry or Program Files tree wholesale. CE/TX: with SambaPOS closed, restore the whole data folder, configure the recorded data path and confirm the existing data opens. Do not accept a newly generated empty/demo database as a successful restore.

For a SQL archive produced by stage 03, run this on the **destination SQL host**. SQL's service account must be able to read the selected `.bak` and write to its existing data directory:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File C:\MigrationKit\06-restore-sql.ps1 -RunFolder E:\ShopMigration\sql-REPLACE -SqlInstance '.\SQLEXPRESS' -NewDatabase SambaPOS4_Rehearsal -SqlDataDirectory 'C:\SQLData'
```

Restore refuses an existing database, moves data/log files to new unique names and runs `DBCC CHECKDB`. A failure may leave a partially restored database; investigate it and use a new name for a retry. It does not recreate server logins, permissions or linked services. Provision the authorized SambaPOS login separately and set SambaPOS's local connection to this restored database. Restore rehearsal must be isolated from production printers, payment devices and other terminals.

Use this checklist in rehearsal and again after restoring the final backup.

- [ ] Staff logins, menus, prices, modifiers, and tables.
- [ ] Open tickets, accounts and balances, work periods, and historical reports.
- [ ] Sales totals and latest transaction timestamps match the old PC.
- [ ] Receipt and kitchen printing and cash drawer work. Use test hardware during rehearsal.

Record the backup, Windows and SQL versions, installers, and checks that passed. Use fresh production data at cutover.

## 4. Final backup and image

> **Arrange someone onsite.** AnyDesk disconnects during Windows setup. Have Windows and recovery media, the Windows license, LAN/storage/printer drivers, and the AnyDesk installer available offline. If installing onto a replacement SSD, keep the old disk intact for rollback.

1. Stop trading on every terminal. Record closing totals, open tickets and the last transaction. Keep SambaPOS closed until the migration finishes.
2. Repeat the SambaPOS data/configuration/resource batches and database backup. Refresh all other changed business files. Mark the exact final run folders in an off-device note. Earlier dated backups are history, not the final state.
3. Verify the final runs and second external copy. Retain the tested earlier backup too.
4. Create a recovery image of all business data volumes and critical Windows volumes.

   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File C:\MigrationKit\07-system-image.ps1 -BackupDrive E: -IncludeVolumes C:,D:
   ```

   Replace `C:,D:` with the actual source volumes. Confirm the target is on a separate physical disk. If `wbadmin` imaging is unavailable, use Windows Backup or a trusted offline imaging tool and test recovery.

5. Boot recovery media onsite and confirm it sees the image and required disks; ideally test image recovery to a spare disk. An image enumeration alone does not prove recovery works. Keep the whole `WindowsImageBackup` structure, not individual files.
6. Proceed only when file coverage is complete, final database backups verify, the SambaPOS rehearsal passes and the recovery path is usable. Windows installation/partition deletion is deliberately manual. Disconnect backup disks before selecting the install disk.

## 5. Restore and reopen

Install offline network/storage/printer drivers, updates and remote access, then the exact rehearsed SambaPOS 4 stack. Verify final backups again. Repeat stages 05/06 using **final** runs and a fresh production database name, then configure SambaPOS to use it. Recreate required SQL permissions, printer names/ports, network shares, terminal names and resource paths using the inventory. Don't reapply every old driver or registry setting blindly.

Repeat the operational checks with the shop, compare closing totals and the final transaction, then test the receipt/kitchen printer and drawer onsite. If it fails, stop trading and recover using the retained old disk/image rather than improvising against the only copy of the data. Keep archives until the shop has signed off and completed a normal trading cycle. Establish fresh routine SambaPOS backups; this kit is a migration workflow, not a scheduled backup service.

## References

Validation: `test-files.ps1` exercises synthetic file backup/restore, Lao filenames, hidden files, a user's `manifest.csv`, overwrite/overlap refusal, missing/corrupt files, a locked file, a path over 260 characters and an empty source. `test-sql.ps1` runs backup, verify, restore, `CHECKDB`, Lao text and overwrite refusal against SQL Server LocalDB, and skips when LocalDB is absent. Imaging and actual Windows 7 / PowerShell 2.0 execution require the device or a Windows 7 VM; they have not been exercised on the shop PC.

- [SambaPOS 4 database modes and configuration](https://forum.sambapos.com/t/sambapos-database-configuration/356)
- [SambaPOS 4 database backup module](https://forum.sambapos.com/t/how-to-use-database-backup-module/850)
- [SQL copy-only backups](https://learn.microsoft.com/en-us/sql/relational-databases/backup-restore/copy-only-backups-sql-server)
- [SQL restore version restrictions](https://learn.microsoft.com/en-us/troubleshoot/sql/database-engine/backup-restore/backup-restore-operations)
- [VERIFYONLY limitations](https://learn.microsoft.com/en-us/sql/t-sql/statements/restore-statements-verifyonly-transact-sql)
- [wbadmin parameters](https://learn.microsoft.com/en-us/windows-server/administration/windows-commands/wbadmin-start-backup)
- [Windows 11 requirements and Windows 10 support](https://www.microsoft.com/en-us/windows/windows-11-specifications)
