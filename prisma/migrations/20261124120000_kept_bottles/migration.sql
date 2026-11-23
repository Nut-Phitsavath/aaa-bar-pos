-- Kept bottles (D5): a new table only, so existing sales are untouched.
-- CreateTable
CREATE TABLE "KeptBottle" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "tag" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "orderItemId" TEXT,
    "customerId" TEXT NOT NULL,
    "level" REAL NOT NULL,
    "keptAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" DATETIME,
    "finishedAt" DATETIME,
    "keptById" TEXT,
    CONSTRAINT "KeptBottle_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "OrderItem" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "KeptBottle_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "KeptBottle_tag_key" ON "KeptBottle"("tag");

-- CreateIndex
CREATE UNIQUE INDEX "KeptBottle_orderItemId_key" ON "KeptBottle"("orderItemId");

-- CreateIndex
CREATE INDEX "KeptBottle_finishedAt_idx" ON "KeptBottle"("finishedAt");

