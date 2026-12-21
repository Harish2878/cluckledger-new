# CluckLedger — Chicken Shop Hotel Billing Management System

CluckLedger is a responsive full-stack web application for poultry shops supplying hotels, providing a unified URL for both the **Shop Owner Dashboard** and individual **Hotel Customer Portals**.

## Key Features
- **Today's Paper Rate**: Dynamic daily rate editable by the Shop Owner with real-time updates to every hotel portal (displaying only Today's Paper Rate, Price per KG, and Last Updated Time).
- **Dynamic Hotel Registration & Opening Balance**: Add new hotels anytime with phone number, login credentials, default discount per KG, and optional opening balance (defaults to `₹0`) with full audit history.
- **Immutable Invoicing & Automatic Balance Math**: Server-side integer **paise** and **grams** calculations (`Outstanding = Opening Balance + New Bills - Approved Payments`, plus Advance Credit when overpaid).
- **Two-Way Payment Workflow**: Hotels submit payments with screenshot/PDF receipts (magic-byte validated, private storage); Shop Owner approves or rejects submissions. Manual payment deletion is intentionally disabled.
- **Reports & Exports**: Daily, weekly, monthly, and custom reports with formula-injection-safe Excel (`.xlsx`) export and printable/downloadable PDF invoices.
- **Responsive Design**: Single codebase adapting automatically to mobile phones, tablets, laptops, and desktops.

## Tech Stack
- **Next.js 15** (App Router, Middleware, Route Handlers)
- **React 19** + **Tailwind CSS** + **Lucide Icons**
- **Supabase** (PostgreSQL + RLS + Auth `@supabase/ssr` + Realtime + private Storage)
- **Local SQLite** (`node:sqlite`) for isolated local development and automated tests
- **Vercel** hosting

## Quick Start (Local Development)
```bash
npm install
cp .env.example .env.local
# Fill NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
# SUPABASE_SERVICE_ROLE_KEY, SESSION_SECRET, and INITIAL_ADMIN_PASSWORD
npm run dev
```

## Build & Test Commands
```bash
npx tsc --noEmit     # TypeScript typecheck
npm run build        # Production Next.js build
npm test             # Isolated security & integration test suite (temp SQLite, port 3199)
npm run start        # Start production server locally
```

## Documentation Index
- [ARCHITECTURE.md](./ARCHITECTURE.md) — System design, data flow, and directories
- [SECURITY.md](./SECURITY.md) — Threat model, security controls, and known limitations
- [DATABASE.md](./DATABASE.md) — Tables, balance formula, RBAC matrix, and migrations
- [STORAGE.md](./STORAGE.md) — Private receipt bucket, magic-byte validation, downloads
- [AUTHENTICATION.md](./AUTHENTICATION.md) — Supabase Auth, sessions, rate limits, recovery
- [DEPLOYMENT.md](./DEPLOYMENT.md) — Step-by-step Vercel & Supabase deployment guide
- [BACKUP_RECOVERY.md](./BACKUP_RECOVERY.md) — Backup strategy, exports, rollback, retention
- [TEST_REPORT.md](./TEST_REPORT.md) — Latest verified automated test & build results
- [PRODUCTION_CHECKLIST.md](./PRODUCTION_CHECKLIST.md) — Go-live verification checklist
- [COST_ESTIMATION.md](./COST_ESTIMATION.md) — Capacity model & INR cost estimates
