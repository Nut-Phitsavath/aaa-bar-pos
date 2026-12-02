-- Kip becomes the till's money. Until now every price, cost and payment was
-- stored in Thai baht and kip was a converted line under the total. This
-- converts every stored money figure from baht to kip, once, at the rate the
-- till had set in Settings (rate_lak: 1 THB = ? LAK), or 680 if none was set.
-- Whole kip: there is no smaller note. Quantities, stock and rates are not money
-- and are left alone; percentage discounts are left alone.
CREATE TABLE "_KipRate" ("rate" REAL NOT NULL);
INSERT INTO "_KipRate" ("rate") VALUES (COALESCE(
    (SELECT CAST("value" AS REAL) FROM "Setting" WHERE "key" = 'rate_lak' AND CAST("value" AS REAL) > 0),
    680
));

UPDATE "Menu" SET "price" = ROUND("price" * (SELECT rate FROM "_KipRate"));
UPDATE "Ingredient" SET "cost" = ROUND("cost" * (SELECT rate FROM "_KipRate"));
UPDATE "StockTransaction" SET "cost" = ROUND("cost" * (SELECT rate FROM "_KipRate"));
UPDATE "Customer" SET "totalSpent" = ROUND("totalSpent" * (SELECT rate FROM "_KipRate"));
UPDATE "Promotion" SET "discountValue" = ROUND("discountValue" * (SELECT rate FROM "_KipRate")) WHERE "discountType" <> 'percentage';
UPDATE "Order" SET "total" = ROUND("total" * (SELECT rate FROM "_KipRate")), "subtotal" = ROUND("subtotal" * (SELECT rate FROM "_KipRate")), "tax" = ROUND("tax" * (SELECT rate FROM "_KipRate")), "discount" = ROUND("discount" * (SELECT rate FROM "_KipRate")), "taxAmount" = ROUND("taxAmount" * (SELECT rate FROM "_KipRate")), "cashReceived" = ROUND("cashReceived" * (SELECT rate FROM "_KipRate")), "changeAmount" = ROUND("changeAmount" * (SELECT rate FROM "_KipRate"));
UPDATE "Table" SET "minSpend" = ROUND("minSpend" * (SELECT rate FROM "_KipRate"));
UPDATE "TableSession" SET "discountValue" = ROUND("discountValue" * (SELECT rate FROM "_KipRate")) WHERE COALESCE("discountType", '') <> 'PERCENT';
UPDATE "TableSession" SET "promoDiscount" = ROUND("promoDiscount" * (SELECT rate FROM "_KipRate"));
UPDATE "Payment" SET "amount" = ROUND("amount" * (SELECT rate FROM "_KipRate")), "tendered" = ROUND("tendered" * (SELECT rate FROM "_KipRate"));
UPDATE "Shift" SET "startCash" = ROUND("startCash" * (SELECT rate FROM "_KipRate")), "endCash" = ROUND("endCash" * (SELECT rate FROM "_KipRate")), "actualCash" = ROUND("actualCash" * (SELECT rate FROM "_KipRate")), "difference" = ROUND("difference" * (SELECT rate FROM "_KipRate")), "cashPayments" = ROUND("cashPayments" * (SELECT rate FROM "_KipRate"));
UPDATE "OrderItem" SET "price" = ROUND("price" * (SELECT rate FROM "_KipRate")), "unitCost" = ROUND("unitCost" * (SELECT rate FROM "_KipRate")), "total" = ROUND("total" * (SELECT rate FROM "_KipRate"));
UPDATE "PackageSwap" SET "outValue" = ROUND("outValue" * (SELECT rate FROM "_KipRate")), "inValue" = ROUND("inValue" * (SELECT rate FROM "_KipRate")), "charged" = ROUND("charged" * (SELECT rate FROM "_KipRate"));
UPDATE "PackageSwapLine" SET "unitPrice" = ROUND("unitPrice" * (SELECT rate FROM "_KipRate"));

-- Loyalty: "1 point per N" was N baht; keep the same earning rate in kip.
-- The app's default when unset was 1000, so an unset till gets 1000 baht in kip.
UPDATE "Setting" SET "value" = CAST(CAST(ROUND(CAST("value" AS REAL) * (SELECT rate FROM "_KipRate")) AS INTEGER) AS TEXT)
    WHERE "key" IN ('loyaltyRate', 'loyalty_rate') AND CAST("value" AS REAL) > 0;
INSERT INTO "Setting" ("key", "value")
    SELECT 'loyaltyRate', CAST(CAST(ROUND(1000 * (SELECT rate FROM "_KipRate")) AS INTEGER) AS TEXT)
    WHERE NOT EXISTS (SELECT 1 FROM "Setting" WHERE "key" IN ('loyaltyRate', 'loyalty_rate'));

DROP TABLE "_KipRate";
