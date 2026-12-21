# CluckLedger — Deployment & Production Operations Guide

> **Safety notice**: Never commit `.env.local`, `data/*.db`, or service-role credentials to GitHub. Do not overwrite production databases without verifying backups and migration scripts first.

## 1. Prerequisites
- Node.js 22+ (with built-in `node:sqlite` for isolated tests/migration script)
- A Supabase project (`jvjzzictrhxbtkvnekvl` or target production project)
- A Vercel project connected to the GitHub repository (`Harish2878/cluckledger-new`, branch `main`)

## 2. Database Setup / Pending Migration
For a **brand-new** Supabase project, execute in **Supabase Dashboard → SQL Editor**:
1. `supabase/schema.sql` (includes migrations `001`–`005` consolidated)

For the **existing** live Supabase project (`jvjzzictrhxbtkvnekvl`, which already has `001`–`004` applied):
- Review and run `supabase/migrations/005_security_hardening_and_audit_logs.sql` in **Supabase Dashboard → SQL Editor** once authorized.
  - This is strictly additive and non-destructive: adds `public.audit_logs`, deduplication indexes, and tightens least-privilege `GRANT`/`REVOKE` rules (including revoking `DELETE` on `public.payments` from `authenticated`).

## 3. Environment Variables (Vercel Project Settings)
Configure all required variables for **Production** (and Preview/Development if used):

| Variable Name | Visibility | Required | Description |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Public | Yes | Supabase Project URL (`https://<ref>.supabase.co`) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Public | Yes | Supabase publishable/anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | **Server-only** | Yes | Supabase secret / `service_role` key |
| `SESSION_SECRET` | **Server-only** | Recommended (required in SQLite prod mode) | Random 32+ byte secret string |
| `INITIAL_ADMIN_PASSWORD` | **Server-only** | Only for fresh empty DB bootstrap | Strong initial password for `admin` |
| `ALLOWED_ORIGINS` | **Server-only** | Optional | Comma-separated trusted HTTPS origins |

Generate a strong `SESSION_SECRET`:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

## 4. Supabase Auth & Storage Verification
1. **Authentication → URL Configuration**:
   - Site URL: `https://cluckledger-new.vercel.app` (or custom production domain)
   - Redirect URLs: include `https://cluckledger-new.vercel.app/**`
2. **Authentication → Providers**: Email provider enabled; confirm Custom SMTP for reliable recovery codes.
3. **Storage**: Confirm bucket `payment-receipts` exists with `Public = false`, max size `5 MB`, allowed MIME types `image/png`, `image/jpeg`, `image/webp`, `application/pdf`.

## 5. Deployment Verification
After pushing to `main` (only when authorized to deploy):
1. Verify Vercel build succeeds (`npm run build`).
2. Check health endpoint: `GET https://<domain>/api/health` → `200 {"status":"ok","provider":"supabase"}`.
3. Verify unauthenticated request to `/api/dashboard` returns `401`.
4. Verify security headers (`Content-Security-Policy`, `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`).
5. Confirm Shop Owner login, Daily Paper Rate update, Hotel Portal real-time sync, and receipt download work.

## 6. Rollback Procedure
- **Application rollback**: Vercel Dashboard → Deployments → select prior verified deployment → **Promote to Production** (or `git revert` commit on `main`).
- **Local pre-hardening recovery tag**: `recovery/pre-hardening-2026-12-19` points to commit `820741a`.
- **Database rollback**: Migration `005` is additive; if rollback is required, `DROP TABLE IF EXISTS public.audit_logs;` does not impact `hotels`, `bills`, `bill_items`, `payments`, or `daily_rates`.
