-- Hosted photos live in a private bucket. Local and restored copies keep the original bytes.
ALTER TABLE products ADD COLUMN photo_digest text, ADD COLUMN photo_bytes integer,
  ADD CONSTRAINT photo_location CHECK (
    (photo_digest IS NULL AND photo_bytes IS NULL) OR
    (photo IS NULL AND photo_digest IS NOT NULL AND photo_digest ~ '^[0-9a-f]{64}$'
      AND photo_bytes IS NOT NULL AND photo_bytes > 0)
  );
