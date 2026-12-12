# Inventory Manager · Local trial

[Open the running preview](http://127.0.0.1:4217/) on the development computer. Use **EN** or **FR** to change languages. Use sample products and trial passwords only.

## Set up the team

1. On the first visit, choose a username and a unique password of 10–128 characters to create the **Admin** account. Complete setup on a trusted computer. The first local visitor can claim this account. Keep the password safe. There is no email recovery for the sole Admin in this trial.
2. Tap your username under **Inventory / Inventaire**, then **Add team member / Ajouter un membre**. Create a separate account for each Manager and Staff member. Everyone can change their own password here. Admin can reset other people's passwords, revoke sessions, disable access, change roles and edit the shop name.
3. To try two roles at once, use different browsers or separate browser profiles on this computer. Tabs in the same profile share a login. Active sessions refresh the shared inventory roughly every four seconds.

| Role | Permissions |
|---|---|
| Staff / Employé | Add products and initial EUR prices, receive deliveries, maintain reference photos and codes, record sales and view history. |
| Manager / Responsable | All Staff actions plus bulk stock adjustments and linked reversals. Choose **Price and stock / Prix et stock** to change a price or enter the actual count with a reason. |
| Admin / Administrateur | All Manager actions plus control of accounts, roles, shop settings and [encrypted backups](#back-up-at-closing-time). |

**Local only.** The shared PostgreSQL trial starts empty. It leaves the earlier browser-only data untouched and does not import it. Stock, photos and history persist across restarts. This trial runs only on the development computer. Hosting, phone installation and live backups are pending.

## Install on a phone

The current preview runs on the development computer. A phone will need the approved private HTTPS address. Keep the local server private. The public source repository contains no hosted shop or employee accounts.

After private deployment, open the link, sign in with your own account, then tap your name → **Install on phone / Installer sur le téléphone**. Use **Install on this device** if your browser offers it. Otherwise follow the steps for your phone.

| Device | English | Français |
|---|---|---|
| [iPhone · Safari](https://support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/27/ios/27) | Share → Add to Home Screen → turn on Open as Web App → Add | Partager → Sur l’écran d’accueil → activer Ouvrir comme app web → Ajouter |
| [Android · Chrome](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid&hl=en) | Menu → Install and create shortcut → Install | Menu → Installer et créer un raccourci → Installer |

Open the box icon from the home screen and sign in again if asked. The app requires a connection. A shortcut or a forwarded link alone grants no inventory access. If a team member loses a phone, the Admin should revoke that account’s sessions.

## Pilot checklist

Use only trial accounts and sample items. Have one iPhone user and one Android user on separate networks. Keep real stock out of the pilot until the owner reconciles the results.

1. Check home-screen launch, language switching, text size, keyboard access and camera permission on each phone. Deny the camera once, then use an uploaded photo or search. Try similar packages and a carton label during a sale.
2. Run the [two-person stock example](#reverse-a-mistake). Confirm 142 after both sales and 143 after reversing one. Repeat [simultaneous sales](#when-two-sales-overlap) and [connection loss](#if-the-connection-drops) using test items.
3. Close and reopen both apps. Confirm balances match, a disabled account loses access, and a forwarded link opens sign-in. After a controlled update, relaunch both home-screen icons and check for the new version without losing history.
4. Have the Admin [save and verify a backup](#back-up-at-closing-time) from each phone. Rehearse a separate restore and confirm the owner knows which later changes would need to be recorded again.
5. Check usage and availability on the actual host, including a period without service. Compare the final inventory with a physical count and resolve discrepancies before planning a cutover.

## Try one complete delivery and sale

1. Choose **Try a sample product / Essayer avec un exemple** and select the 500 ml oil picture. You can also use **Add / Ajouter** with a barcode or a local test photo.
2. Enter a product name including its size, **120** whole items and the per-item price **6.50** or **6,50**. Confirm adding 120 units.
3. Choose **Sell / Vendre** and open **Trial samples / Exemples pour l’essai**. Choose the 500 ml image again. Check the suggested product and size. The app must leave the count unchanged until you explicitly confirm.
4. As Staff, sell **3** items at €6.50 each. Check the €19.50 total, then confirm. All three roles should see **117**. Open the product to see who recorded the receipt and sale. Switch languages or refresh and verify the count. Only Admin and Manager should see **Price and stock**.

## Receive five cartons in one entry

1. Choose **Add / Ajouter** and scan the code on one bottle. For a test, open **Trial samples / Exemples pour l’essai** and choose **Bottle code / Code bouteille**. Use a distinct name that includes the size.
2. Open **Unit and case codes / Codes et carton**. Enter the separate carton code or choose **Read case code from photo / Photo du code carton**. The [test carton label](../public/samples/carton.png) represents `0200000000028`. Enter **24** units per case. If the pack size is unknown, leave both carton fields blank and enter the total individual units.
3. Select **Cases × 24 / Cartons × 24**. Enter **5** cases and **€6.50 per bottle**. Check **5 × 24 = 120 units**, the €780.00 selling value and the projected balance. Switching between cases and units clears the quantity to prevent accidental conversion.
4. Choose **Add 120 units / Ajouter 120 unités**. The saved balance appears above **Add another product / Ajouter un autre produit**. On a repeat delivery the case code selects cases, and the individual code selects units. The saved price stays fixed.
5. For an existing product with an individual code, choose **Link a case / Associer un carton** during a receipt to register a pack size. For an item without an individual code, link it first through **Photo and code / Photo et code**. A cancelled receipt leaves the product unchanged.

When a name resembles an existing product, check the suggested sizes. Choose the matching product to receive more at its saved price, or keep a distinct name for a new variant. Exact name or code collisions block creation. Product photos give suggestions that require a human choice.

## Add or remove multiple units

For a manual adjustment, sign in as Admin or Manager and open the product.

1. Choose **Bulk add / Ajout en lot** or **Bulk remove / Retrait en lot**.
2. Enter the number of units to add or remove and the reason. For example, with 200 in stock, entering 100 under **Bulk remove** previews **200 → 100**.
3. Check the preview and tap **Remove 100 units / Retirer 100 unités**. History shows **Sold · -100** in red for the decrease. The **Stock correction** note gives the reason. The adjustment leaves sales and the unit price unchanged.

The quantity must be a positive whole number. You can remove all remaining units. If someone sells one unit before you confirm, the new preview becomes **199 → 99**. Review the change and confirm again.

For deliveries and sales, everyone including Staff can use **Add / Ajouter** or **Sell / Vendre** and type the total quantity directly. For a sale, tap the number between the minus and plus buttons.

## Sell consecutive items

1. Choose **Sell / Vendre** and scan the individual code, upload a picture or find the product by name. Check the size and name. A carton code cannot sell a whole case. Choose the correct match for a photo.
2. Review the quantity (one by default), EUR price, total and resulting stock. Confirm the sale. Scanning alone never deducts stock.
3. After a live scan, the camera restarts when stock remains. Move the previous label out of view before scanning the same code again. A repeated frame cannot confirm a sale. Use **Back / Retour** to finish. After a photo or manual sale, use **Next sale / Vente suivante**. A sold-out item still appears in inventory with **0**.

## Reverse a mistake

1. As Admin or Manager, open the product and find the original row under **History / Historique**. Check the employee, time, quantity and price. Select **Reverse sale / Annuler la vente**, **Reverse delivery / Annuler la réception** or **Reverse correction / Annuler la correction**.
2. Enter a reason and check the new balance. **Confirm reversal / Confirmer l’annulation** applies the full opposite quantity once. To correct only part of a quantity, use [bulk add or remove](#add-or-remove-multiple-units) instead. A reversal cannot take stock below zero, undo a price edit or reverse another reversal.
3. Use **View original / Voir l’opération initiale** and **Reversed · View details / Annulé · Voir le détail** to follow the two linked rows. Both retain the original unit price. The current selling price stays unchanged. A reversal adjusts inventory only and issues no payment or refund.

For a shared trial, receive 120 bottles at €6.50 and then another 24. Sell one by code and one by photo. Check **142** in both sessions. Change the price to €6.90 and reverse one sale. Check **143** in both sessions, two original sales at €6.50 and one green **Added · +1** entry with the reversal reason.

## When two sales overlap

With 10 units in stock, have two people open a sale for one unit each in separate browser profiles. Confirm both. The first sale leaves 9. The second person sees **9 → 8** and must review the change and confirm once more. Both names and both sales appear in the history. With only one left, the second sale is blocked. A new price also requires confirmation, with the original quantity and updated total displayed.

## If the connection drops

An open app keeps the last confirmed stock visible and disables new saves when it detects a disconnection. It checks for changes on reconnect, on return to the foreground and about every four seconds while visible. An open form keeps its preview until you submit. Review any stock or price conflict before confirming again. Opening the app from scratch needs a connection.

- Reopen this same address in the same browser profile and sign in as the same person. Keep browser storage intact. **Check request / Vérifier la demande** looks up the original transaction. If the server already recorded it, the app shows the saved result and current inventory.
- If the request is still pending, check the product and quantity. Use **Retry save / Réessayer** or **Discard request / Annuler la demande**. The server rechecks stock, price and permissions. If the server cannot be reached, reconnect before continuing. Avoid entering the same sale again.
- An uncommitted request expires after 24 hours. If storage was cleared or you switch devices, check the product history before entering another sale. No changes are made offline. An interruption before preparation finishes cannot affect stock. Leave the form open to retry with the same photo and fields. Closing the form before preparation finishes can lose these unsaved details.

## Add a missing code or update a picture

1. Open a product and choose **Photo and code / Photo et code**. You can scan the individual label, type a missing unit code or use **Choose photo / Choisir une photo**. A picture containing a readable code is used for the code only.
2. To add or replace the visual reference, take a clear front view without a visible code. Check the preview and tap **Save changes / Enregistrer**. The quantity, unit price and movement history stay intact. The local database keeps one resized reference image per item. Sale images are temporary.
3. If several products share a code, check the box to unlink and block it, then save. This blocks reuse in this local inventory. Only flag confirmed shared codes. There is no unblock control in the trial. A code containing only a website homepage is treated as generic automatically. Other links are handled as text and never opened.
4. To check a match, choose **Sell / Vendre** and use a different picture of the same item. Compare the size and name in the suggestions. If no item fits, choose **None of these / Aucun de ces produits**, then search manually or take another photo. Only a confirmed sale deducts stock.

## Back up at closing time

**Admin only.** This is a manual daily task. Wait for staff to finish saving changes and resolve any pending requests. Use synthetic stock during the local trial.

1. Tap your username, then **Encrypted backup / Sauvegarde chiffrée**. A reminder appears here when there is no verified copy from the last 24 hours.
2. Enter a unique backup passphrase twice, at least 16 characters. Keep it in a safe place separate from the backup. A lost passphrase cannot be reset. It stays in the browser during encryption. Keep the Admin sign-in password separate.
3. Optionally select your previous file to reuse matching photos. This needs the same passphrase. Leave it empty for a fresh download or to change the passphrase.
4. Choose **Create backup / Créer la sauvegarde**, then **Download backup / Télécharger le fichier**. Keep the dated `.imbackup` file in a private location under the owner's control separate from the app and phone. During a real pilot, use the device's file picker to save to the agreed location. No automatic transfer or scheduled job runs.
5. Under **Saved backup / Fichier enregistré**, select that saved file, enter its passphrase again and tap **Verify file / Vérifier le fichier**. To return to this check later, choose **Verify existing backup / Vérifier un fichier existant**. The app verifies the encrypted file, photo hashes and match to an export from this shop. The displayed date is when the latest verified snapshot was taken. Downloading alone never updates it.
6. Keep the previous verified copy until the new one passes. If a photo changed during export, access failed or the connection dropped, retry after resolving the problem. A bad file, wrong phrase or mismatch leaves the last verified date unchanged. Unverified receipts can expire after 30 days. This does not prevent offline recovery from a valid file.

Every file is self-contained. It includes the shop name, staff names and roles, product names, unit and carton codes, photo references and JPEGs, prices, balances and committed history including reasons and reversal links. It excludes login secrets, sessions and pending requests. The browser encrypts a catalog and separate JPEG bytes together with AES-256-GCM, using a fresh salt and nonce and PBKDF2-HMAC-SHA256 with 600,000 iterations. The trial processes files in memory and rejects archives above 64 MiB. Check the real device and inventory size before launch. If a full copy cannot be created, keep the last good file and resolve that limit before relying on the app.

## Restore an isolated copy

**Changes after the snapshot will be missing.** A restore is a recovery rehearsal on a trusted development computer. No warehouse computer is needed for routine daily exports. Before any real recovery, pause entries and collect later receipts and sales for reconciliation.

1. Use the [local setup](#run-locally) with the app built. Place the encrypted file in a private location for the restore. From this folder, replace the example path with the actual file path.

```sh
npm --prefix "$PWD" --workspaces=false run restore -- ".cache/your-file.imbackup"
```

2. Enter the backup passphrase and a new Admin password twice when prompted. Input is hidden. The tool creates a new, randomly named PostgreSQL database, replays the ledger, and checks balances, prices, photos and history before committing. A failure leaves the existing inventory untouched. Do not send passphrases in chat or enter them as command arguments.
3. Use the exact `run recovered` command printed by the tool. Open [the recovered copy](http://127.0.0.1:4218/) and check for **Recovered copy / Copie restaurée**. The normal preview stays on port 4217. The recovered database persists locally after stopping the server. Retain its generated database name securely for reopening.
4. Sign in with the archived Admin username and new password. Confirm the shop, unit and carton codes, photos, quantities, original prices, corrections and reversal links. Compare with the last known physical count. The other accounts start disabled. Check each role against the approved staff list, reset the password for each approved employee and enable only those accounts. Test a new sign-in and a sample sale on the isolated copy. Stop it with Ctrl+C.
5. The tool never replaces a running database or promotes a copy. Resolve missing transactions and confirm the owner accepts the resulting counts before any separate cutover. A hosted deployment will need its own recovery rehearsal with real storage and authentication.

## Run locally

Run from the Inventory Manager directory. Tested with Node 24.3, npm 11.4 and PostgreSQL 16.13. Put the matching PostgreSQL tools (including `initdb`, `postgres` and `pg_ctl`) on PATH. Use a regular local user account. Rebuild and restart after edits.

```sh
npm --prefix "$PWD" --workspaces=false ci --ignore-scripts --cache "$PWD/.cache/npm"
npm --prefix "$PWD" --workspaces=false run build
npm --prefix "$PWD" --workspaces=false start
```

The start command launches the local API and serves the build at `http://127.0.0.1:4217/`. It initializes and migrates an isolated PostgreSQL cluster under `.local-db/` on first use. The cluster trusts the local OS account through a private Unix socket, with TCP disabled. Keep this folder private. Never expose this trial via a tunnel or public web server.

Press Ctrl+C to stop the web process. After stopping the app and any tests, stop the project database with the following command.

```sh
npm --prefix "$PWD" --workspaces=false run db:stop
```

## Verify

```sh
npm --prefix "$PWD" --workspaces=false test
PLAYWRIGHT_BROWSERS_PATH="$PWD/.cache/browsers" ./node_modules/.bin/playwright install chromium --only-shell webkit
npm --prefix "$PWD" --workspaces=false run test:browser
```

Build first. Browser tests start the project database if needed and run each journey against a separate disposable database and HTTP listener. They use isolated browser profiles and synthetic media. The [backup tests](../tests/backup.spec.ts) exercise encrypted download, reopening, verification, changed photos, invalid files, isolated restore, access reset and separation of the two databases. The [pilot tests](../tests/pilot.spec.ts) check authenticated installation metadata, signed-out access, camera denial, service interruption and synchronization of changed products. They do not install on real phones. The [team tests](../tests/team.spec.ts) cover shared balances, role changes, password resets and concurrent requests. The [sales tests](../tests/sales.spec.ts) verify two-session sales, original prices, reversal permissions, concurrent and interrupted reversals, offline restrictions and reconnection. The [receiving tests](../tests/receiving.spec.ts) check carton conversion, linking, duplicate suggestions, consecutive receipts and upload failures. The [recovery tests](../tests/recovery.spec.ts) exercise simultaneous sales, interrupted requests, duplicate taps, stale prices and server totals. The test scanner consumes a video stream from a canvas. Physical phone cameras still require testing. The [photo comparison test](../tests/photos.spec.ts) reports the rank of the correct product, number of suggestions and elapsed time. The app compares colour patterns at four rotations after adjusting for light levels. Similar packages and changing backgrounds can still mislead it.

React and TypeScript provide the bilingual screens. ZXing reads codes locally, Lucide supplies icons, and the local Node server commits the count and history together in PostgreSQL. Test graphics are original illustrations. The PNG labels were generated with bwip-js using `npm run samples`. Exact dependency versions are in the lockfile. Vite reports two non-blocking Lucide client directive warnings in the frontend build.

See the [project overview](../README.md) for setup requirements and the scope of the local version.
