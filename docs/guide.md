# Pamir Inventory

Open the private HTTPS address from your Admin. Choose **EN** or **FR** and sign in with your individual account. On the inventory screen, tap the person icon at the top right to switch languages, open **Profile & settings / Profil et réglages** or sign out.

Use the eye button to show or hide the contents of a password or backup passphrase field. Admins can reset a team member’s password without seeing their existing password.

## Set up the team

1. On the hosted app, the owner signs in as **admin** with the password set in Supabase. Only the [local development server](#run-locally) offers first-visit Admin creation. Keep your password safe.
2. Open **Profile & settings / Profil et réglages**, choose **Team / Équipe** and select **Add team member / Ajouter un membre**. Enter a username, choose **Staff / Employé** or **Manager / Responsable**, and set a unique password for that person. They can keep signing in with it until they change it or an Admin resets it. No first-login change is required. Each new form defaults to Staff. Create a separate account for each person. Admin can switch to **Settings / Réglages** for the shop name, password, encrypted backup and installation. Staff and Managers can change their password and find installation instructions in their profile. Admin can reset other people's passwords, revoke sessions, disable access, change roles and edit the shop name. Confirm the username before changing a role or disabling an account. Cancelling leaves access unchanged.
3. To try two roles at once, use different browsers or separate browser profiles or separate phones. Tabs in the same profile share a login. Active sessions refresh the shared inventory roughly every four seconds.

| Role | Permissions |
|---|---|
| Staff / Employé | Add products and initial EUR prices, receive deliveries, maintain reference photos and codes, record sales and view history. |
| Manager / Responsable | All Staff actions plus product edits, archiving, restoration, bulk stock adjustments and linked reversals. Choose **Price and stock / Prix et stock** to change a price or enter the actual count with a reason. |
| Admin / Administrateur | All Manager actions plus control of accounts, roles, shop settings and [encrypted backups](#back-up-at-closing-time). |

New installations start empty. Stock, photos and history persist across restarts. The local database and the hosted database are separate.

## Install on a phone

Open the link, sign in with your own account, then open **Profile & settings / Profil et réglages**. If you are Admin, select **Settings / Réglages**. Choose **Install on phone / Installer sur le téléphone**. Use **Install on this device** if your browser offers it. Otherwise follow the steps for your phone.

| Device | English | Français |
|---|---|---|
| [iPhone · Safari](https://support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/27/ios/27) | Share → Add to Home Screen → turn on Open as Web App → Add | Partager → Sur l’écran d’accueil → activer Ouvrir comme app web → Ajouter |
| [Android · Chrome](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid&hl=en) | Menu → Install and create shortcut → Install | Menu → Installer et créer un raccourci → Installer |

Open **Pamir Inventory** from the home screen and sign in again if asked. The app requires a connection. A shortcut or a forwarded link alone grants no inventory access. If a team member loses a phone, the Admin should revoke that account’s sessions.

## Pilot checklist

Use only trial accounts and sample items. Have one iPhone user and one Android user on separate networks. Keep real stock out of the pilot until the owner reconciles the results.

1. Check home-screen launch, language switching, text size, keyboard access and camera permission on each phone. Deny the camera once, then use an uploaded photo or search. Try similar packages and a carton label during a sale.
2. Run the [two-person stock example](#reverse-a-mistake). Confirm 142 after both sales and 143 after reversing one. Repeat [simultaneous sales](#when-two-sales-overlap) and [connection loss](#if-the-connection-drops) using test items.
3. Close and reopen both apps. Confirm balances match, a disabled account loses access, and a forwarded link opens sign-in. After a controlled update, relaunch both home-screen icons and check for the new version without losing history.
4. Have the Admin [save and verify a backup](#back-up-at-closing-time) from each phone. Rehearse a separate restore and confirm the owner knows which later changes would need to be recorded again.
5. Check usage and availability on the actual host, including a period without service. Compare the final inventory with a physical count and resolve discrepancies before planning a cutover.

## Try one complete delivery and sale

1. Choose **Add / Ajouter**. Tap **Take photo / Prendre une photo** and allow camera access. Frame the product, then tap **Capture photo / Capturer**. To upload an existing image, use **Choose photo / Choisir une photo**. If the camera is blocked, allow access in browser settings or use an existing image.
2. Enter a product name including its size, **120** whole items and the per-item price **6.50** or **6,50**. Confirm adding 120 units.
3. Choose **Sell / Vendre** and photograph the product again. Check the suggested product and size. The app must leave the count unchanged until you explicitly confirm.
4. As Staff, sell **3** items at €6.50 each. Check the €19.50 total, then confirm. All three roles should see **117**. Open the product to see who recorded the receipt and sale. Switch languages or refresh and verify the count. Only Admin and Manager should see **Price and stock**.

## Scan a label or compare a photo

- **Scan a code / Scanner un code** opens the rear camera when possible. Keep a single barcode or QR code in view. A successful read stops the scanner, shows the result and gives a brief vibration on supported devices. Confirm the item and quantity to change stock.
- **Flashlight / Lampe** and **Switch camera / Changer de caméra** appear when the browser reports support. Tap **Stop / Arrêter** to close the camera. Entering a search, leaving the app or reaching one minute also stops the preview. If access is blocked, allow the camera in browser site settings or choose a saved photo. A camera interruption leaves stock untouched.
- **Add photo / Ajouter une photo** lets you attach a front view to a new product after reading its code. **Retake photo / Reprendre** replaces the picture while keeping the entered name, category, code, quantity and price. Use **Cancel / Annuler** to keep the draft as it was. For this picture, keep codes out of view. If the camera is unavailable, use **Choose photo / Choisir une photo**. Use a JPEG, PNG or WebP up to 16 MB. HEIC and HEIF depend on browser support.
- **Visual similarity / Ressemblance** compares the wrapper, printed details and layout. For a close-up the app can also match part of an existing photo. It may show a tentative suggestion when the name is cut off. A clear front view that shows the flavour and size works best.
- **Comparing products / Comparaison des produits** runs on the phone. Keep the intended item near the centre, with a gap between it and nearby products. The app compares up to 16 reference photos selected by colour and layout. If a check cannot finish, **Retry this photo / Réessayer avec cette photo** runs it again without a retake. You can still search by name or scan a code.
- **Reading label / Lecture de l’étiquette** checks the picture against both the staff name and the name read from the saved photo. Search accepts either name. A similar label can belong to more than one product. Type a name or scan a barcode at any time. If the reader is unavailable, visual suggestions and manual search still work.
- Check the flavour, size and unit price before selecting a suggestion, especially under **Less certain / À vérifier sur l’étiquette**. Up to three results appear. The percentage measures visual similarity. Different sizes can look almost identical. Use **None of these / Aucun de ces produits** if nothing fits. If no results appear in Sell, **Clear photo / Effacer la photo** returns to the list. Stock only changes after you confirm.

The scanner reads codes with ZXing. Printed names need a text reader, so the app loads Tesseract WASM and one English model for Latin lettering on demand. The text reader is about 4.7 MB before transfer compression. For visual comparisons the app also loads [MediaPipe Image Embedder](https://developers.google.com/edge/mediapipe/solutions/vision/image_embedder) and MobileNet V3 Small on demand (about 18 MB before transfer compression). The browser can cache the models and WebAssembly files. The first build downloads a checksum-verified model from Google. Phones download it from the inventory app itself. Matching ignores accents and checks whole names first, then minor spelling errors in longer words. If part of the name is covered, **Partial label / Texte partiel** marks a suggestion based on at least four visible letters. Confirm the full product and size before selling. Numeric sizes must match exactly for a label match. Glare, small print and stylized fonts can prevent a match. Recognition runs on the device without paid services. Sale photos and text read during a sale stay on the device.

**Two names, one product.** The product name you enter stays on the inventory list. When you add or replace a reference photo, the app automatically saves a separate name from the packaging when it can read one. Both names go into the same shared record and its encrypted backup. Replacing the photo clears the old printed name if the new one cannot be read. Admins and managers can open **Edit product / Modifier le produit** to check or correct **Name on the package / Nom sur l’étiquette**. For an older photo without a saved label, opening the editor runs the reader. Review the result and save changes to share it.

## Receive a delivery in bulk

Scan one individual product or choose a photo. Enter the total number of units received, for example **120** for five cartons of 24. A new product needs a name, quantity and EUR unit price. If a scanned label is shared, choose **Remove code / Retirer le code** before saving.

Previously linked carton codes still work. Scan a saved carton code or select **Cases / Cartons** on a delivery for an existing pack size. Review the conversion before confirming. Switching between units and cases clears the quantity to prevent accidental conversion.

When a name resembles an existing product, check the suggested sizes. Choose the matching product to receive more at its saved price, or keep a distinct name for a new variant. Names that differ only by accents, letter case or extra spaces count as duplicates. Existing products stay separate. Selecting an existing product keeps your entered quantity and uses its saved price. Duplicate codes also block creation. Product photos give suggestions that require a human choice.

## Add or remove multiple units

For a manual adjustment, sign in as Admin or Manager, open the product and expand **Manage product / Gérer le produit**.

1. Choose **Bulk add / Ajout en lot** or **Bulk remove / Retrait en lot**.
2. Enter the number of units to add or remove and the reason. For example, with 200 in stock, entering 100 under **Bulk remove** previews **200 → 100**.
3. Check the preview and tap **Remove 100 units / Retirer 100 unités**. History shows **Correction · -100** in red. Tap the row to read the reason. The adjustment leaves sales and the unit price unchanged.

The quantity must be a positive whole number. You can remove all remaining units. If someone sells one unit before you confirm, the new preview becomes **199 → 99**. Review the change and confirm again.

For deliveries and sales, everyone including Staff can use **Add / Ajouter** or **Sell / Vendre** and type the total quantity directly. For a sale, tap the number between the minus and plus buttons.

## Sell consecutive items

1. Choose **Sell / Vendre** and scan the individual code, upload a picture or find the product by name. Check the size and name. A carton code cannot sell a whole case. Choose the correct match for a photo.
2. Review the quantity (one by default), EUR price, total and resulting stock. Confirm the sale. Scanning alone never deducts stock. The confirmation shows the quantity sold, the EUR total and the balance immediately after that sale. The product list shows the latest balance, including later changes by teammates.
3. After a live scan, the camera restarts when stock remains. Move the previous label out of view before scanning the same code again. A repeated frame cannot confirm a sale. Use **Back / Retour** to finish. After a photo or manual sale, use **Next sale / Vente suivante**. A sold-out item still appears in inventory with **0**.

## Browse product history

Open a product to see up to 50 movements, newest first. Choose **Older movements / Opérations plus anciennes** to continue or **Previous page / Page précédente** to return. You can follow the link between a reversal and its original even when they are on different pages. If the history request fails, use **Retry / Réessayer**. Loading older entries requires a connection.

Stock refreshes include the latest movement. Only Admin receives the sales summaries for each Paris calendar day. All roles can still review individual product history. The dashboard covers the entire ledger even when only one page of history is open. Backups still include every movement.

## Reverse a mistake

1. As Admin or Manager, open the product and find the original row under **History / Historique**. The right-hand column shows the stock balance after each change. Tap a row to see the exact time, price, total or reason. Check the employee and quantity. Select **Reverse sale / Annuler la vente**, **Reverse delivery / Annuler la réception** or **Reverse correction / Annuler la correction**.
2. Enter a reason and check the new balance. **Confirm reversal / Confirmer l’annulation** applies the full opposite quantity once. To correct only part of a quantity, use [bulk add or remove](#add-or-remove-multiple-units) instead. A reversal cannot take stock below zero, undo a price edit or reverse another reversal.
3. Expand the reversal row. Use **View original / Voir l’opération initiale** and **Reversed · View details / Annulé · Voir le détail** to follow the two linked rows. Both retain the original unit price. The current selling price stays unchanged. A reversal adjusts inventory only and issues no payment or refund.

For a shared trial, receive 120 bottles at €6.50 and then another 24. Sell one by code and one by photo. Check **142** in both sessions. Change the price to €6.90 and reverse one sale. Check **143** in both sessions, two original sales at €6.50 and one green **Reversal · +1** entry with the reversal reason.

## When two sales overlap

With 10 units in stock, have two people open a sale for one unit each in separate browser profiles. Confirm both. The first sale leaves 9. The second person sees **9 → 8** and must review the change and confirm once more. Both names and both sales appear in the history. With only one left, the second sale is blocked. A new price also requires confirmation, with the original quantity and updated total displayed.

## If the connection drops

Open the account menu to see **Last sync / Dernière synchro** and tap **Refresh / Actualiser** to check immediately. Connection warnings and the retry button appear directly on the inventory screen. The app normally checks about every four seconds while visible. If a check fails, it keeps the last confirmed counts on screen and pauses changes. If no stock has loaded yet, the app shows an error instead of an empty warehouse. Use **Retry / Réessayer** or wait for automatic checks. These slow down to at most 30 seconds apart after repeated errors. Returning to the app or reconnecting also triggers a check.

An open form keeps its entries during a connection interruption. Review any changed stock or price before confirming again. Opening the app from scratch needs a connection.

- If the session ends, sign back in with the same account. Private screens close on sign-out. Unsubmitted forms do not survive a sign-out or a reload. If a save was interrupted, use the same device and browser profile. Keep browser storage intact. **Check request / Vérifier la demande** looks up the original transaction. If the server already recorded it, the app shows the saved result and current inventory.
- If the save is unconfirmed, use **Check again / Vérifier**. The app automatically rechecks the outcome when connected. Only a person can submit a retry. If the request is still pending, check the product and quantity. Use **Retry save / Réessayer** or **Discard request / Annuler la demande**. The server rechecks stock, price and permissions. If the server cannot be reached, reconnect before continuing. Avoid entering the same sale again.
- If photo storage is temporarily unavailable after the app prepares a delivery, the request stays pending. Wait for storage to recover, then use **Retry save / Réessayer** on that request. Starting another delivery could count the same shipment twice.
- An uncommitted request expires after 24 hours. If storage was cleared or you switch devices, check the product history before entering another sale. No changes are made offline. An interruption before preparation finishes cannot affect stock. Leave the form open to retry with the same photo and fields. Closing the form before preparation finishes can lose these unsaved details.
- If browser storage is blocked, enable site data and tap **Check storage / Vérifier**. If it is full, free up space without clearing this site’s data. A stock change requires a saved request ID. The app keeps the form open if it cannot store that ID.
- If an app screen cannot load, reconnect and choose **Reload app / Recharger l’application**. Check any pending request and the product history before entering another sale.

## Review sales and stock as Admin

In the account menu, open **Profile & settings / Profil et réglages → Settings / Réglages → Sales and stock / Ventes et stock**. Only Admins see this report. **Current stock / Stock actuel** shows the number of active products, including sold-out products, available units and their selling value in euros. Each product contributes its available quantity multiplied by its current unit price. Archived stock is excluded. Searching, filtering and sorting leave these totals unchanged.

Choose **Day / Jour**, **Week / Semaine** or **Month / Mois**. The arrows move between calendar periods. The summary counts confirmed sales, units sold and revenue at the price recorded on each sale. A sale of five units counts as one sale. Reversals cancel the original sale in its original period. Stock corrections, bulk removals and deliveries do not count as sales. Archiving a product keeps its historical sales in the report.

Reports use Paris time and weeks start on Monday. The stock figures always reflect the last confirmed inventory, even when viewing sales from a previous period.

## Organize the catalogue

When adding a product, choose an existing **Category / Catégorie** or type a new one. Leave this field blank to keep the item uncategorized. A Manager or Admin can change or clear the category under **Edit product / Modifier le produit**. Category names are shared in both languages and included in encrypted backups.

Use the category selector under search to show one group or **Uncategorized / Sans catégorie**. Choose **All categories / Catégories** to reset it. The second selector lists recently updated products first by default. Choose alphabetical order, stock or unit price in either direction. Search and category filters work together.

## Find a product and keep your changes

Search by product name or any part of a unit or carton code. Searching for `Cafe` also finds `Café`. On **Add** or **Sell**, Enter opens an exact code or an unambiguous name. If several products match, select the correct size. An exact carton code selects cases for a delivery and shows a warning during a sale. For an unknown code, choose **Use as code / Utiliser comme code** explicitly.

If a name search finds nothing, choose **New product / Nouveau produit** above the list to use the search as the name. An unreadable replacement photo keeps the last usable image.

On **Add**, choose **None of these / Aucun de ces produits** to dismiss photo suggestions. The preview stays available for **New product / Nouveau produit**. On **Sell**, dismissing the suggestions clears the temporary picture.

The product's **Add** and **Sell** buttons appear above history. Returning to the catalogue restores your scroll position. Opening either from a product and going back returns to that product. Cancel the discard prompt to keep editing. Drafts are held in the open screen only. Save before closing the app or switching accounts.

## Edit, archive or restore a product

Admin and Manager can expand **Manage product / Gérer le produit** for adjustments, price changes, edits and archiving. Choose **Edit product / Modifier le produit** to rename a product and clear or replace its individual code. Clear an incorrect individual code before scanning its replacement. Saving these changes preserves existing stock and carton information.

Choose **Archive product / Archiver le produit** and confirm to remove a product from the active list. The stock, photo, price and history stay intact. Its name and codes remain reserved. Open **Archived products / Produits archivés** to review it. Admin or Manager can select **Restore product / Restaurer le produit** to enable deliveries and sales again.

## Add a missing code or update a picture

1. Open a product and choose **Photo and code / Photo et code** as Staff or **Manage product / Gérer le produit → Edit product / Modifier le produit** as Manager or Admin. You can scan the individual label, type a missing unit code or use **Choose photo / Choisir une photo**. A picture containing a readable code is used for the code only.
2. To add or replace the visual reference, take a clear front view without a visible code. Check the preview and tap **Save changes / Enregistrer**. The quantity, unit price and movement history stay intact. The local database keeps one resized reference image per item. Sale images are temporary.
3. If several products share a code, check the box to unlink and block it, then save. This blocks reuse in this inventory. Only flag confirmed shared codes. To correct a mistaken block, Admin or Manager can reopen that product, tap **Unblock / Débloquer** beside the code, then save. Enter the code in the individual code field to link it again to that product, or leave it free for another item. A code containing only a website homepage is treated as generic automatically. Other links are handled as text and never opened.
4. To check a match, choose **Sell / Vendre** and use a different picture of the same item. Compare the size and name in the suggestions. If no item fits, choose **None of these / Aucun de ces produits**, then search manually or take another photo. Only a confirmed sale deducts stock.

## Back up at closing time

**Admin only.** Open **Profile & settings / Profil et réglages → Settings / Réglages → Encrypted backup / Sauvegarde chiffrée**.

With [automatic backups configured](deploy.md#automatic-backups), the hosted app runs at **22:00 Paris time** even when every phone is closed. It retries at 23:00 if needed. The first run starts during setup and counts for that date. After uploading, the job downloads the file, decrypts it and checks the catalog and each photo. It keeps the **seven most recent verified automatic copies**. A failed upload leaves the previous good copies in place. The job never removes your manual downloads or product photos.

- **Automatic / Automatique** shows the number of copies available. Open **Download a backup / Télécharger une sauvegarde** to save one by date. The project owner can retrieve the recovery passphrase from Supabase Vault under `pamir-backup-passphrase`. Keep it in a password manager separately from any downloaded file.
- **Check automatic backup / Vérifier la sauvegarde automatique** means the schedule, recent backup or cleanup needs attention. Make a manual copy and check the [job status](deploy.md#automatic-backups). If the status is unavailable, tap **Refresh status / Actualiser**.
- Automatic copies and the live data share a Supabase project. For recovery if the entire project becomes unavailable, also keep an encrypted copy outside the project. A restore only includes changes committed by the snapshot time.

### Manual copy

1. Wait for staff to finish saving changes and resolve pending requests. On a local or manual-only installation, **Daily backup due / Sauvegarde du jour à faire** appears when there is no verified copy from the last 24 hours.
2. Enter a unique backup passphrase twice, at least 16 characters. Keep it in a safe place separate from the backup. A lost passphrase cannot be reset. It stays in the browser during encryption. Keep the Admin sign-in password separate.
3. Optionally select your previous file to reuse matching photos. This needs the same passphrase. Leave it empty for a fresh download or to change the passphrase.
4. Choose **Create backup / Créer la sauvegarde**, then **Download backup / Télécharger le fichier**. Check the number of products, movements and photos, then keep the dated `.imbackup` file in a private location under the owner's control separate from the app and phone. During a real pilot, use the device's file picker to save to the agreed location. The automatic retention rule does not apply to this file.
5. Under **Saved backup / Fichier enregistré**, select that saved file, enter its passphrase again and tap **Verify file / Vérifier le fichier**. To return to this check later, choose **Verify existing backup / Vérifier un fichier existant**. The app verifies the encrypted file, photo hashes and match to an export from this shop. While the new download is open, a different export will be rejected and the link will stay available. The latest verified date is the snapshot time in Paris. Downloading or rechecking an older copy cannot make an overdue snapshot current.
6. Keep the previous verified copy until the new one passes. **Unverified export / Export non vérifié** means a newer snapshot was requested. The server cannot tell whether the download finished. If you have the file, verify it. Otherwise create another backup. If a photo changed during export, access failed or the connection dropped, retry after resolving the problem. A bad file, wrong phrase or mismatch leaves the last verified date unchanged. Unverified receipts can expire after 30 days. This does not prevent offline recovery from a valid file.

Every file is self-contained. It includes the shop name, staff names and roles, product names, archive status, unit and carton codes, photo references and JPEGs, prices, balances and committed history including reasons and reversal links. It excludes login secrets, sessions and pending requests. The browser and the scheduled job encrypt the catalog and JPEG bytes together with AES-256-GCM, using a fresh salt and nonce and PBKDF2-HMAC-SHA256 with 600,000 iterations. The app processes files in memory. Manual copies are limited to 64 MiB and automatic copies to 50 MB. Check the real device and inventory size before launch. If a full copy cannot be created, keep the last good file and resolve that limit before relying on the app.

## Restore an isolated copy

**Changes after the snapshot will be missing.** A restore is a recovery rehearsal on a trusted development computer. No warehouse computer is needed for routine daily exports. Before any real recovery, pause entries and collect later receipts and sales for reconciliation.

1. Use the [local setup](#run-locally) with the app built. Place the encrypted file in a private location for the restore. From this folder, replace the example path with the actual file path.

```sh
npm --prefix "$PWD" --workspaces=false run restore -- ".cache/your-file.imbackup"
```

2. Enter the backup passphrase and a new Admin password twice when prompted. Input is hidden. The tool creates a new, randomly named PostgreSQL database, replays the ledger, and checks balances, prices, photos and history before committing. A failure leaves the existing inventory untouched. Do not send passphrases in chat or enter them as command arguments.
3. Use the exact `run recovered` command printed by the tool. Open [the recovered copy](http://127.0.0.1:4218/) and check for **Recovered copy / Copie restaurée**. The normal preview stays on port 4217. The recovered database persists locally after stopping the server. Retain its generated database name securely for reopening.
4. Sign in with the archived Admin username and new password. Confirm the shop, unit and carton codes, photos, quantities, original prices, corrections and reversal links. Compare with the last known physical count. The other accounts start disabled. Check each role against the approved staff list, reset the password for each approved employee and enable only those accounts. Test a new sign-in and a sample sale on the isolated copy. Stop it with Ctrl+C.
5. The tool never replaces a running database or promotes a copy. Resolve missing transactions and confirm the owner accepts the resulting counts before any separate cutover. The simulated hosted recovery test covers the export and isolated local restore. Rehearse a separate hosted recovery with real storage and authentication before a live cutover.

## Run locally

Run from the project directory. Tested with Node 24.3, npm 11.4 and PostgreSQL 16.13. Put the matching PostgreSQL tools (including `initdb`, `postgres` and `pg_ctl`) on PATH. Use a regular local user account. Rebuild and restart after edits.

```sh
npm --prefix "$PWD" --workspaces=false ci --ignore-scripts --cache "$PWD/.cache/npm"
npm --prefix "$PWD" --workspaces=false run build
npm --prefix "$PWD" --workspaces=false start
```

The start command launches the local API and serves the build at `http://127.0.0.1:4217/`. It initializes and migrates an isolated PostgreSQL cluster under `.local-db/` on first use. The current local ledger uses the inventory database. The former development ledger remains in the postgres database. The cluster trusts the local OS account through a private Unix socket, with TCP disabled. Keep this folder private. Never expose this local server via a tunnel or public web server.

Press Ctrl+C to stop the web process. After stopping the app and any tests, stop the project database with the following command.

```sh
npm --prefix "$PWD" --workspaces=false run db:stop
```

## Verify

```sh
# Install the two test browsers once after npm ci.
PLAYWRIGHT_BROWSERS_PATH="$PWD/.cache/browsers" ./node_modules/.bin/playwright install chromium --only-shell webkit
npm --prefix "$PWD" --workspaces=false run verify
```

Use `npm run check` for formatting, TypeScript, rules and API contracts. `npm run verify` adds [simulated cloud checks](../tests/cloud.mjs), a local build and the browser suite. The cloud tests include retrying a prepared delivery after a temporary photo upload failure. Run [release packaging](deploy.md#release-checks-and-rollback) separately.

Browser tests use a separate disposable PostgreSQL database, HTTP listener and browser profile for each journey. Screenshots are saved under `.cache/results/` by test and browser.

- [Inventory](../tests/inventory.spec.ts), [receiving](../tests/receiving.spec.ts), [bulk changes](../tests/bulk.spec.ts) and [sales](../tests/sales.spec.ts) cover the first delivery, duplicate suggestions, carton conversion, simultaneous sales, original prices and reversals.
- [Team](../tests/team.spec.ts), [catalogue](../tests/catalog.spec.ts), [reports](../tests/dashboard.spec.ts) and [interface](../tests/interface.spec.ts) cover roles, language, account changes, product edits, history, reports, drafts and accessible feedback.
- [Recovery](../tests/recovery.spec.ts), [reliability](../tests/reliability.spec.ts) and [pilot checks](../tests/pilot.spec.ts) cover interrupted saves, repeated requests, stale prices and sessions, offline restrictions, synchronization and installation metadata.
- [Backup](../tests/backup.spec.ts) covers encrypted downloads, bilingual status, changed photos, invalid files, isolated restores and access resets. [Daily rotation](../tests/daily.mjs) exercises ten dates, the Paris daylight-saving change, access controls, upload, readback, cleanup failures and recovery from a retained copy.
- [Camera controls](../tests/camera.spec.ts), [photo comparisons](../tests/photos.spec.ts) and [recognition](../tests/recognition.spec.ts) use synthetic media. The photo comparison test reports rank, number of suggestions and elapsed time.

Similar packaging and changes in background or lighting can still affect photo matches. Installation and camera capture need separate checks on real phones.

React and TypeScript provide the bilingual screens. ZXing reads codes locally, Lucide supplies icons, and the local Node server commits the count and history together in PostgreSQL. Test graphics are original illustrations. The PNG labels were generated with bwip-js using `npm run test:labels`. Exact dependency versions are in the lockfile. Vite reports two non-blocking Lucide client directive warnings in the frontend build.

See the [project overview](../README.md) for setup requirements and the scope of the local version.
