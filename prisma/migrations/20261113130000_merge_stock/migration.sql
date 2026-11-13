-- One stock figure (on-site feedback, Nov 2026): the warehouse and the shop
-- shelf are counted as one. Everything that sells, counts or adjusts already
-- reads "subStock", so the warehouse figure moves into it and the limits are
-- summed the same way. Negative shop stock (oversold) is kept: the plain sum.
-- No column is dropped, so old rows and old code still load.
UPDATE "Ingredient"
SET "subStock" = "subStock" + "mainStock",
    "mainStock" = 0,
    "minStock" = "minStock" + "minStockSub",
    "maxStock" = "maxStock" + "maxStockSub",
    "minStockSub" = 0,
    "maxStockSub" = 0;
