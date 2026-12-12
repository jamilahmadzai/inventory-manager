-- No archive, password, key or inventory data is retained here.
-- Only the Admin handler runs before dropping to the inventory_member role.
CREATE TABLE backup_exports (
  digest text PRIMARY KEY,
  created_at timestamptz NOT NULL,
  verified_at timestamptz
);
