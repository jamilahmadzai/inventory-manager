-- Hosted only, after the private bucket and Edge Function are ready.
-- Replace PROJECT_REF with this project's reference. Never paste a key here.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

CREATE SCHEMA IF NOT EXISTS pamir_backup;
REVOKE ALL ON SCHEMA pamir_backup FROM PUBLIC, anon, authenticated, service_role, inventory_member;

CREATE TABLE IF NOT EXISTS pamir_backup.job (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  requested_at timestamptz,
  token_hash bytea,
  key_hash bytea,
  completed_at timestamptz
);
INSERT INTO pamir_backup.job DEFAULT VALUES ON CONFLICT DO NOTHING;

-- Register the exact object before uploading. Only registered objects are eligible for cleanup.
CREATE TABLE IF NOT EXISTS pamir_backup.copies (
  day date PRIMARY KEY,
  digest text UNIQUE NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL,
  verified_at timestamptz
);
CREATE OR REPLACE VIEW pamir_backup.files AS
SELECT c.day::text AS day, c.digest, c.created_at, c.verified_at,
       c.day::text || '-' || c.digest || '.imbackup' AS name, o.name IS NOT NULL AS stored
FROM pamir_backup.copies c
LEFT JOIN storage.objects o ON o.bucket_id='pamir-backups'
 AND o.name=c.day::text || '-' || c.digest || '.imbackup';

DO $$
BEGIN
  IF 'PROJECT_REF' !~ '^[a-z0-9]+$' THEN
    RAISE EXCEPTION 'Configure the project reference';
  END IF;
  IF NOT EXISTS (SELECT FROM storage.buckets WHERE id='pamir-backups' AND public IS FALSE) THEN
    RAISE EXCEPTION 'Create a private pamir-backups bucket first';
  END IF;
  IF NOT EXISTS (SELECT FROM vault.secrets WHERE name='pamir-backup-passphrase') THEN
    IF EXISTS (SELECT FROM pamir_backup.copies) OR
       EXISTS (SELECT FROM storage.objects WHERE bucket_id='pamir-backups') THEN
      RAISE EXCEPTION 'Recover the original Vault passphrase first';
    END IF;
    PERFORM vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'), 'pamir-backup-passphrase');
  END IF;
  UPDATE pamir_backup.job SET key_hash=sha256(convert_to(decrypted_secret,'UTF8'))
    FROM vault.decrypted_secrets WHERE name='pamir-backup-passphrase' AND key_hash IS NULL;
END $$;

-- One short-lived, single-use ticket per request. No durable key in cron, HTTP or SQL history.
CREATE OR REPLACE FUNCTION pamir_backup.enqueue() RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  endpoint constant text := 'https://PROJECT_REF.supabase.co/functions/v1/pamir-backup';
  ticket text := gen_random_uuid()::text;
  today date := (now() AT TIME ZONE 'Europe/Paris')::date;
BEGIN
  UPDATE pamir_backup.job SET requested_at=now(),token_hash=sha256(convert_to(ticket,'UTF8'))
    WHERE (requested_at IS NULL OR requested_at < now() - interval '5 minutes')
    AND (completed_at IS NULL OR completed_at < requested_at OR
         NOT EXISTS (SELECT FROM pamir_backup.files
                     WHERE stored AND verified_at IS NOT NULL AND day=today::text));
  IF FOUND THEN
    PERFORM net.http_post(url := endpoint, headers := jsonb_build_object(
      'Content-Type','application/json','X-Pamir-Run',ticket), body := '{}'::jsonb,
      timeout_milliseconds := 145000);
  END IF;
END $$;
REVOKE ALL ON ALL TABLES IN SCHEMA pamir_backup FROM PUBLIC, anon, authenticated, service_role, inventory_member;
REVOKE ALL ON FUNCTION pamir_backup.enqueue() FROM PUBLIC, anon, authenticated, service_role, inventory_member;

-- Cron uses UTC. Paris 22:00 plus one retry at 23:00, in both winter and summer.
SELECT cron.schedule('pamir-daily-backup', '0 20,21,22 * * *',
  $job$SELECT pamir_backup.enqueue()
    WHERE extract(hour FROM now() AT TIME ZONE 'Europe/Paris') IN (22,23)$job$);

-- Only expose dates and health to the authenticated Admin handler.
CREATE OR REPLACE VIEW pamir_backup.status AS
SELECT NOT EXISTS (SELECT FROM cron.job WHERE jobname='pamir-daily-backup' AND active)
       OR (requested_at < now() - interval '5 minutes' AND
           (completed_at IS NULL OR completed_at < requested_at))
       OR EXISTS (SELECT FROM pamir_backup.files WHERE verified_at IS NOT NULL AND NOT stored)
       OR NOT EXISTS (SELECT FROM pamir_backup.files
          WHERE stored AND verified_at IS NOT NULL AND
                day >= ((now() AT TIME ZONE 'Europe/Paris') - interval '22 hours 5 minutes')::date::text)
       AS problem,
       ARRAY(SELECT json_build_object('day',day,'created_at',created_at)
             FROM pamir_backup.files WHERE stored AND verified_at IS NOT NULL
             ORDER BY day DESC LIMIT 7) AS copies
FROM pamir_backup.job;
REVOKE ALL ON pamir_backup.status FROM PUBLIC, anon, authenticated, service_role, inventory_member;
-- Exercise the full scheduler on first installation, then leave only the nightly job.
SELECT cron.schedule('pamir-first-backup', '10 seconds',
  $first$SELECT cron.unschedule('pamir-first-backup'); SELECT pamir_backup.enqueue();$first$)
WHERE (SELECT requested_at IS NULL FROM pamir_backup.job);
COMMIT;
