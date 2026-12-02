# =============================================================
# update-shop.ps1 - update the shop's POS from GitHub (git installs)
#
# Run it with UPDATE-SHOP.bat. It downloads, builds, migrates, checks and
# restarts. If a step fails before the new POS opens, the old one comes back.
#
# How it stays safe:
#   - Migrations NEVER run on the live database. They run on a copy, the copy
#     is checked, the new build is started against it, and only then does it
#     replace the live file, in one step. A migration cannot half-apply.
#   - The old build and node_modules are moved aside, not deleted, so going
#     back needs no internet.
#   - journal.json records how far it got. After a power cut, the next
#     run-pos.bat or UPDATE-SHOP.bat puts things right first.
#   - Once the new POS may have taken sales, the old database is never put
#     back over it.
#   - The shop's photos, .env and database always win over what is in git.
#
# Its working files are in <POS folder>-update, next to the POS folder:
# inside it, the Next.js build would scan them.
#
# Keep this file plain ASCII: Windows PowerShell 5.1 misreads anything else.
# =============================================================

param(
    [string] $Root,
    [switch] $Recover,     # only repair an interrupted update (run-pos.bat)
    [switch] $Relaunched   # already running the newest copy of this script
)

$ErrorActionPreference = "Stop"
if (-not $Root) { $Root = Join-Path $PSScriptRoot ".." }
$Root    = [IO.Path]::GetFullPath($Root).TrimEnd('\')
$StateDir   = "$Root-update"
$Runner  = Join-Path $StateDir "runner"
$Old     = Join-Path $StateDir "old"
$Work    = Join-Path $StateDir "work"
$Journal = Join-Path $StateDir "journal.json"
$Helper  = Join-Path $Runner "update-db.js"
$Prisma  = Join-Path $Root "node_modules\prisma\build\index.js"
$Branch  = "main"
$Port    = if ($env:PORT) { [int]$env:PORT } else { 3000 }
$Stamp   = Get-Date -Format "yyyy-MM-dd_HHmmss"
$Parts   = @("node_modules", ".next")
$CatchUp = "20261021120000_catch_up_with_db_push"
$script:Lock = $null
$script:J = $null
$script:Live = $null

# --- small helpers -------------------------------------------------------

function Say($text, $color = "Gray") { Write-Host $text -ForegroundColor $color }
function Step($text) { Write-Host ""; Write-Host "== $text" -ForegroundColor Cyan }
function Warn($text) { Write-Host "WARNING: $text" -ForegroundColor Yellow }

function Ask($question) {
    Write-Host ""
    return ((Read-Host "$question  Type Y for yes, or just Enter for no") -match '^\s*y(es)?\s*$')
}

# "git.exe", not "git": PowerShell would pick the function below, forever.
# Native tools write progress to stderr, which PowerShell 5.1 turns into a
# crash under "Stop". Only the exit code decides. Output goes to the log too.
function Invoke-Tool([string] $exe, [string[]] $arguments, [switch] $Quiet) {
    $ErrorActionPreference = "Continue"
    Push-Location $Root
    try {
        $lines = New-Object System.Collections.Generic.List[string]
        & $exe @arguments 2>&1 | ForEach-Object {
            $line = "$_"
            if ($line -eq "System.Management.Automation.RemoteException") { $line = "" }   # a blank error line
            $lines.Add($line)
            if (-not $Quiet) { Write-Host "   $line" }
        }
        return @{ Code = $LASTEXITCODE; Lines = $lines.ToArray(); Text = ($lines -join "`n") }
    } finally { Pop-Location }
}

function Git([string[]] $arguments, [switch] $AllowFail) {
    $r = Invoke-Tool "git.exe" (@("-c", "core.quotepath=false", "-c", "core.longpaths=true", "-c", "http.lowSpeedLimit=1000", "-c", "http.lowSpeedTime=60") + $arguments) -Quiet
    if ($r.Code -ne 0 -and -not $AllowFail) { throw "git $($arguments[0]) failed:`n$($r.Text)" }
    return $r
}

function With-Database([string] $file, [scriptblock] $action) {
    $before = $env:DATABASE_URL
    $env:DATABASE_URL = "file:" + $file.Replace('\', '/')
    try { & $action } finally { $env:DATABASE_URL = $before }
}

function Run-Prisma([string] $file, [string[]] $arguments, [switch] $Quiet) {
    With-Database $file { Invoke-Tool "node" (@($Prisma) + $arguments) -Quiet:$Quiet }
}

function Db([string] $command, [string] $file, [string] $other) {
    $out = Join-Path $Work "result.json"
    if (Test-Path -LiteralPath $out) { Remove-Item -LiteralPath $out -Force }
    $arguments = @($Helper, $command, $Root, $out, $file)
    if ($other) { $arguments += $other }
    $r = Invoke-Tool "node" $arguments -Quiet
    if ($r.Code -ne 0) { throw "Database check '$command' failed on ${file}:`n$($r.Text)" }
    return (Get-Content -LiteralPath $out -Raw -Encoding UTF8 | ConvertFrom-Json)
}

# Antivirus and indexing hold files for a moment, so try a few times.
function Retry([string] $what, [scriptblock] $action) {
    for ($i = 1; ; $i++) {
        try { & $action; return }
        catch {
            if ($i -ge 10) { throw "$what failed: $($_.Exception.Message)" }
            Start-Sleep -Seconds 1
        }
    }
}

# Directory.Move is a rename: all or nothing. Move-Item can fall back to a copy.
function Move-Folder($from, $to) {
    Retry "Moving $from (is it open in another program?)" { [IO.Directory]::Move($from, $to) }
}

function Remove-Folder($path) {
    if (-not (Test-Path -LiteralPath $path)) { return }
    Retry "Deleting $path" {
        # Windows' rd removes a junction without following it. PowerShell 5.1 may not.
        cmd /c "rd /s /q `"$path`"" | Out-Null
        if (Test-Path -LiteralPath $path) { throw "some files are still in use" }
    }
}

function Copy-Tree($from, $to) {
    & robocopy $from $to /E /R:3 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "Copying $from to $to failed (robocopy code $LASTEXITCODE)." }
}

function Save-Journal {
    $temp = "$Journal.tmp"
    [IO.File]::WriteAllText($temp, ($script:J | ConvertTo-Json))
    if (Test-Path -LiteralPath $Journal) { [IO.File]::Replace($temp, $Journal, [NullString]::Value) }
    else { [IO.File]::Move($temp, $Journal) }
}

function Set-Phase($phase) { $script:J.phase = $phase; Save-Journal }

function Remove-Journal {
    Retry "Closing the update record" { if (Test-Path -LiteralPath $Journal) { Remove-Item -LiteralPath $Journal -Force } }
    $script:J = $null
}

# Puts $source in place of the live database in one step. The caller has run
# "settle" on the live file: a leftover -wal would corrupt its replacement.
function Swap-Database($source) {
    foreach ($side in @("-wal", "-journal")) {
        $f = "$($script:Live)$side"
        if ((Test-Path -LiteralPath $f) -and (Get-Item -LiteralPath $f).Length -gt 0) { throw "The database still has unsaved changes ($f)." }
    }
    $incoming = "$($script:Live).incoming"
    Retry "Copying the database" { Copy-Item -LiteralPath $source -Destination $incoming -Force }
    if ((Get-FileHash -LiteralPath $source).Hash -ne (Get-FileHash -LiteralPath $incoming).Hash) { throw "The database copy does not match its source. Check the disk." }
    foreach ($side in @("-wal", "-shm")) {
        if (Test-Path -LiteralPath "$($script:Live)$side") { Remove-Item -LiteralPath "$($script:Live)$side" -Force }
    }
    Retry "Switching the database" {
        if (Test-Path -LiteralPath $script:Live) { [IO.File]::Replace($incoming, $script:Live, [NullString]::Value) }
        else { [IO.File]::Move($incoming, $script:Live) }
    }
}

# --- the POS server ------------------------------------------------------

function Get-Url($url) {
    try {
        $request = [Net.WebRequest]::Create($url)
        $request.Proxy = $null       # a system proxy must not answer for localhost
        $request.Timeout = 8000
        $response = $request.GetResponse()
        $reader = New-Object IO.StreamReader($response.GetResponseStream())
        $body = $reader.ReadToEnd()
        $response.Close()
        return @{ Ok = ([int]$response.StatusCode -eq 200); Body = $body }
    } catch { return @{ Ok = $false; Body = $_.Exception.Message } }
}

# The PIN page proves the build works. The staff list is read from the database.
function Test-Pos($port) {
    if (-not (Get-Url "http://127.0.0.1:$port/pin-login").Ok) { return $false }
    if (-not (Get-Url "http://127.0.0.1:$port/api/settings").Ok) { return $false }
    $users = Get-Url "http://127.0.0.1:$port/api/auth/users"
    return ($users.Ok -and $users.Body -match '"users"')
}

function Wait-Pos($port, $seconds, $process) {
    $until = (Get-Date).AddSeconds($seconds)
    while ((Get-Date) -lt $until) {
        if (Test-Pos $port) { return $true }
        if ($process -and $process.HasExited) { return $false }
        Start-Sleep -Seconds 2
    }
    return $false
}

function Get-Listeners {
    return @(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue |
        Select-Object -ExpandProperty OwningProcess -Unique)
}

# What must be stopped. Throws, before anything is stopped, if the port
# belongs to something other than this POS.
function Get-PosProcesses {
    $all = @{}
    Get-CimInstance Win32_Process | ForEach-Object { $all[[int]$_.ProcessId] = $_ }

    # Never stop ourselves or the window we run in.
    $mine = @{}
    $p = $all[[int]$PID]
    while ($p -and -not $mine.ContainsKey([int]$p.ProcessId)) {
        $mine[[int]$p.ProcessId] = $true
        $p = $all[[int]$p.ParentProcessId]
    }

    $inRoot = [regex]::Escape("$Root\")
    $targets = @{}
    foreach ($owner in Get-Listeners) {
        $server = $all[[int]$owner]
        if (-not $server) { continue }
        if (-not $server.CommandLine) {
            throw "Port $Port is used by a program this window may not look at ($($server.Name)). Right-click UPDATE-SHOP.bat and choose 'Run as administrator'."
        }
        $chain = $server
        $ours = $false
        for ($i = 0; $chain -and $i -lt 6; $i++) {
            if ($chain.CommandLine -match $inRoot) { $ours = $true; break }
            $chain = $all[[int]$chain.ParentProcessId]
        }
        if ($server.Name -ne "node.exe" -or -not $ours) {
            throw "Port $Port is used by another program, not this POS folder:`n  $($server.Name) (process $owner): $($server.CommandLine)`nClose it, or run the update from the folder the shop's POS really runs from."
        }
        $targets[[int]$owner] = $true
    }
    # Anything else using this folder's packages (Prisma Studio, a dev server).
    foreach ($p in $all.Values) {
        if ($p.Name -eq "node.exe" -and $p.CommandLine -match $inRoot) { $targets[[int]$p.ProcessId] = $true }
    }

    # Include the npm and "POS Server" windows around it, or they stay open.
    $result = @{}
    foreach ($start in @($targets.Keys)) {
        if ($mine.ContainsKey($start)) { continue }
        $top = $all[$start]
        while ($true) {
            $parent = $all[[int]$top.ParentProcessId]
            if (-not $parent -or $mine.ContainsKey([int]$parent.ProcessId)) { break }
            $isWrapper = ($parent.Name -eq "node.exe" -and $parent.CommandLine -match 'npm-cli\.js|\\next\\dist\\') -or
                         ($parent.Name -eq "cmd.exe" -and $parent.CommandLine -match 'start-pos\.bat|next start')
            if (-not $isWrapper) { break }
            $top = $parent
        }
        $result[[int]$top.ProcessId] = $true
    }
    return @($result.Keys)
}

function Stop-Pos {
    foreach ($target in @(Get-PosProcesses)) {
        cmd /c "taskkill /PID $target /T /F >nul 2>&1"
    }
    for ($i = 0; $i -lt 10 -and @(Get-Listeners).Count; $i++) { Start-Sleep -Seconds 1 }
    Start-Sleep -Seconds 2
    if (@(Get-Listeners).Count) { throw "The POS will not stop, or something keeps restarting it. Close the POS Server window, or run this as administrator." }
}

function Start-Pos {
    if (Test-Pos $Port) { return $true }
    if ($env:SSH_CONNECTION) {
        # A normal child would close with the SSH session. This one does not.
        $line = "cmd.exe /c `"cd /d `"$Root`" && scripts\start-pos.bat`""
        $made = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $line; CurrentDirectory = $Root }
        if ($made.ReturnValue -ne 0) { return $false }
    } else {
        Start-Process -FilePath "cmd.exe" -ArgumentList '/c "title POS Server & scripts\start-pos.bat"' -WorkingDirectory $Root | Out-Null
    }
    return (Wait-Pos $Port 120)
}

# --- going back ----------------------------------------------------------

# Puts everything back as journal.json recorded it. Safe to repeat after
# another power cut. Returns $false if the new version has to stay, because
# its database has changed since the switch.
function Restore-Previous {
    $j = $script:J
    $script:Live = $j.live
    Stop-Pos

    if ($j.phase -eq "switching") {
        if ($j.dbChanged) {
            $now = (Db "print" $script:Live).fingerprint
            if ($now -eq $j.newPrint) {
                Say "Putting the old database back (nothing was recorded in the new one)..."
                Db "settle" $script:Live | Out-Null
                Swap-Database $j.oldDb
            } elseif ($now -ne $j.oldPrint) {
                Warn "The new database has already recorded something, so it stays, and so does the new version. No sales were removed."
                return $false
            }
        }
        Set-Phase "undoing-code"
    }

    if ($j.phase -eq "undoing-code" -or $j.phase -eq "changing-code") {
        Say "Putting the previous version back..."
        foreach ($part in $Parts) {
            $kept = Join-Path $Old $part
            $current = Join-Path $Root $part
            if (Test-Path -LiteralPath $kept) {
                Remove-Folder $current
                Move-Folder $kept $current
            } elseif (@($j.had) -notcontains $part) {
                Remove-Folder $current   # there was none before
            }
        }
        $gitLock = Join-Path $Root ".git\index.lock"
        if ((Test-Path -LiteralPath $gitLock) -and -not (Get-Process git -ErrorAction SilentlyContinue)) { Remove-Item -LiteralPath $gitLock -Force }
        Git @("reset", "--hard") | Out-Null
        if ($j.oldBranch) { Git @("checkout", "-f", "-B", $j.oldBranch, $j.oldCommit) | Out-Null }
        else { Git @("checkout", "-f", "--detach", $j.oldCommit) | Out-Null }
        Restore-ShopFiles $j.backup
        $saved = Join-Path $j.backup "local-files"
        if ($j.restoreLocal -and (Test-Path -LiteralPath $saved)) { Copy-Tree $saved $Root }
        # The previous version may be older than this script. Keep it runnable.
        foreach ($f in @(@("UPDATE-SHOP.bat", "UPDATE-SHOP.bat"), @("update-shop.ps1", "scripts\update-shop.ps1"), @("update-db.js", "scripts\update-db.js"))) {
            $kept = Join-Path $Runner $f[0]
            $wanted = Join-Path $Root $f[1]
            if ((Test-Path -LiteralPath $kept) -and -not (Test-Path -LiteralPath $wanted)) { Copy-Item -LiteralPath $kept -Destination $wanted }
        }
    }
    Remove-Journal
    Say "The previous version is back." "Green"
    return $true
}

function Restore-ShopFiles($backup) {
    $photos = Join-Path $backup "uploads"
    if (Test-Path -LiteralPath $photos) { Copy-Tree $photos (Join-Path $Root "public\uploads") }
    $envCopy = Join-Path $backup "env.txt"
    if (Test-Path -LiteralPath $envCopy) { Copy-Item -LiteralPath $envCopy -Destination (Join-Path $Root ".env") -Force }
}

# --- checks before anything changes --------------------------------------

function Read-EnvFile {
    $values = @{}
    foreach ($line in [IO.File]::ReadAllLines((Join-Path $Root ".env"))) {
        if ($line -match '^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$') {
            $name = $Matches[1]
            $value = $Matches[2]
            if ($value -match '^"([^"]*)"' -or $value -match "^'([^']*)'") { $value = $Matches[1] }
            else { $value = ($value -replace '\s+#.*$', '') }
            $values[$name] = $value
        }
    }
    return $values
}

function Test-Setup {
    foreach ($tool in @("git.exe", "node", "npm.cmd")) {
        if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
            throw "$tool is not installed, or this window cannot find it. Install Git from https://git-scm.com or Node.js 22 LTS from https://nodejs.org, open a new window and run this again."
        }
    }
    $node = (Invoke-Tool "node" @("-v") -Quiet).Text.Trim().TrimStart('v')
    if ([version]($node -replace '-.*$', '') -lt [version]"20.9.0") { throw "Node.js $node is too old. Install Node.js 22 LTS from https://nodejs.org and run this again." }

    if (-not (Test-Path -LiteralPath (Join-Path $Root ".git"))) {
        throw "$Root was not installed with git. If it came from the package, use the package's UPDATE-POS.bat."
    }
    $envFile = Join-Path $Root ".env"
    if (-not (Test-Path -LiteralPath $envFile)) {
        throw "The .env file is missing. If this is a new till, run: npm run setup. Otherwise copy env.txt from the newest backups folder that has one to $envFile."
    }
    $settings = Read-EnvFile
    $secret = if ($env:SESSION_SECRET) { $env:SESSION_SECRET } else { $settings["SESSION_SECRET"] }
    if (-not $secret -or $secret.Length -lt 32) { throw "SESSION_SECRET in .env is missing or too short, so nobody could sign in. On a till with sales, put back .env from a backup." }

    $url = if ($env:DATABASE_URL) { $env:DATABASE_URL } else { $settings["DATABASE_URL"] }
    if ($url -notmatch '^file:(.+)$') { throw "DATABASE_URL must point to a SQLite file (file:./dev.db)." }
    $file = ($Matches[1] -split '\?')[0]
    # Prisma reads a relative path from the folder schema.prisma is in.
    if (-not [IO.Path]::IsPathRooted($file)) { $file = Join-Path (Join-Path $Root "prisma") $file }
    $script:Live = [IO.Path]::GetFullPath($file)
    if (-not (Test-Path -LiteralPath $script:Live) -or (Get-Item -LiteralPath $script:Live).Length -eq 0) {
        throw "The database is missing or empty: $($script:Live)`nThis will NOT create a new one, because that would hide the missing sales. On a brand new till run: npm run setup. Otherwise find the real file, or the newest copy in $Root\backups."
    }

    foreach ($place in @($Root, (Split-Path $script:Live))) {
        $drive = New-Object IO.DriveInfo([IO.Path]::GetPathRoot($place))
        if ($drive.AvailableFreeSpace -lt 3GB) { throw "Drive $($drive.Name) has only $([math]::Round($drive.AvailableFreeSpace / 1GB, 1)) GB free. The update needs 3 GB. Empty the Recycle Bin or remove large files, then run this again." }
    }
    Get-PosProcesses | Out-Null
}

# Returns the commit to install, or $null to stop.
function Get-Target {
    for ($try = 1; $try -le 3; $try++) {
        Say "Downloading from GitHub (try $try of 3)..."
        $r = Git @("fetch", "origin", "+refs/heads/${Branch}:refs/remotes/origin/$Branch") -AllowFail
        if ($r.Code -eq 0) { return (Git @("rev-parse", "refs/remotes/origin/$Branch")).Text.Trim() }
        if ($try -lt 3) { Start-Sleep -Seconds 5 }
    }
    Say $r.Text "Yellow"
    Warn "Could not download. Check the internet first. If it mentions sign-in, permission or 'not found', sign in to GitHub on this computer again."
    if (Ask "Rebuild the version already on this computer instead? (Only useful if the POS will not start. It still needs internet unless npm has the packages saved.)") {
        return (Git @("rev-parse", "HEAD")).Text.Trim()
    }
    return $null
}

# If GitHub has a newer copy of this script, run that one. A fix to the
# updater would otherwise need the broken updater to install it.
function Start-NewerScript($target) {
    if ($Relaunched) { return $false }
    $next = Join-Path $StateDir "runner-new"
    Remove-Folder $next
    New-Item -ItemType Directory -Force -Path $next | Out-Null
    $differs = $false
    foreach ($name in @("update-shop.ps1", "update-db.js")) {
        $wanted = (Git @("rev-parse", "${target}:scripts/$name") -AllowFail)
        if ($wanted.Code -ne 0) { return $false }   # that version has no updater
        $file = Join-Path $next $name
        # Through cmd, which keeps the bytes as they are. PowerShell's > does not.
        cmd /c "git -C `"$Root`" show ${target}:scripts/$name > `"$file`""
        if ($LASTEXITCODE -ne 0) { throw "Could not read the new $name." }
        $new = [IO.File]::ReadAllText($file).Replace("`r", "")
        $have = [IO.File]::ReadAllText((Join-Path $Runner $name)).Replace("`r", "")
        if ($new -cne $have) { $differs = $true }
    }
    if (-not $differs) { return $false }
    $problems = $null
    [void][Management.Automation.Language.Parser]::ParseFile((Join-Path $next "update-shop.ps1"), [ref]$null, [ref]$problems)
    if ($problems) { Warn "The newer update script on GitHub is broken, so this one carries on."; return $false }
    Say "GitHub has a newer update script. Switching to it."
    foreach ($name in @("update-shop.ps1", "update-db.js")) { Copy-Item -LiteralPath (Join-Path $next $name) -Destination (Join-Path $Runner $name) -Force }
    return $true
}

# The commit the installed build was made from. HEAD can be newer, when someone
# ran "git pull" without building. Going back to HEAD would then pair the old
# build with migrations it has never seen. Git remembers what HEAD was when.
function Get-BuiltCommit($head) {
    $id = Join-Path $Root ".next\BUILD_ID"
    if (-not (Test-Path -LiteralPath $id)) { return $head }
    $when = (Get-Item -LiteralPath $id).LastWriteTime.ToString("yyyy-MM-dd HH:mm:ss", [Globalization.CultureInfo]::InvariantCulture)
    $r = Git @("rev-parse", "--verify", "--quiet", "HEAD@{$when}") -AllowFail
    $found = $r.Lines | Where-Object { $_ -match '^[0-9a-f]{40}$' } | Select-Object -Last 1
    if ($found) { return $found }
    return $head
}

# --- changing the code ---------------------------------------------------

# Copies aside every file that moving to $target would overwrite.
function Save-LocalFiles($target, $backup) {
    $saved = Join-Path $backup "local-files"
    $tracked = @{}
    (Git @("ls-files")).Lines | ForEach-Object { $tracked[$_] = $true }
    $list = @((Git @("diff", "--name-only", "HEAD")).Lines)
    foreach ($f in (Git @("ls-tree", "-r", "--name-only", $target)).Lines) {
        if (-not $tracked.ContainsKey($f) -and (Test-Path -LiteralPath (Join-Path $Root $f) -PathType Leaf)) { $list += $f }
    }
    $count = 0
    foreach ($f in ($list | Select-Object -Unique)) {
        if (-not $f -or $f -like "public/uploads/*") { continue }   # photos are kept separately
        $from = Join-Path $Root $f
        if (-not (Test-Path -LiteralPath $from -PathType Leaf)) { continue }
        $to = Join-Path $saved $f
        New-Item -ItemType Directory -Force -Path (Split-Path $to) | Out-Null
        Copy-Item -LiteralPath $from -Destination $to -Force
        Say "   saved your copy of $f"
        $count++
    }
    if ($count) { Warn "$count file(s) changed on this computer will be replaced by GitHub's. Your copies are in $saved" }
}

function Set-Code($target) {
    # Leftovers of an unfinished rebase or merge would block the checkout.
    Git @("rebase", "--quit") -AllowFail | Out-Null
    Git @("am", "--quit") -AllowFail | Out-Null

    # Commits made on this computer and never pushed stay on a branch.
    foreach ($ref in @("HEAD", "refs/heads/$Branch")) {
        if ((Git @("rev-parse", "--verify", "--quiet", $ref) -AllowFail).Code -ne 0) { continue }
        if ((Git @("merge-base", "--is-ancestor", $ref, $target) -AllowFail).Code -ne 0) {
            $name = "shop-backup/$Stamp-" + $(if ($ref -eq "HEAD") { "current" } else { $Branch })
            Git @("branch", $name, $ref) | Out-Null
            Warn "This computer has commits that are not in the new version. They are kept on the branch $name"
        }
    }
    Git @("reset", "--hard") | Out-Null
    Git @("checkout", "-f", "-B", $Branch, $target) | Out-Null
}

function Install-Packages {
    # Without --include=dev, a till with NODE_ENV=production skips the build tools.
    for ($try = 1; $try -le 3; $try++) {
        Say "Installing packages (try $try of 3)..."
        $r = Invoke-Tool "npm.cmd" @("ci", "--include=dev", "--prefer-offline", "--no-audit", "--no-fund")
        if ($r.Code -eq 0) { break }
        if ($try -eq 3) { throw "npm ci failed 3 times. Usually that is the internet or antivirus. The reason is above." }
        Start-Sleep -Seconds 10
    }
    $r = Run-Prisma (Join-Path $Work "build.db") @("generate")
    if ($r.Code -ne 0) { throw "prisma generate failed." }
}

# --- the database --------------------------------------------------------

function Get-MigrationNames {
    return @(Get-ChildItem -LiteralPath (Join-Path $Root "prisma\migrations") -Directory |
        Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName "migration.sql") } |
        Sort-Object Name | Select-Object -ExpandProperty Name)
}

# True when the database has exactly the tables and columns of the reference.
function Test-SameSchema($file, $reference) {
    $r = Run-Prisma $file @("migrate", "diff", "--from-url", ("file:" + $file.Replace('\', '/')), "--to-url", ("file:" + $reference.Replace('\', '/')), "--exit-code") -Quiet
    if ($r.Code -eq 0) { return $true }
    if ($r.Code -eq 2) { return $false }
    throw "Could not compare the databases:`n$($r.Text)"
}

# Builds a reference database one migration at a time, and returns how many
# migrations it takes to look like $file. More than one number can match,
# because some migrations only change data.
function Find-Matches($file, $names, $from, $to) {
    $dir = Join-Path $Work "reference"
    Remove-Folder $dir
    New-Item -ItemType Directory -Force -Path (Join-Path $dir "migrations") | Out-Null
    Copy-Item -LiteralPath (Join-Path $Root "prisma\schema.prisma") -Destination $dir
    Copy-Item -LiteralPath (Join-Path $Root "prisma\migrations\migration_lock.toml") -Destination (Join-Path $dir "migrations")
    $reference = Join-Path $dir "reference.db"
    $found = @()
    for ($n = 1; $n -le $to; $n++) {
        Copy-Item -LiteralPath (Join-Path $Root "prisma\migrations\$($names[$n - 1])") -Destination (Join-Path $dir "migrations") -Recurse
        if ($n -lt $from) { continue }
        $r = Run-Prisma $reference @("migrate", "deploy", "--schema", (Join-Path $dir "schema.prisma")) -Quiet
        if ($r.Code -ne 0) { throw "Could not build the reference database:`n$($r.Text)" }
        if (Test-SameSchema $file $reference) { $found += $n }
    }
    return $found
}

function Set-Migration($file, $how, $name) {
    $r = Run-Prisma $file @("migrate", "resolve", "--$how", $name) -Quiet
    if ($r.Code -ne 0) { throw "Could not repair the migration record of ${name}:`n$($r.Text)" }
    Say "   ${name}: marked as $how"
}

# Repairs the candidate's migration record where the evidence is clear.
# Returns a reason when it is not, and $null when the record is fine.
function Repair-History($file, $names) {
    $state = Db "info" $file

    if ($state.failed.Count -eq 0 -and $state.applied.Count -eq 0) {
        Warn "This database has no migration record (it was made with 'db push'). Working out which version it is. This can take a few minutes..."
        $found = @(Find-Matches $file $names 1 $names.Count)
        if ($found.Count -ne 1) { return "its tables do not clearly match one version of the POS ($($found.Count) versions match)" }
        for ($n = 0; $n -lt $found[0]; $n++) { Set-Migration $file "applied" $names[$n] }
        return $null
    }

    foreach ($name in $state.failed) {
        Warn "Migration $name failed part-way before. Checking how far it got..."
        $index = [array]::IndexOf($names, $name) + 1
        if ($index -lt 1) { return "the failed migration $name is not in this version of the POS" }
        # Tables show how far it got. Changed values do not, so a migration
        # that edits data cannot be judged. Filling a rebuilt table is fine.
        $sql = [IO.File]::ReadAllText((Join-Path $Root "prisma\migrations\$name\migration.sql"))
        $sql = $sql -replace '(?m)--.*$', '' -replace '(?i)INSERT\s+INTO\s+"new_', ''
        $sql = $sql -replace '(?i)ON\s+(DELETE|UPDATE)\s+(CASCADE|RESTRICT|SET\s+NULL|SET\s+DEFAULT|NO\s+ACTION)', ''
        if ($sql -match '(?i)\b(INSERT|UPDATE|DELETE|REPLACE)\b') { return "the failed migration $name edits data, so nobody can tell from the tables how much was done" }
        # Nothing comes before the first migration, so there is nothing to compare.
        if ($index -eq 1) { return "the very first migration failed" }
        $found = @(Find-Matches $file $names ($index - 1) $index)
        if ($found.Count -ne 1) { return "the failed migration $name stopped half-way" }
        if ($found[0] -eq $index) { Set-Migration $file "applied" $name }
        else { Set-Migration $file "rolled-back" $name }
    }

    # This migration says never to run it on a database that already has its
    # columns: it would reset every ingredient's units. See its header.
    $state = Db "info" $file
    if ($names -contains $CatchUp -and $state.applied -notcontains $CatchUp -and $state.ingredientHasBaseUnits) {
        Warn "The columns of $CatchUp are already there, so it must not run."
        Set-Migration $file "applied" $CatchUp
    }
    return $null
}

# Copies the newest healthy backup to $to and returns its folder name.
function Find-GoodBackup($to) {
    $files = Get-ChildItem -LiteralPath (Join-Path $Root "backups") -Recurse -Filter "dev.db" -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -eq "dev.db" -and $_.Directory.FullName -ne $script:J.backup } |
        Sort-Object { $_.Directory.Name } -Descending
    foreach ($f in $files) {
        $try = Join-Path $Work "try.db"
        foreach ($side in @("", "-wal", "-shm")) {
            if (Test-Path -LiteralPath "$try$side") { Remove-Item -LiteralPath "$try$side" -Force }
        }
        Copy-Item -LiteralPath $f.FullName -Destination $try -Force
        if (Test-Path -LiteralPath "$($f.FullName)-wal") { Copy-Item -LiteralPath "$($f.FullName)-wal" -Destination "$try-wal" -Force }
        try {
            $state = Db "info" $try
            if ($state.integrity -ne "ok" -or $state.failed.Count -or -not $state.tables.Count) { continue }
            Db "settle" $try | Out-Null
            Copy-Item -LiteralPath $try -Destination $to -Force
            return $f.Directory.Name
        } catch { continue }
    }
    return $null
}

# The last way out: carry on from a backup. Nothing is lost unnoticed: what is
# missing is listed afterwards and needs its own YES.
function Use-Backup($reason, $candidate) {
    Warn "The database cannot be repaired automatically: $reason."
    $name = Find-GoodBackup $candidate
    if (-not $name) { throw "The database cannot be repaired ($reason), and there is no usable backup in $Root\backups. Its data was not changed." }
    Warn "The newest good backup is $name. EVERYTHING recorded after it would be missing."
    Say "The database as it is now stays saved in $($script:J.backup)." "Yellow"
    $answer = Read-Host "To use that backup type RESTORE. Press Enter to cancel the update"
    if ("$answer".Trim() -cne "RESTORE") { throw "Cancelled. The database was not changed. The problem is still there: $reason." }
}

# Makes work\candidate.db: the live data, on the new version, checked.
function New-Candidate {
    $names = @(Get-MigrationNames)
    $before = Join-Path $Work "before.db"
    $candidate = Join-Path $Work "candidate.db"
    $backup = $script:J.backup

    $problem = $null
    try {
        $state = Db "info" $script:Live
        if ($state.integrity -ne "ok") { $problem = "the file is damaged ($($state.integrity))" }
        elseif (-not $state.tables.Count) { throw "EMPTY" }
    } catch {
        if ($_.Exception.Message -eq "EMPTY") { throw "The database has no tables. On a brand new till run: npm run setup. Otherwise copy the right database back from $Root\backups." }
        $problem = "it cannot be read ($($_.Exception.Message))"
    }

    if ($problem) {
        # Replacing a damaged sales database is a decision for a person, so
        # this only finds the backup and says exactly what to do with it.
        $name = Find-GoodBackup $candidate
        $advice = if ($name) { "The newest good backup is $Root\backups\$name. To use it (anything recorded after it would be missing): close the POS, move $($script:Live) and any files next to it ending in -wal or -shm to another folder, copy dev.db from the backup to $($script:Live) (and dev.db-wal next to it, if the backup has one), then run this again." }
                  else { "There is no good backup in $Root\backups." }
        throw "The database has a problem: $problem`nIt was not replaced. If another program is using it, close that and run this again. $advice"
    }

    Db "settle" $script:Live | Out-Null
    Copy-Item -LiteralPath $script:Live -Destination (Join-Path $backup "before-update.db") -Force
    Copy-Item -LiteralPath $script:Live -Destination $before -Force
    Copy-Item -LiteralPath $script:Live -Destination $candidate -Force
    $script:J.oldDb = Join-Path $backup "before-update.db"
    $script:J.oldPrint = (Db "print" $before).fingerprint

    $unknown = @($state.applied | Where-Object { $names -notcontains $_ })
    if ($unknown.Count) {
        Warn "This database is NEWER than the version being installed. It has: $($unknown -join ', ')"
        if (-not (Ask "Carry on anyway?")) { throw "Cancelled: the database is newer than the code on GitHub. Push the missing migrations, then run this again." }
    }

    $reason = Repair-History $candidate $names
    if ($reason) {
        Use-Backup $reason $candidate
        $reason = Repair-History $candidate $names
        if ($reason) { throw "The backup has the same problem: $reason." }
    }

    Say "Running the migrations on the copy..."
    $r = Run-Prisma $candidate @("migrate", "deploy")
    if ($r.Code -ne 0) { throw "A migration does not work with this shop's data. The live database was not touched. The migration has to be fixed on GitHub. Its error is above." }
    Db "settle" $candidate | Out-Null

    $state = Db "info" $candidate
    if ($state.integrity -ne "ok") { throw "The migrated copy is damaged: $($state.integrity)" }

    $schema = Join-Path $Root "prisma\schema.prisma"
    $url = "file:" + $candidate.Replace('\', '/')
    $r = Run-Prisma $candidate @("migrate", "diff", "--from-url", $url, "--to-schema-datamodel", $schema, "--exit-code") -Quiet
    if ($r.Code -eq 2) {
        Say $r.Text "Yellow"
        Warn "After the migrations, the database still differs from what the new version expects (above). A missing table or column would break a screen. An extra one is usually harmless."
        if (-not (Ask "Carry on anyway?")) { throw "Cancelled: the database does not match the new version. schema.prisma needs a migration on GitHub." }
    } elseif ($r.Code -ne 0) { throw "Could not check the migrated copy:`n$($r.Text)" }

    $lost = @((Db "compare" $before $candidate).warnings)
    if ($lost.Count) {
        Write-Host ""
        Warn "The new version changes data that is already in the shop's database:"
        foreach ($line in $lost) { Say "   - $line" "Yellow" }
        Say "That can be intended. If you did not expect it, stop here. The database from before is saved in $backup." "Yellow"
        if ("$(Read-Host "Type YES in capitals to accept these changes. Press Enter to cancel")".Trim() -cne "YES") { throw "Cancelled because of the data changes listed above." }
    } else {
        Say "Every existing row and value is still there." "Green"
    }

    $script:J.newPrint = (Db "print" $candidate).fingerprint
    $script:J.dbChanged = ($script:J.newPrint -ne $script:J.oldPrint)
    return $candidate
}

# Starts the new build where only this computer can reach it, on a throwaway
# copy of the migrated database, and checks that it answers.
function Test-NewBuild($candidate) {
    $trial = Join-Path $Work "trial.db"
    Copy-Item -LiteralPath $candidate -Destination $trial -Force
    $socket = New-Object Net.Sockets.TcpListener([Net.IPAddress]::Loopback, 0)
    $socket.Start(); $free = $socket.LocalEndpoint.Port; $socket.Stop()
    $next = Join-Path $Root "node_modules\next\dist\bin\next"
    $process = With-Database $trial {
        Start-Process -FilePath "node" -ArgumentList "`"$next`" start -H 127.0.0.1 -p $free" -WorkingDirectory $Root -PassThru -WindowStyle Hidden `
            -RedirectStandardOutput (Join-Path $Work "trial.log") -RedirectStandardError (Join-Path $Work "trial-errors.log")
    }
    try { $ok = Wait-Pos $free 90 $process }
    finally {
        if (-not $process.HasExited) { cmd /c "taskkill /PID $($process.Id) /T /F >nul 2>&1" }
        Start-Sleep -Seconds 1
    }
    if (-not $ok) {
        foreach ($f in @("trial.log", "trial-errors.log")) { Get-Content -LiteralPath (Join-Path $Work $f) -Tail 30 -ErrorAction SilentlyContinue | ForEach-Object { Say "   $_" } }
        throw "The new version was built but does not work when started (see above)."
    }
    Say "The new version starts and can read the shop's data." "Green"
}

# --- the update ----------------------------------------------------------

function Update-Shop {
    Step "1 of 6  Checking this computer"
    Test-Setup
    $gitLock = Join-Path $Root ".git\index.lock"
    if (Test-Path -LiteralPath $gitLock) {
        if (Get-Process git -ErrorAction SilentlyContinue) { throw "Another git program is running. Close it and run this again." }
        Remove-Item -LiteralPath $gitLock -Force
        Say "Removed a lock that a crashed git left behind."
    }
    Say "POS folder: $Root"
    Say "Database:   $($script:Live)"

    $target = Get-Target
    if (-not $target) { Say "Nothing was changed."; return 0 }
    if (Start-NewerScript $target) { return "relaunch" }

    # Data that got committed by mistake would land on top of the shop's own.
    $danger = @((Git @("ls-tree", "-r", "--name-only", $target)).Lines | Where-Object { $_ -match '(^|/)\.env$|\.db(-wal|-shm|-journal)?$|^backups/' })
    if ($danger.Count) { throw "The version on GitHub contains data files that could overwrite the shop's: $($danger -join ', '). Remove them from git, push, and run this again." }

    $head = (Git @("rev-parse", "HEAD")).Text.Trim()
    $built = Get-BuiltCommit $head
    $hasBuild = (Test-Path -LiteralPath (Join-Path $Root ".next\BUILD_ID")) -and (Test-Path -LiteralPath $Prisma)
    $running = Test-Pos $Port

    Write-Host ""
    if ($built -eq $target -and $head -eq $target -and $hasBuild) {
        Say "This shop already has the newest version ($($target.Substring(0, 7)))." "Green"
        if (-not (Ask "Rebuild and restart anyway? (Only needed if the POS is not working properly.)")) {
            if (-not $running) {
                Say "The POS is not running. Starting it..."
                if (-not (Start-Pos)) { throw "The POS did not start. Run this again and answer Y to rebuild it." }
            }
            Say "Done. The POS is running." "Green"
            return 0
        }
    } else {
        Say "What is new:" "White"
        (Git @("log", "--oneline", "--no-decorate", "-n", "30", "$built..$target") -AllowFail).Lines | ForEach-Object { Say "   $_" }
        $sql = @((Git @("diff", "--name-only", "--diff-filter=A", $built, $target, "--", "prisma/migrations") -AllowFail).Lines | Where-Object { $_ -match 'migration\.sql$' })
        Say "New database migrations: $($sql.Count)" "White"
    }
    New-Item -ItemType Directory -Force -Path $Work | Out-Null
    if ($hasBuild) {
        try {
            $open = (Db "info" $script:Live).openBills
            if ($open) { Warn "$open table bill(s) are open. They are kept, but nobody can use the POS during the update." }
        } catch { Say "(Could not count the open bills. The database is checked properly later.)" }
    }
    Warn "The POS will be OFF for about 5 to 15 minutes. Do not do this while serving customers."
    Say "If something goes wrong, the version you have now is put back."
    if (-not (Ask "Start the update?")) { Say "Nothing was changed."; return 0 }

    Step "2 of 6  Stopping the POS and backing up"
    Stop-Pos
    $backup = Join-Path $Root "backups\${Stamp}_pre-update"
    try {
        New-Item -ItemType Directory -Force -Path $backup | Out-Null
        foreach ($side in @("", "-wal", "-journal")) {
            $from = "$($script:Live)$side"
            if (Test-Path -LiteralPath $from) { Copy-Item -LiteralPath $from -Destination (Join-Path $backup "dev.db$side") -Force }
        }
        Copy-Item -LiteralPath (Join-Path $Root ".env") -Destination (Join-Path $backup "env.txt") -Force
        $photos = Join-Path $Root "public\uploads"
        if (Test-Path -LiteralPath $photos) { Copy-Tree $photos (Join-Path $backup "uploads") }
        if ((Get-FileHash -LiteralPath $script:Live).Hash -ne (Get-FileHash -LiteralPath (Join-Path $backup "dev.db")).Hash) { throw "The backup does not match the database." }
        Save-LocalFiles $target $backup

        # Left by an update that finished but could not clean up after itself.
        Remove-Folder $Old
        Remove-Folder $Work
        New-Item -ItemType Directory -Force -Path $Old, $Work | Out-Null
        $oldBranch = (Git @("symbolic-ref", "--quiet", "--short", "HEAD") -AllowFail)
        $script:J = [pscustomobject]@{
            phase = "changing-code"; stamp = $Stamp; live = $script:Live; backup = $backup
            oldCommit = $built; newCommit = $target
            oldBranch = $(if ($oldBranch.Code -eq 0) { $oldBranch.Text.Trim() } else { "" })
            restoreLocal = ($built -eq $head)
            had = @($Parts | Where-Object { Test-Path -LiteralPath (Join-Path $Root $_) })
            oldDb = ""; oldPrint = ""; newPrint = ""; dbChanged = $false
        }
        Save-Journal
    } catch {
        # No code or data has changed yet, so just open again.
        $why = $_.Exception.Message
        $script:J = $null
        if (Test-Path -LiteralPath $Journal) { Remove-Journal }
        if ($running) { Start-Pos | Out-Null }
        throw $why
    }
    Say "Backup: $backup" "Green"

    Step "3 of 6  Installing the new version"
    foreach ($part in $Parts) {
        $current = Join-Path $Root $part
        if (Test-Path -LiteralPath $current) { Move-Folder $current (Join-Path $Old $part) }
    }
    Set-Code $target
    Restore-ShopFiles $backup
    Install-Packages

    Step "4 of 6  Building"
    # The build loads lib/prisma.ts, which opens the database. Not the real one.
    Say "(If it says 'database is locked' here, ignore it. That is an empty practice database, not the shop's.)"
    $r = With-Database (Join-Path $Work "build.db") { Invoke-Tool "npm.cmd" @("run", "build") }
    if ($r.Code -ne 0 -or -not (Test-Path -LiteralPath (Join-Path $Root ".next\BUILD_ID"))) { throw "The build failed. The code has to be fixed on GitHub. Its error is above." }

    Step "5 of 6  Updating a copy of the database and testing"
    $candidate = New-Candidate
    Test-NewBuild $candidate

    Step "6 of 6  Switching over"
    if (@(Get-Listeners).Count) { throw "Something started on port $Port during the update. Nothing was switched." }
    if ((Db "print" $script:Live).fingerprint -ne $script:J.oldPrint) { throw "The live database changed during the update. Nothing was switched. Is another POS using it?" }
    Db "settle" $script:Live | Out-Null
    Set-Phase "switching"
    if ($script:J.dbChanged) { Swap-Database $candidate }
    if (-not (Start-Pos)) { throw "The new version did not open on port $Port. Look in the POS Server window for the reason." }

    # It is open and may already be taking sales, so there is no going back.
    Remove-Journal
    Write-Host ""
    Say "=== UPDATE DONE. The POS is running: $($target.Substring(0, 7)) ===" "Green"
    Say "Check before serving: sign in, open Orders (old orders are there) and Menu (photos load)." "White"
    Say "Backup from before the update: $backup"
    # A cleanup problem must not look like a failed update.
    try { Remove-Folder $Old; Remove-Folder $Work } catch { Say "(Old files are still in use. The next update deletes them.)" }
    return 0
}

# --- start ---------------------------------------------------------------

$code = 1
$logging = $false
$relaunch = $false
$savedEnv = @{}
try {
    New-Item -ItemType Directory -Force -Path $StateDir, $Runner, $Work, (Join-Path $StateDir "logs") | Out-Null
    try { $script:Lock = [IO.File]::Open((Join-Path $StateDir "lock"), "OpenOrCreate", "ReadWrite", "None") }
    catch { Say "An update is already running in another window. Use that one." "Red"; exit 3 }

    $log = Join-Path $StateDir "logs\$Stamp$(if ($Relaunched) { '-b' }).log"
    try { Start-Transcript -Path $log | Out-Null; $logging = $true } catch { Warn "No log file: $($_.Exception.Message)" }
    Get-ChildItem -LiteralPath (Join-Path $StateDir "logs") -Filter *.log | Sort-Object Name -Descending | Select-Object -Skip 20 | Remove-Item -Force -ErrorAction SilentlyContinue

    # Run from copies, because the update replaces these files as it goes.
    if ($PSScriptRoot -ne $Runner) {
        foreach ($f in @("update-shop.ps1", "update-db.js")) { Copy-Item -LiteralPath (Join-Path $PSScriptRoot $f) -Destination $Runner -Force }
        $launcher = Join-Path $Root "UPDATE-SHOP.bat"
        if (Test-Path -LiteralPath $launcher) { Copy-Item -LiteralPath $launcher -Destination $Runner -Force }
    }

    # For this window only. safe.directory lets git work in a folder that
    # another Windows user (or an administrator) created.
    $wanted = @{
        GIT_CONFIG_COUNT = "1"; GIT_CONFIG_KEY_0 = "safe.directory"; GIT_CONFIG_VALUE_0 = "*"
        NEXT_TELEMETRY_DISABLED = "1"; CHECKPOINT_DISABLE = "1"; PRISMA_HIDE_UPDATE_MESSAGE = "1"; NODE_ENV = $null
    }
    foreach ($name in $wanted.Keys) {
        $savedEnv[$name] = [Environment]::GetEnvironmentVariable($name)
        [Environment]::SetEnvironmentVariable($name, $wanted[$name])
    }

    $code = 0
    if (Test-Path -LiteralPath $Journal) {
        Step "The last update was interrupted. Repairing that first"
        $script:J = Get-Content -LiteralPath $Journal -Raw | ConvertFrom-Json
        if (-not (Restore-Previous)) { Remove-Journal }
        if (-not $Recover) {
            Say "Starting the POS..."
            if (-not (Start-Pos)) { Warn "The POS did not start. Carry on with the update to rebuild it." }
        }
    }
    if (-not $Recover) {
        $result = @(Update-Shop)[-1]
        if ($result -eq "relaunch") { $relaunch = $true } else { $code = $result }
    }
} catch {
    $code = 1
    $why = $_.Exception.Message
    Write-Host ""
    Say "=== THE UPDATE STOPPED ===" "Red"
    Say $why "Red"
    if ($script:J -and -not $Recover) {
        try {
            $back = Restore-Previous
            if (-not $back) { Remove-Journal }
            if (Start-Pos) {
                if ($back) { Say "=== The POS is running again on the PREVIOUS version. No sales were lost. ===" "Green" }
                else { Say "=== The POS is running on the NEW version. No sales were lost. ===" "Green" }
            } else {
                Say "The files are back in place, but the POS did not start. Look in the POS Server window, restart the computer and run run-pos.bat." "Red"
            }
        } catch {
            Say "Going back did not finish: $($_.Exception.Message)" "Red"
            Say "Restart the computer, then run UPDATE-SHOP.bat again. It carries on from here. Do not delete $StateDir" "Red"
        }
    } elseif ($Recover) {
        Say "The interrupted update is not repaired yet. Restart the computer and run UPDATE-SHOP.bat. Do not delete $StateDir" "Red"
    } else {
        Say "The version and database you had are unchanged." "Yellow"
    }
    if ($logging) { Say "Full log: $log" "Yellow" }
} finally {
    foreach ($name in $savedEnv.Keys) { [Environment]::SetEnvironmentVariable($name, $savedEnv[$name]) }
    if ($logging) { try { Stop-Transcript | Out-Null } catch { } }
    if ($script:Lock) { $script:Lock.Dispose() }
}

if ($relaunch) {
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Runner "update-shop.ps1") -Root $Root -Relaunched
    exit $LASTEXITCODE
}
exit $code
