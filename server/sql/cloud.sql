-- For an empty, dedicated Supabase project. Run in the same transaction as the migrations.
-- Resolve the role explicitly for hosted Postgres builds that intercept GRANT.
DO $$ BEGIN
  EXECUTE format('GRANT inventory_member TO %I', current_user);
END $$;
CREATE TABLE login_attempts (
  bucket text PRIMARY KEY,
  attempts integer NOT NULL DEFAULT 1,
  started timestamptz NOT NULL DEFAULT now()
);

-- Only the Pages API connects to the database. Direct client access is disabled.
REVOKE ALL ON members, sessions, shop, products, movements, pending_changes, backup_exports,
  login_attempts FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION trial_member(), trial_role(), guard_edits(), check_pending_request(),
  guard_reversal() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION trial_member(), trial_role() TO inventory_member;
ALTER TABLE members ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE login_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE backup_exports ENABLE ROW LEVEL SECURITY;
CREATE POLICY team_names ON members FOR SELECT TO inventory_member USING (trial_role() IS NOT NULL);

-- Only the pre-provisioned Supabase Auth account can become Admin.
ALTER TABLE members DROP COLUMN password_hash;
ALTER TABLE members ADD FOREIGN KEY (id) REFERENCES auth.users(id);
DO $$ BEGIN
  IF (SELECT count(*) FROM auth.users) <> 1 OR NOT EXISTS
    (SELECT FROM auth.users WHERE email_confirmed_at IS NOT NULL AND deleted_at IS NULL)
    THEN RAISE EXCEPTION 'Create exactly one confirmed Admin in the empty Auth project first';
  END IF;
  IF NOT EXISTS (SELECT FROM storage.buckets WHERE id='inventory' AND public IS FALSE)
    THEN RAISE EXCEPTION 'Create a private inventory bucket first';
  END IF;
END $$;
INSERT INTO members(id,name,role) SELECT id,'admin','admin' FROM auth.users;
