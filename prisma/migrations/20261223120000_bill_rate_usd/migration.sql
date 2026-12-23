-- USD on the bill again (req 13). A new column, because fxRateUSD still holds
-- rates stamped on bills that never printed dollars.
ALTER TABLE "TableSession" ADD COLUMN "billRateUSD" REAL;

-- Off until someone turns it on: a till from before the switch was removed may still hold 'true'.
UPDATE "Setting" SET "value" = 'false' WHERE "key" = 'show_usd';
