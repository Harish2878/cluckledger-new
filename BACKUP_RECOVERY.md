# CluckLedger — Backups, Data Export & Disaster Recovery

> No paid backup service has been enabled. This document outlines free/built-in and recommended recovery strategies.

## 1. Recovery Objectives (Baseline)
- **Local Git recovery point**: Tag `recovery/pre-hardening-2026-12-19` (`820741a`).
- **Application code**: Version-controlled on GitHub (`Harish2878/cluckledger-new`, excluding `.env.local` and `data/`).
- **Local SQLite backup**: `data/chicken_shop.db` remains preserved locally (never modified by tests or migrations).

## 2. Database Backups
### Free-Tier / Manual Procedure (Immediate)
- **Weekly SQL dump** using `pg_dump` (from Supabase Direct Connection string — keep password strictly private):
  ```bash
  pg_dump --format=custom --no-owner --no-privileges "$SUPABASE_DB_URL" -f "cluckledger_$(date +%Y-%m-%d).dump"
  ```
- Encrypt offline backups at rest (e.g., `age`, `gpg`, or encrypted cloud vault / BitLocker) and store off-site with 90-day+ retention.
- **Excel accounting export**: Shop Owner can export daily/weekly/monthly/custom reports via **Reports → Export Excel** for human-readable financial backups.

### Paid Automated Option (Requires Approval)
- Upgrading Supabase to **Pro** enables automated daily database backups (7-day retention) and optional **Point-in-Time Recovery (PITR)** add-on.

## 3. Storage (`payment-receipts`) Backups
- Supabase PostgreSQL backups do **not** include binary objects inside Storage buckets.
- Periodically download objects from `payment-receipts` into an encrypted archive using the Supabase CLI or an offline server-side script with `SUPABASE_SERVICE_ROLE_KEY`.

## 4. Accidental Deletion & Data Retention Protection
- Manual **Delete Payment** is permanently removed from both portals and APIs (`DELETE /api/payments/[id]` returns `405`, and migration `005` revokes `DELETE` on `public.payments` from `authenticated`).
- Historical invoices store hotel name/address/mobile/discount snapshots so deleting a hotel record does not erase past bills.
- **Suggested Retention**: Financial invoices, payment records, opening balance audit logs, and `audit_logs`: retain minimum **7–8 years** per standard Indian commercial accounting practices (verify with your CA).

## 5. Isolated Recovery Test Procedure
1. Provision a fresh local PostgreSQL container or staging Supabase project.
2. Restore the latest encrypted dump via `pg_restore --clean --if-exists`.
3. Run schema checks and row-count reconciliation against `hotels`, `bills`, `bill_items`, `payments`, and `hotel_opening_balance_history`.
4. Verify application startup and balance calculations before touching production.

## 6. Safe SQLite → Supabase Migration
- `scripts/migrate-sqlite-to-supabase.mjs --dry-run` opens SQLite strictly `readOnly: true`, never migrating legacy password hashes, and preserving live daily paper rates.
