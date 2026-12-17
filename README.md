# Logistics Assistant

A small, private web app for managing logistics bookings. Works on Windows laptops, tablets and
phones, installs to the Home Screen as a PWA, stores data in Supabase (PostgreSQL), and backs up
and restores through Excel.

**Stack:** React + TypeScript + Vite · Supabase (Postgres, Auth) · ExcelJS · vite-plugin-pwa · Cloudflare Pages

## Features

- Sign in with email and password (Supabase Auth). Only signed-in users can read or change data (Row Level Security).
- Bookings list with search, status filter and date range. Table on desktop, cards on phones.
- Create, edit and delete bookings at any time. `updated_at` is set automatically on every edit.
- Export to Excel: **all** bookings, the **filtered** list, or **selected** rows. Real Excel dates, frozen header, auto-filter.
- Import from Excel to restore: preview first, row-level error report, rows matched by **Booking No**
  (existing ones updated, new ones added, nothing deleted). A backup of current data downloads automatically before the import runs.

## Booking fields

Defined once in [`src/lib/fields.ts`](src/lib/fields.ts). The form, list, Excel export and Excel import all read from
that file. To add or change a field: edit `fields.ts` and add a SQL migration in `supabase/migrations/`.

## Setup

### 1. Supabase (do this twice: one **dev** project, one **prod** project)

1. Create a project at <https://supabase.com>.
2. SQL Editor: run `supabase/migrations/0001_init.sql`.
3. Authentication > Providers > Email: keep enabled. Authentication > Settings: **turn off "Allow new users to sign up"**.
4. Authentication > Users > **Add user**: create your login (email + password).
5. Project Settings > API: copy the **Project URL** and the **anon public** key.

### 2. Local development

```bash
npm install
cp .env.example .env.development.local   # fill in the DEV project URL + anon key
npm run dev                              # http://localhost:5173
npm test                                 # Excel import/export tests
```

### 3. Cloudflare Pages (production)

1. Push this repo to GitHub.
2. Cloudflare dashboard > Workers & Pages > Create > Pages > Connect to Git > pick the repo.
3. Build command `npm run build`, output directory `dist`.
4. Settings > Environment variables:
   - **Production:** `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (prod project), `VITE_APP_ENV=production`
   - **Preview:** the same keys pointing at the **dev** project, `VITE_APP_ENV=staging`
5. Deploy. `public/_redirects` handles SPA routing; `public/_headers` adds basic security headers.

### Install on a phone

Open the site, then **iPhone/iPad:** Share > Add to Home Screen. **Android (Chrome):** menu > Install app.
**Windows (Edge/Chrome):** install icon in the address bar.

## Secrets

Only the Supabase **anon** key is used in the frontend; it is safe to expose because RLS protects the data.
Never commit `.env*` files (they are git-ignored) and never put the `service_role` key in this app.
