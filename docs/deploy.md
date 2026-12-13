# Private deployment

Use a new, empty Supabase project in an EU region and a Cloudflare Pages project dedicated to this app. Keep the local server private. Do not copy its database or upload this working directory.

## Supabase

1. In [Supabase](https://supabase.com/dashboard), turn off public registration, anonymous sign-in and the Data API. Leave email and password sign-in enabled. Create one confirmed owner account in Authentication. Use a unique password of at least 10 characters.
2. Create a **private** Storage bucket named `inventory` for JPEGs. Give browsers no direct access.
3. Run `node server/cloud-setup.mjs` and execute the generated SQL once in the project's SQL editor. It requires a private bucket and exactly one confirmed user. It assigns that user the app username `admin`. If setup fails, resolve the error and confirm rollback before retrying. Never run this initial installer over a live ledger.
4. The Admin creates other accounts inside the app. Each gets an internal Auth identifier and uses their own username. The Admin resets staff passwords. Disable users and revoke lost-device sessions in the app. The app checks active membership on every protected request. Sessions last up to 12 hours.

## Upgrade an existing database from migration 006 to 007

For a project already running migrations 001 through 006, use only [007_inventory_reads.sql](../server/007_inventory_reads.sql) for this update. The new installer already includes it for empty projects. The local server applies outstanding migrations automatically.

1. Verify a fresh backup and schedule the update when the team is idle. Index creation can briefly block writes.
2. Run migration 007 once in a single transaction with the search path set to `public, pg_catalog`. Confirm that `products_changed`, `product_sales` and `pending_expiry` exist and that an inactive account still cannot read stock or history. Resolve any error before releasing the app.
3. Deploy the matching Pages build. An older client can still request the full inventory. The new client requests compact balances and daily sales, then fetches history in pages of 50. Verify a product with multiple pages and compare its balance and sales with the pre-update records. If the app needs to roll back, the previous build is compatible with the new indexes and policies.

## Cloudflare Pages

1. Create a [Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/) Pages project. Configure **production only**. Enable `nodejs_compat` with compatibility date `2026-10-01`. Set Functions to [fail closed](https://developers.cloudflare.com/pages/functions/routing/) when the free allowance is exhausted. Keep preview bindings empty.
2. Create a Cloudflare Hyperdrive configuration with the Supabase [direct Postgres connection](https://supabase.com/docs/guides/database/connecting-to-postgres) on port 5432, database and user `postgres`, TLS required and query caching **disabled**. The app needs fresh session, permission and stock checks. Bind it to Pages as `HYPERDRIVE`. Keep the database password in Hyperdrive. Set these Pages variables for production.
   - `APP_ORIGIN` is the exact production HTTPS origin with no trailing slash.
   - `SUPABASE_URL` is the project's HTTPS API origin with no trailing slash.
   - `SUPABASE_SECRET_KEY` is an encrypted server secret. Keep credentials out of browser code, Git and chat.
3. For each release, use Node 24, npm and Python 3. Run `npm ci` and `sh server/pages-build.sh` from the repository root. In Pages → Create deployment → Production, upload only `.cache/pamir-inventory.zip`. Confirm it includes `_worker.js` before deploying. The Worker enforces access control. Redeploy after changing bindings.
4. Verify that only production serves sign-in. Check anonymous access to the manifest, stock, photos, backups and private scripts is denied. Public Admin setup must return 403. Confirm no secrets are present in client assets.
5. Complete the [phone checklist](guide.md#pilot-checklist) with isolated data before live use. Test private photos, account revocation, simultaneous sales, outages and encrypted recovery. The restore tool recovers a separate local copy. Hosted recovery still requires rehearsal. Never run the installer again for a routine release.

## Free limits and maintenance

Check [Cloudflare usage](https://developers.cloudflare.com/pages/functions/pricing/), [Hyperdrive queries](https://developers.cloudflare.com/hyperdrive/platform/pricing/), [CPU limits](https://developers.cloudflare.com/workers/platform/limits/) and [Supabase usage](https://supabase.com/pricing) before launch. Five active phones checking every four seconds for ten hours account for about 45,000 requests before other activity. Each unchanged refresh uses one database query. Changes, sign-ins and writes use more. Measure real latency, CPU, transfer and database size with photos and history. Replaced images can remain in private storage. Monitor capacity and verify a backup before removing any unreferenced objects. Keep an independent daily encrypted backup. Service interruptions stop writes.
