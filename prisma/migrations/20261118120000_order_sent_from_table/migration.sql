-- The table a round came from when drinks were sent over with Send (ISS-022),
-- so the bill can say "from T5". Optional: rounds rung in at the table have none.
ALTER TABLE "Order" ADD COLUMN "sentFromTable" TEXT;
