# CluckLedger — System Architecture

## 1. High-Level Overview
CluckLedger is a single responsive full-stack web application serving both the **Shop Owner** dashboard and individual **Hotel Customer** portals from one URL and one backend.

- **Frontend**: Next.js 15 App Router, React 19, Tailwind CSS, Lucide icons, `jspdf` / `jspdf-autotable` for client-side invoice PDFs, `exceljs` for server-side Excel reports.
- **Backend / API**: Next.js Route Handlers (`src/app/api/**`) with centralized auth guards (`src/lib/route-guard.ts`), security helpers (`src/lib/security.ts`), and an async database facade (`src/lib/db.ts`).
- **Primary Cloud Provider (Production)**:
  - **Database**: Supabase PostgreSQL (with RLS, RPC `next_bill_seq()`, Realtime publication)
  - **Authentication**: Supabase Auth (`@supabase/ssr` cookie sessions)
  - **Object Storage**: Supabase Storage private bucket (`payment-receipts`)
  - **Hosting**: Vercel (HTTPS, Edge middleware session refresh, Node.js runtime API routes)
- **Isolated Local / Fallback Mode**: Local SQLite (`node:sqlite`) under `DATA_DIR` / `data/chicken_shop.db` for local offline testing and automated integration tests.

## 2. Data & Request Flow
```
Browser (Owner or Hotel Portal)
  │  HTTPS + HttpOnly Auth Cookies + Same-Origin CSRF check
  ▼
Next.js Middleware (src/middleware.ts)
  │  Refreshes Supabase SSR session cookies
  ▼
Next.js Route Handlers (src/app/api/**)
  ├─ Security layer: assertSameOrigin, checkRateLimit, input validation, safeJsonError
  ├─ Auth/RBAC layer: requireAuth() / requireOwner()
  ├─ Database facade (src/lib/db.ts)
  │    ├─ Supabase configured → src/lib/supabase-db.ts (service_role server-only)
  │    └─ Offline/Test mode   → src/lib/sqlite.ts (node:sqlite)
  ├─ File Storage: magic-byte check → private Supabase Storage / local receipts dir
  └─ Audit Log: recordAuditLog() (secrets redacted)
```

## 3. Real-Time Synchronization
- **Supabase Mode**: Browser subscribes via `@supabase/ssr` client to `postgres_changes` on `daily_rates`, `daily_rate_history`, `bills`, `payments`, `hotels`, and `hotel_opening_balance_history` (RLS filters events per role/hotel).
- **Local SQLite Mode / Fallback**: Server-Sent Events (`/api/rate/stream`) backed by `src/lib/rate-bus.ts` plus a 20-second silent poll fallback.

## 4. Client-Side Storage Usage
- Verified zero usage of `localStorage`, `sessionStorage`, or `IndexedDB` across `src/`. All authoritative state (auth, permissions, rates, balances, bills, payments, settings) resides strictly in the backend database.

## 5. Key Directories
- `src/app/api/` — Authenticated REST API routes & health endpoint
- `src/components/` — Modular UI views (`auth`, `billing`, `bills`, `branding`, `dashboard`, `hotels`, `layout`, `payments`, `portal`, `reports`)
- `src/lib/` — `auth.ts`, `branding.ts`, `calculations.ts`, `db.ts`, `logo-pdf.ts`, `rate-bus.ts`, `route-guard.ts`, `security.ts`, `sqlite.ts`, `supabase.ts`, `supabase-db.ts`
- `src/utils/supabase/` — SSR browser/server/middleware Supabase helpers
- `supabase/` — Consolidated `schema.sql` and numbered migrations `001`–`005`
- `scripts/` — `migrate-sqlite-to-supabase.mjs` and `security-and-integration.test.mjs`
