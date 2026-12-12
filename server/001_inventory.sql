-- One private, local cluster. The HTTP handler drops to an unprivileged role after sign-in.
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='inventory_member') THEN
    CREATE ROLE inventory_member NOLOGIN;
  END IF;
END $$;
CREATE TABLE members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text UNIQUE NOT NULL,
  role text NOT NULL CHECK (role IN ('admin','manager','staff')),
  active boolean NOT NULL DEFAULT true,
  password_hash text NOT NULL,
  CHECK (role <> 'admin' OR active)
);
CREATE UNIQUE INDEX one_admin ON members(role) WHERE role='admin';
CREATE TABLE sessions (
  digest text PRIMARY KEY,
  member_id uuid NOT NULL REFERENCES members,
  expires timestamptz NOT NULL DEFAULT now()+interval '12 hours'
);
CREATE INDEX session_member ON sessions(member_id);
CREATE TABLE shop (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  name text NOT NULL DEFAULT 'Inventory Manager',
  revision bigint NOT NULL DEFAULT 0
);
INSERT INTO shop DEFAULT VALUES;
CREATE TABLE products (
  id uuid PRIMARY KEY,
  details jsonb NOT NULL,
  count bigint NOT NULL CHECK (count >= 0),
  cents bigint NOT NULL CHECK (cents > 0),
  photo bytea
);
CREATE TABLE movements (
  seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id uuid NOT NULL UNIQUE,
  fingerprint text NOT NULL,
  product_id uuid NOT NULL REFERENCES products,
  member_id uuid NOT NULL REFERENCES members,
  recorded timestamptz NOT NULL DEFAULT clock_timestamp(),
  kind text NOT NULL CHECK(kind IN ('receive','sell','correction','price')),
  delta bigint NOT NULL,
  balance bigint NOT NULL CHECK (balance >= 0),
  cents bigint NOT NULL CHECK (cents > 0),
  old_price bigint,
  reason text,
  CHECK ((kind='receive' AND delta>0) OR (kind='sell' AND delta<0)
     OR (kind='correction' AND delta<>0 AND length(trim(coalesce(reason,'')))>0)
     OR (kind='price' AND delta=0 AND old_price IS NOT NULL AND old_price<>cents))
);
CREATE INDEX product_movements ON movements(product_id,seq DESC);

CREATE FUNCTION trial_member() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('inventory.actor',true),'')::uuid
$$;
CREATE FUNCTION trial_role() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public AS $$
  SELECT role FROM public.members WHERE id=public.trial_member() AND active
$$;

GRANT USAGE ON SCHEMA public TO inventory_member;
GRANT SELECT(id,name,role,active) ON members TO inventory_member;
GRANT SELECT, INSERT, UPDATE ON products TO inventory_member;
GRANT SELECT, INSERT ON movements TO inventory_member;
GRANT SELECT, UPDATE(revision,name) ON shop TO inventory_member;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop ENABLE ROW LEVEL SECURITY;
CREATE POLICY active_inventory ON products TO inventory_member
  USING (trial_role() IS NOT NULL) WITH CHECK (trial_role() IS NOT NULL);
CREATE POLICY active_history ON movements FOR SELECT TO inventory_member USING (trial_role() IS NOT NULL);
CREATE POLICY record_movement ON movements FOR INSERT TO inventory_member
  WITH CHECK (member_id=trial_member() AND trial_role() IS NOT NULL AND
    (kind IN ('receive','sell') OR trial_role() IN ('manager','admin')));
CREATE POLICY active_shop ON shop TO inventory_member USING (trial_role() IS NOT NULL);
CREATE FUNCTION guard_edits() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME='shop' THEN
    IF NEW.name IS DISTINCT FROM OLD.name AND trial_role() IS DISTINCT FROM 'admin' THEN
      RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';
    END IF;
  ELSIF NEW.cents<>OLD.cents AND trial_role() NOT IN ('admin','manager') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER price_access BEFORE UPDATE ON products FOR EACH ROW EXECUTE FUNCTION guard_edits();
CREATE TRIGGER settings_access BEFORE UPDATE ON shop FOR EACH ROW EXECUTE FUNCTION guard_edits();
