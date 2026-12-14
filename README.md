# Pamir Inventory

A bilingual inventory app built for a small shop and warehouse in France. The team shares one stock count and can switch between French and English.

Scan a barcode or QR code, upload a product photo, or search by name. Add an entire delivery at once, then record sales as items leave the shop. Each sale updates the shared balance and keeps the original selling price in euros.

Search products, filter by category and sort by recent changes, name, stock or price. Admins can open **Profile & settings → Settings → Sales and stock** to review daily, weekly or monthly sales in Paris time, available units and their current selling value.

- **Staff** can add products, receive stock and record sales.
- **Managers** can also edit product names, categories and barcodes, archive or restore products, correct quantities, change prices and reverse mistakes.
- **Admins** manage team access and can download encrypted backups with product photos.

## Project layout

The app shell lives in [src](src). Its three folders cover [stock](src/stock), [photos and scanning](src/photos) and [settings](src/settings). The local server and [Cloudflare entry point](functions) use the same [API](server/api.ts) and [database scripts](server/sql).

## Private deployment

The hosted build uses Cloudflare Pages Functions and Supabase Auth, PostgreSQL and private Storage. Follow the [deployment checklist](docs/deploy.md) before sharing the link. The hosted backup job runs at 22:00 Paris time and keeps the seven latest verified copies in a separate private bucket. [Manual exports](docs/guide.md#back-up-at-closing-time) are available on both hosted and local installations.

## Run locally

Use Node.js 24, npm and PostgreSQL 16 on macOS or Linux. Make sure `initdb`, `pg_ctl` and `postgres` are on your PATH. Run as a regular user.

```sh
npm ci
npm run build
npm start
```

Open [Pamir Inventory](http://127.0.0.1:4217/) and create the first Admin account. The app starts its own local PostgreSQL database. Use sample products and keep this development server private.

## Check changes

Run `npm run check` for formatting, TypeScript and rule tests. After the [browser setup](docs/guide.md#verify), run `npm run verify` for those checks plus the simulated cloud tests, local build and mobile browser suite. Neither command deploys anything.

See the [user guide](docs/guide.md) for camera capture, [phone installation and pilot checks](docs/guide.md#install-on-a-phone), backups and tests.
