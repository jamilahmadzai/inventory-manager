# Private deployment

Use a new, empty Supabase project in an EU region and a Cloudflare Pages project dedicated to this app. Keep the local server private. Do not copy its database or upload this working directory.

## Supabase

1. In [Supabase](https://supabase.com/dashboard), turn off public registration, anonymous sign-in and the Data API. Leave email and password sign-in enabled. Create one confirmed owner account in Authentication. Use a unique password of at least 10 characters.
2. Create a **private** Storage bucket named `inventory` for JPEGs. Give browsers no direct access.
3. Run `node server/cloud-setup.mjs` and execute the generated SQL once in the project's SQL editor. It requires a private bucket and exactly one confirmed user. It assigns that user the app username `admin`. If setup fails, resolve the error and confirm rollback before retrying. Never run this initial installer over a live ledger.
4. The Admin creates other accounts inside the app. Each gets an internal Auth identifier and uses their own username. The Admin resets staff passwords. Disable users and revoke lost-device sessions in the app. The app checks active membership on every protected request. Sessions last up to 12 hours.

## Cloudflare Pages

1. Create a Pages project with a unique project name. Use Node 24. Configure **production only** with these server-side bindings. Keep preview bindings empty.
   - `APP_ORIGIN` is the exact production HTTPS origin with no trailing slash.
   - `SUPABASE_URL` is the project's HTTPS API origin with no trailing slash.
   - `SUPABASE_SECRET_KEY` is an encrypted Supabase server secret. Keep this key and the following URL in the provider's secret settings, never browser code, Git or chat.
   - `DATABASE_URL` is the encrypted [Supabase transaction pooler URI](https://supabase.com/docs/guides/database/connecting-to-postgres) on port 6543 for the project owner. URL-encode the password.
2. Set Pages Functions to [fail closed](https://developers.cloudflare.com/pages/functions/routing/) when the free allowance is exhausted. Use `npm ci` and `npm run build:cloud`. Deploy from the project root with `npx wrangler@4.173.1 pages deploy dist --project-name <project-name> --branch main`. Ensure main is the production branch. Wrangler bundles the functions directory. Uploading just static assets omits authentication.
3. Verify that only production serves sign-in. Check anonymous access to the manifest, stock, photos, backups and private scripts is denied. Public Admin setup must return 403. Confirm no secrets are present in client assets.
4. Complete the [phone checklist](guide.md#pilot-checklist) with isolated data before live use. Test private photos, account revocation, simultaneous sales, outages and encrypted recovery. The restore tool recovers a separate local copy. Hosted recovery still requires rehearsal. Use an empty, separately provisioned database and bucket for live stock.

## Free limits and maintenance

Check [Cloudflare usage](https://developers.cloudflare.com/pages/functions/pricing/), [CPU limits](https://developers.cloudflare.com/workers/platform/limits/) and [Supabase usage](https://supabase.com/pricing) before launch. Five active phones checking every four seconds for ten hours account for about 45,000 requests before other activity. Measure real latency, CPU, transfer and database size with photos and history. Replaced images can remain in private storage. Monitor capacity and verify a backup before removing any unreferenced objects. Keep an independent daily encrypted backup. Service interruptions stop writes.
