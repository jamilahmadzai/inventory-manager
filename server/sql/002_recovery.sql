-- Keep the original value even when an item is repriced. Corrections are not sales.
ALTER TABLE movements ADD COLUMN total_cents bigint GENERATED ALWAYS AS (
  CASE WHEN kind IN ('receive','sell') THEN abs(delta) * cents END
) STORED;

-- Only the account that prepared a request can check, confirm or discard it.
CREATE TABLE pending_changes (
  request_id uuid PRIMARY KEY,
  member_id uuid NOT NULL REFERENCES members,
  command jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE pending_changes ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_pending ON pending_changes TO inventory_member
  USING (member_id=trial_member() AND trial_role() IS NOT NULL)
  WITH CHECK (member_id=trial_member() AND trial_role() IS NOT NULL);
GRANT SELECT, INSERT, DELETE ON pending_changes TO inventory_member;

-- A direct write cannot take an ID reserved by another member. A staged commit
-- removes its reservation in the same transaction before inserting the movement.
CREATE FUNCTION check_pending_request() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public AS $$
BEGIN
  IF EXISTS (SELECT FROM public.pending_changes WHERE request_id=NEW.request_id) THEN
    RAISE EXCEPTION 'reserved request' USING ERRCODE='23505';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER reserve_request BEFORE INSERT ON movements
  FOR EACH ROW EXECUTE FUNCTION check_pending_request();
