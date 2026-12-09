-- Roles the owner makes (lib/access). The old fixed MANAGER and STAFF become the
-- "Manager" and "Staff" roles with the same access (Staff also gets the
-- dashboard), so a shop that updates opens what it opened before.
CREATE TABLE "AccessRole" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "pages" TEXT NOT NULL DEFAULT '[]',
    "canApprove" BOOLEAN NOT NULL DEFAULT false,
    "canManageStaff" BOOLEAN NOT NULL DEFAULT false,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "AccessRole_name_key" ON "AccessRole"("name");

INSERT INTO "AccessRole" ("id", "name", "pages", "canApprove", "canManageStaff", "isDefault") VALUES
    ('role-manager', 'Manager', '["dashboard","reports","menu","warehouse","promotions","settings"]', true, true, false),
    ('role-staff', 'Staff', '["dashboard"]', false, false, true);

-- RedefineTables: SQLite's copy-into-a-new-table; every row is kept.
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "pin" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "accessRoleId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "User_accessRoleId_fkey" FOREIGN KEY ("accessRoleId") REFERENCES "AccessRole" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_User" ("createdAt", "displayOrder", "id", "isActive", "name", "pin", "role", "updatedAt", "username", "accessRoleId")
SELECT "createdAt", "displayOrder", "id", "isActive", "name", "pin",
    CASE WHEN "role" = 'MANAGER' THEN 'STAFF' ELSE "role" END,
    "updatedAt", "username",
    CASE "role" WHEN 'MANAGER' THEN 'role-manager' WHEN 'STAFF' THEN 'role-staff' ELSE NULL END
FROM "User";
DROP TABLE "User";
ALTER TABLE "new_User" RENAME TO "User";
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");
CREATE INDEX "User_accessRoleId_idx" ON "User"("accessRoleId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
