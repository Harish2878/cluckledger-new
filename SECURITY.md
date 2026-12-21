# CluckLedger — Security Posture & Hardening Guide

> Note: No web application can be guaranteed 100% secure. This document records the controls implemented in code, database design, storage, and HTTP headers, plus remaining operational requirements.

## 1. Threat Model & Assets Protected
- **Shop Owner credentials & session tokens** (administrative authority over rates, hotels, bills, payment approvals, and settings).
- **Hotel portal credentials & sessions** (scoped strictly to each hotel's own bills, balances, opening balance history, and receipts).
- **Financial ledger data** (`hotels`, `hotel_opening_balance_history`, `bills`, `bill_items`, `payments`, `daily_rates`, `audit_logs`).
- **Uploaded payment proofs** (UPI screenshots, bank transfer proofs, PDF statements in private `payment-receipts` storage).

## 2. Controls Implemented
### Authentication & Session Security
- **Supabase Auth (primary production mode)**: Server routes verify user identity via `supabase.auth.getUser()` using SSR cookies (`createSupabaseRouteAuthClient`), never trusting frontend-supplied roles or IDs.
- **No hardcoded fallback secrets in production**: `src/lib/auth.ts` rejects missing/short `< 32`-character `SESSION_SECRET` in production when running SQLite mode. `INITIAL_ADMIN_PASSWORD` is required when bootstrapping a brand-new empty DB in production.
- **Salted `scrypt` only (SQLite mode)**: Legacy unsalted SHA-256 verification has been removed; comparisons use `crypto.timingSafeEqual`.
- **Session revocation**: Logout calls `supabase.auth.signOut({ scope: 'global' })` in Supabase mode and revokes token `jti` immediately in SQLite mode.
- **Anti-enumeration & rate limiting**: Login, forgot-password, and reset-password enforce sliding-window rate limits (`429 Too Many Requests` + `Retry-After`) and generic responses. Production builds never return password reset codes in HTTP responses.
- **Reset code protection (SQLite mode)**: Stored as salted `scrypt` hash with 15-minute expiry and 5-attempt lockout.
- **Cookie attributes**: `HttpOnly`, `SameSite=Lax`, and `Secure` on HTTPS/Vercel deployments.

### Authorization & Access Control
- Default-deny authentication checks on every private API route (`/api/*`, excluding `/api/health` and `/api/auth/login|logout|forgot-password|reset-password|session`).
- Backend RBAC via `requireAuth()` / `requireOwner()` — never relying solely on frontend hiding.
- Strict tenant isolation: Hotel accounts are scoped server-side to `user.hotelId` on every hotel, bill, payment, opening-balance history, and receipt query.
- Explicit field allowlists on `PUT /api/hotels/[id]` prevent mass assignment attacks.
- No manual payment deletion endpoint (`DELETE /api/payments/[id]` returns `405`).

### Database Security
- Parameterized SQL statements in SQLite and PostgREST query builders in Supabase (plus `sanitizePostgrestPattern` on search terms).
- Integer **paise** and **grams** arithmetic performed server-side; frontend-calculated totals/discounts are ignored on bill creation.
- **Duplicate payment protection**: Rejects duplicate `transactionRef` (non-rejected) and rapid identical submissions within 30 seconds.
- **Row Level Security (RLS)** enabled across all business tables in `supabase/schema.sql`, plus least-privilege `GRANT`/`REVOKE` hardening in `supabase/migrations/005_security_hardening_and_audit_logs.sql`.
- **Audit logging**: `audit_logs` records administrative and auth events with automatic secret redaction (`redactLogMeta`).

### File Storage Security
- Private bucket (`payment-receipts`, `public: false`, 5 MB limit, explicit MIME allowlist).
- Magic-byte file signature validation (`validateReceiptSignature` for PNG, JPEG, WEBP, PDF) prevents spoofed HTML/SVG/JS uploads.
- Randomized storage keys (`rcpt_<timestamp>_<random12hex>.<ext>`), `upsert: false`, and failed-upload cleanup to avoid orphaned objects.
- Authenticated download route enforces tenant ownership, `path.resolve` containment check, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`, and `Content-Security-Policy: frame-ancestors 'self'`.

### Browser & HTTP Security
Configured in `next.config.mjs`:
- `Content-Security-Policy` (scoped to `'self'` and `https://*.supabase.co` / `wss://*.supabase.co`, `frame-ancestors 'self'`, `base-uri 'self'`, `form-action 'self'`)
- `Strict-Transport-Security: max-age=31536000; includeSubDomains`
- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: SAMEORIGIN`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()`
- `X-DNS-Prefetch-Control: off`, `poweredByHeader: false`
- `Cache-Control: private, no-store, max-age=0` on all `/api/*` endpoints (except SSE stream).

### CSRF & Spreadsheet Injection Defense
- `assertSameOrigin()` checks `Origin` / `Referer` against `Host` and optional `ALLOWED_ORIGINS` on all state-mutating API requests (`POST`, `PUT`, `PATCH`, `DELETE`).
- Excel report export (`GET /api/reports?export=excel`) runs `neutralizeSpreadsheetFormula()` on untrusted text cells to neutralize `=`, `+`, `-`, `@`, tab, and CR prefixes.

## 3. Known Limitations & Recommended Next Steps
1. **Multi-instance rate limiting**: Current `checkRateLimit()` is in-memory per Node.js process. On Vercel multi-region serverless scaling, pair with Upstash Redis or Vercel WAF rate-limiting rules for global enforcement.
2. **CSP `unsafe-inline` / `unsafe-eval`**: Retained in `script-src` / `style-src` for compatibility with Next.js hydration and Tailwind runtime. Moving to nonce-based CSP is a recommended future hardening step.
3. **Database migration 005**: `supabase/migrations/005_security_hardening_and_audit_logs.sql` must be executed in Supabase SQL Editor when authorized to activate `public.audit_logs` and least-privilege `GRANT` revocations on production.
4. **Malware scanning**: Supabase Storage does not include built-in antivirus scanning on upload; consider external AV scanning if accepting untrusted public PDFs.
5. **MFA & OAuth**: Optional Supabase MFA (TOTP) can be enabled for the Shop Owner account in the Supabase Dashboard.
