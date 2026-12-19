-- Staff order on the PIN screen: one column with a default, so existing users and sales are untouched.
ALTER TABLE "User" ADD COLUMN "displayOrder" INTEGER NOT NULL DEFAULT 0;
