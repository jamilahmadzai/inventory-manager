# Private deployment

Use a new, empty Supabase project in an EU region and a Cloudflare Pages project dedicated to this app. Keep the local server private. Do not copy its database or upload this working directory.

## Supabase

1. In [Supabase](https://supabase.com/dashboard), turn off public registration, anonymous sign-in and the Data API. Leave email and password sign-in enabled. Create one confirmed owner account in Authentication. Use a unique password of at least 10 characters.
2. Create a **private** Storage bucket named `inventory` for JPEGs. Give browsers no direct access.
3. Run `node server/cloud-setup.mjs` and execute the generated SQL once in the project's SQL editor. It requires a private bucket and exactly one confirmed user. It assigns that user the app username `admin`. If setup fails, resolve the error and confirm rollback before retrying. Never run this initial installer over a live ledger.
4. The Admin creates other accounts inside the app. Each gets an internal Auth identifier and uses their own username. The Admin resets staff passwords. Disable users and revoke lost-device sessions in the app. The app checks active membership on every protected request. Sessions last up to 12 hours.

## Upgrade an existing database from migration 006 to 007

For a project already running migrations 001 through 006, use only [007_inventory_reads.sql](../server/sql/007_inventory_reads.sql) for this update. The new installer already includes it for empty projects. The local server applies outstanding migrations automatically. Add numbered SQL files to [server/sql](../server/sql) and register them in [the migration list](../server/migrations.ts) for local databases and new hosted installations. Document the upgrade for existing hosted databases separately.

1. Verify a fresh backup and schedule the update when the team is idle. Index creation can briefly block writes.
2. Run migration 007 once in a single transaction with the search path set to `public, pg_catalog`. Confirm that `products_changed`, `product_sales` and `pending_expiry` exist and that an inactive account still cannot read stock or history. Resolve any error before releasing the app.
3. Deploy the matching Pages build. An older client can still request the full inventory. The new client requests compact balances and fetches history in pages of 50. Only Admin receives daily sales summaries. Verify a product with multiple pages and compare its balance and sales with the pre-update records. If the app needs to roll back, the previous build is compatible with the new indexes and policies.

## Automatic backups

The existing Supabase project runs this job. On an existing installation with migrations 001–007, apply only the steps below. Leave the live ledger and the initial installer alone.

1. Create a separate **private** bucket called `pamir-backups`. Leave object versioning off and grant no public or browser policies. Reserve it for this job.
2. Run `npm run build:daily`. Deploy only `.cache/daily/index.ts` as the Supabase Edge Function `pamir-backup`. Set **Verify JWT** off for this function only. A server-generated, single-use ticket expires after two minutes. The function checks it in PostgreSQL before reading Vault or the catalog. It uses the project's built-in database and Storage credentials. No custom credentials belong in the repository or Pages assets.
3. In the SQL editor, run [daily.sql](../server/sql/daily.sql) as the project owner after replacing every `PROJECT_REF` with that project's reference. This installs the private job tables, a random recovery passphrase in [Vault](https://supabase.com/docs/guides/database/vault) and a [scheduled invocation](https://supabase.com/docs/guides/functions/schedule-functions). A one-time job triggers the first copy and removes itself. The nightly job checks the Paris hour to handle daylight saving and skips an already completed date.
4. Check `SELECT * FROM pamir_backup.status` for a verified date and a false problem flag. Confirm the private file exists, then check **Encrypted backup** as Admin after deploying Pages. Keep `pamir-backup-passphrase` in the owner's password manager separately from a downloaded copy. Never paste it into SQL, chat or the source. Use the same [isolated restore procedure](guide.md#restore-an-isolated-copy) for manual and automatic files. Keep an independent copy in case the project is lost.
5. On a warning, make a manual export. Check Cron, Edge Function invocation status, private bucket capacity, photo availability and the original Vault entry. A successful cron dispatch alone does not verify the file. Once the fault is fixed, run `SELECT pamir_backup.enqueue()` at least five minutes after the last attempt. A retry finishes interrupted cleanup without creating a second verified copy for the same Paris date. To pause, deactivate `pamir-daily-backup` in Cron. Keep the bucket, job metadata and key intact. Rolling back Pages alone leaves the schedule running.

No paid services are required. Allow space for **eight** full archives during rotation. The new copy is verified before removing the oldest one through the [Storage API](https://supabase.com/docs/guides/storage/management/delete-objects). The job caps each file at [50 MB](https://supabase.com/docs/guides/storage/uploads/file-limits). Monitor [shared free quotas](https://supabase.com/pricing) for photos, archives and transfer, along with [function runtime limits](https://supabase.com/docs/guides/functions/limits). A project pause, size limit or outage can interrupt backups.

## Cloudflare Pages

1. Create a [Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/) Pages project. Configure **production only**. Enable `nodejs_compat` with compatibility date `2026-10-01`. Set Functions to [fail closed](https://developers.cloudflare.com/pages/functions/routing/) when the free allowance is exhausted. Keep preview bindings empty.
2. Create a Cloudflare Hyperdrive configuration with the Supabase [direct Postgres connection](https://supabase.com/docs/guides/database/connecting-to-postgres) on port 5432, database and user `postgres`, TLS required and query caching **disabled**. The app needs fresh session, permission and stock checks. Bind it to Pages as `HYPERDRIVE`. Keep the database password in Hyperdrive. Set these Pages variables for production.
   - `APP_ORIGIN` is the exact production HTTPS origin with no trailing slash.
   - `SUPABASE_URL` is the project's HTTPS API origin with no trailing slash.
   - `SUPABASE_SECRET_KEY` is an encrypted server secret. Keep credentials out of browser code, Git and chat.
3. For each release, use Node 24, npm and Python 3. Run `npm ci` and `sh server/pages-build.sh` from the repository root. In Pages → Create deployment → Production, upload only `.cache/pamir-inventory.zip`. Confirm it includes `_worker.js` before deploying. The Worker enforces access control. Redeploy after changing bindings.
4. Verify that only production serves sign-in. Check anonymous access to the manifest, stock, photos, backups and private scripts is denied. Public Admin setup must return 403. The hashed text recognition engine and language data are public static files. Confirm that these files load on the first label check and the reader script still requires sign-in. Confirm no secrets are present in client assets.
5. Complete the [phone checklist](guide.md#pilot-checklist) with isolated data before live use. Test private photos, account revocation, simultaneous sales, outages and encrypted recovery. The restore tool recovers a separate local copy. Hosted recovery still requires rehearsal. Never run the installer again for a routine release.

## Release checks and rollback

1. Before uploading, run [`npm run verify`](guide.md#verify), then `sh server/pages-build.sh`. The cloud test runs in a disposable local cluster with simulated Auth and Storage. It encrypts and verifies an export, restores a separate database and checks balances, photos, reversal links and disabled staff accounts.
2. The packaging script tests the compiled Worker with local static files. It checks signed-out access, required assets, install icons and archive integrity. It rejects unexpected files and keeps the previous ZIP intact on failure. Only use the output after a successful build. Record the commit and the SHA-256 printed in the retained filename for each deployed release. Keep a private copy of that ZIP outside the build cache. A release ZIP contains application code. The separate encrypted inventory backup contains the shop data.
3. After upload, check sign-in and signed-out restrictions, then verify the shop, stock counts, a private photo, linked history and the latest verified backup as Admin. Use an isolated environment for test transactions.
4. If the app fails, pause entries and deploy the previous known working ZIP with its matching bindings. Compare its SHA-256 with the recorded value before upload. Migration 007 can stay in place. Check access, product balances and pending saves before reopening. Rolling back app code leaves database changes intact. For data loss, follow the [isolated restore procedure](guide.md#restore-an-isolated-copy) and reconcile later transactions before any cutover.

## Free limits and maintenance

Check [Cloudflare usage](https://developers.cloudflare.com/pages/functions/pricing/), [Hyperdrive queries](https://developers.cloudflare.com/hyperdrive/platform/pricing/), [CPU limits](https://developers.cloudflare.com/workers/platform/limits/) and [Supabase usage](https://supabase.com/pricing) before launch. Five active phones checking every four seconds for ten hours account for about 45,000 requests before other activity. Each unchanged refresh uses one database query. Changes, sign-ins and writes use more. Measure real latency, CPU, transfer and database size with photos and history. Replaced images can remain in private storage. Monitor capacity and verify a backup before removing any unreferenced objects. Keep an independent encrypted copy outside the project. Service interruptions stop writes.
