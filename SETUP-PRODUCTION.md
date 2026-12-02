# POS System Production Setup Guide

This guide explains how to set up the POS system for production on the bar's Windows machine. The till runs on the bar's own network only: other devices reach it over the LAN, and nothing is published to the internet.

## 1. Prerequisites
- **Node.js**: Installed on the POS machine.
- **Git**: the till runs from a clone of this repo.
- **`SESSION_SECRET` in `.env`**: signs the staff login cookie. `npm run setup` writes the till's `.env` with a fresh random one (so does `FIRST-TIME-SETUP.bat` in the package). Without it nobody can sign in, and the PIN screen says so.

## 1a. Installing from git (how the bar's till is set up)
Production mode - `npm run build`, then `npm run start` - never `npm run dev` on the till. The dev server only fully serves `localhost`: a second counter opening the till by its network address gets a PIN screen that does nothing (Next 16 blocks its dev scripts for any other host), and every page compiles on its first visit after each start.

- **New till:**
  ```
  git clone https://github.com/Nut-Phitsavath/aaa-bar-pos.git C:pos
  cd C:pos
  npm ci
  npm run setup        # .env, the database, and the Owner PIN (typed twice)
  npm run build
  npm run start
  ```
  `npm run setup` refuses on a till that already has sales. It also writes `POS_TILL=1` into `.env`, which stops the test-data scripts (`db:seed` deletes every order, `db:demo` invents ~600) from running on the till.
- **Daily:** use `run-pos.bat` (or its shortcut below). It backs up the database and applies any new migrations before the server starts. After a power cut during an update, it also repairs the update first. `npm run start` skips that repair.
- **Update:** double-click `UPDATE-SHOP.bat` and answer its questions. Do not run `git pull` or `scripts/build.bat` yourself. Allow 15 minutes when nobody is being served.
  - It downloads, backs up, installs, builds, migrates **a copy** of the database, tests the new version on it, and only then switches over. If a step fails before the new version opens, the previous one comes back by itself.
  - If it says **STOPPED**, read the reason. If it is about the code or a migration, fix that and push it to `main`. Otherwise do what it says. Then run `UPDATE-SHOP.bat` again. It fetches its own fixes too.
  - If it lists data that will change and you did not expect that, press Enter to cancel. Only type `YES` if the change is intended.
  - If the power cuts out, start `run-pos.bat` or `UPDATE-SHOP.bat`. Never delete the `<POS folder>-update` folder next to the POS folder while an update is unfinished: the old version is in it. Logs are in its `logs` folder.
  - Backups from before each update are in `backups/<date>_pre-update` (the database, photos, `.env` and any files changed on the till). They are deleted after 14 days.
- **The first time, on a till without `UPDATE-SHOP.bat`**, get only the updater, not the rest of the new version. In the POS folder run `git fetch origin main`, then `git checkout origin/main -- UPDATE-SHOP.bat scripts/update-shop.ps1 scripts/update-db.js`, then double-click `UPDATE-SHOP.bat`.
- **The till's data:** `prisma/dev.db`, `.env` and `backups/` are gitignored. New photos are too, but the original menu photos in `public/uploads` **are** in git, so `git pull` or `git reset` can replace them. `UPDATE-SHOP.bat` always keeps the till's photos. Never run `git clean -x` on the till: it deletes ignored files, including the database.

## 1b. Installing from the package (the alternative, without git on the till)
`build-deploy.ps1` on the developer's machine makes `..\deploy-bar-pos`, which holds the app and none of the till's data (no database, no photos, no `.env`).

- **New till:** copy `deploy-bar-pos` to where the POS will live (e.g. `C:\pos`) and run `FIRST-TIME-SETUP.bat` there. It builds an empty database and asks for the Owner PIN (4-8 digits, typed twice). Sign in as Owner, then set up Settings, staff, the menu and the floor. On a till that already has sales it changes nothing.
- **Daily:** `START-POS.bat` (or the `run-pos.bat` shortcut below) backs up the database, brings it up to date with `prisma migrate deploy`, and starts the server. If the database update fails, the till does not open.
- **Update:** copy the new package onto the till anywhere except the POS folder, and drag the POS folder onto the package's `UPDATE-POS.bat`. It backs up, stops the server, copies the new version over without deleting anything, checks the database was not touched, and starts the POS, which applies any new migrations.

## 2. Production Build
Before running the server for the first time or after any `git pull`, with the POS stopped, run the build script:
1. Open the project folder.
2. Double-click `scripts/build.bat`.
3. Wait for it to finish (`npm ci`, then the optimized `.next` folder).

## 3. Automation (Start on Boot)
To make the POS system start automatically when Windows boots:

1. Find the `run-pos.bat` file in the project root.
2. **Right-click** it and select **Create Shortcut**.
3. Press `Win + R` on your keyboard, type `shell:startup`, and press Enter.
4. Move the **Shortcut** you just created into this folder.
5. (Optional but Recommended) Set Windows to **Auto-Login** so it reaches the desktop without a password.

## 4. Daily Operation
- Once set up, just turn on the computer.
- A terminal window opens automatically for the **POS Server**.
- You can access the POS locally at `http://localhost:3000`.

---
*Note: the old Cloudflare tunnel (`monitor.` / `webhook.sattavath.store`) belonged to the cafe this system grew out of. It is not part of the bar's setup. BCEL OnePay's callback will need a public address of its own when OnePay goes live - decide that then, rather than publishing the whole till.*
