-- What the customer handed over for a cash payment, so the bill can print
-- the change. Optional: older payments simply have none.
ALTER TABLE "Payment" ADD COLUMN "tendered" REAL;
