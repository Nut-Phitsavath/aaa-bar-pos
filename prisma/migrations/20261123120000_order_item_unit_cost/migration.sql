-- Cost of one line at the moment it was rung up (OrderItem.unitCost).
-- Nullable, so existing sales are untouched; reports fall back to the recipe for them.
ALTER TABLE "OrderItem" ADD COLUMN "unitCost" REAL;
