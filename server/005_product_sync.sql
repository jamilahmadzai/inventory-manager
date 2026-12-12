-- A client with a complete snapshot needs only products changed since that revision.
ALTER TABLE products ADD COLUMN changed_revision bigint NOT NULL DEFAULT 0;
UPDATE products SET changed_revision = (SELECT revision FROM shop);
