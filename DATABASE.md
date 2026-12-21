# CluckLedger — Database Schema & Access Control

## 1. Provider & Monetary Precision
- **Production**: Supabase PostgreSQL (`supabase/schema.sql`, migrations `001`–`005`).
- **Local / Test**: SQLite via `node:sqlite` (`src/lib/sqlite.ts`).
- **Precision rule**: All currency amounts are stored as integer **paise** (`BIGINT` / `INTEGER`), and all weights are stored as integer **grams** (`BIGINT` / `INTEGER`) to prevent floating-point rounding drift.

## 2. Core Tables

| Table | Purpose | Key Constraints / Indexes |
| --- | --- | --- |
| `hotels` | Dynamic hotel customer records, per-KG discount, opening balance | `opening_balance_paise >= 0`, `default_discount_paise >= 0`, `updated_at` trigger |
| `hotel_opening_balance_history` | Immutable audit history of opening balance adjustments | FK `hotel_id -> hotels(id) ON DELETE CASCADE`, index `(hotel_id, created_at DESC)` |
| `users` | App user profile linked 1:1 to `auth.users(id)` | `role IN ('owner','hotel')`, unique `(hotel_id)` where `role='hotel'` |
| `daily_rates` | Single current global paper rate (`id = 1`) | `rate_paise > 0`, dynamic (not hardcoded) |
| `daily_rate_history` | Immutable history of daily rate edits | Index `updated_at DESC` |
| `bill_sequence` | Monotonic invoice numbering (`CS-YYYY-XXXX`) | Updated atomically via `next_bill_seq()` RPC |
| `bills` | Immutable supply invoices with snapshot hotel details | Unique `bill_no`, indexes on `bill_date`, `hotel_id`, `payment_status` |
| `bill_items` | Line items for each invoice | FK `bill_id -> bills(id) ON DELETE CASCADE`, `quantity_grams > 0` |
| `payments` | Hotel submissions & owner-recorded payments | `approval_status IN ('Pending','Approved','Rejected')`, dedup index |
| `app_meta` | Internal application flags | Server-only (`service_role`) |
| `audit_logs` *(migration 005)* | Security & administrative audit trail | Indexes on `created_at`, `action`, `actor_id`; owner `SELECT` only |

## 3. Balance Formula
For every hotel across dashboards, hotel list, bill creation, reports, and hotel portal:

```
totalObligation = openingBalance + sum(bills.finalPayableAmount)
outstandingBalance = max(0, totalObligation - sum(approvedPayments))
advanceCredit = max(0, sum(approvedPayments) - totalObligation)
```

Opening balances never generate duplicate bills.

## 4. Role-Based Access Control (Permission Matrix)

| Resource / Action | Anonymous | Hotel (`role = 'hotel'`) | Shop Owner (`role = 'owner'`) |
| --- | --- | --- | --- |
| `/api/health` | `GET` (200) | `GET` (200) | `GET` (200) |
| Daily Paper Rate | Denied (401) | `GET` current rate only | `GET`, `PUT`/`POST` + history |
| Hotels | Denied (401) | `GET` own hotel only | `GET`, `POST`, `PUT`, `DELETE` |
| Opening Balance & History | Denied (401) | `GET` own hotel history only | `GET`, `PUT` + audit log |
| Bills & Invoices | Denied (401) | `GET` own bills only | `GET`, `POST`, `DELETE` |
| Payments | Denied (401) | `GET` own; `POST` Pending only | `GET` all; `POST` Approved; `PATCH` approve/reject |
| Delete Payments | Denied (401) | Denied (405 / revoked) | Denied (405 / revoked) |
| Receipt Downloads | Denied (401) | `GET` own receipts only | `GET` all receipts |
| Reports & Excel Export | Denied (401) | Denied (403) | `GET` JSON / `.xlsx` |
| Shop Settings | Denied (401) | `GET` read-only | `GET`, `PUT` |
| Audit Logs (`/api/audit-logs`) | Denied (401) | Denied (403) | `GET` paginated |

## 5. Migrations
- `001_initial_schema.sql` — Base tables, triggers, indexes.
- `002_rpc_rls_realtime_storage.sql` — `next_bill_seq()` RPC, RLS helpers/policies, Realtime publication, `payment-receipts` private bucket.
- `003_initial_seed.sql` — Sequence and bootstrap metadata (no hardcoded paper rate).
- `004_hotel_opening_balance.sql` — Additive `opening_balance_paise` column and `hotel_opening_balance_history` table (applied to live Supabase).
- `005_security_hardening_and_audit_logs.sql` — Additive `public.audit_logs`, deduplication index, and least-privilege `GRANT`/`REVOKE` hardening (**pending manual execution on production**).
