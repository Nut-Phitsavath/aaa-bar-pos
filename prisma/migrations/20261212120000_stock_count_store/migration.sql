-- Which warehouse a count was taken in (two-warehouse tills). Nullable: old rows count Small.
ALTER TABLE "StockCount" ADD COLUMN "store" TEXT;
