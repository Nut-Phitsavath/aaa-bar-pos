-- Bill history gets its own tick (lib/access "orders"). It was open to everyone,
-- so every role keeps it except the default Staff role, which the owner wants without it.
UPDATE "AccessRole" SET "pages" = json_insert("pages", '$[#]', 'orders') WHERE "isDefault" = false;
