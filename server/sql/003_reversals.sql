-- A compensating correction links to one immutable stock movement.
ALTER TABLE movements
  ADD COLUMN reverses uuid UNIQUE REFERENCES movements(request_id),
  ADD CONSTRAINT reversal_is_correction CHECK (reverses IS NULL OR kind='correction');

CREATE FUNCTION guard_reversal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM movements original
    WHERE original.request_id=NEW.reverses AND original.product_id=NEW.product_id
      AND original.reverses IS NULL AND original.delta<>0
      AND NEW.delta=-original.delta AND NEW.cents=original.cents
  ) THEN
    RAISE EXCEPTION 'Invalid reversal' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER validate_reversal BEFORE INSERT ON movements
  FOR EACH ROW WHEN (NEW.reverses IS NOT NULL) EXECUTE FUNCTION guard_reversal();
