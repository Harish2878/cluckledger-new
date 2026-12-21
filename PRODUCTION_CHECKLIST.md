# CluckLedger — Production Readiness Checklist

Use this checklist before onboarding additional paying hotels onto production.

## Code & Security Hardening (Local Repo)
- [x] Git recovery tag created (`recovery/pre-hardening-2026-12-19`).
- [x] Zero `localStorage` / `sessionStorage` / `IndexedDB` authoritative storage.
- [x] Zero `dangerouslySetInnerHTML`, `innerHTML`, `eval()`, or `new Function()`.
- [x] Hardcoded fallback `SESSION_SECRET` and production `'admin123'` seed fallback removed.
- [x] Salted `scrypt` only in SQLite mode (legacy unsalted SHA-256 removed).
- [x] CSRF same-origin check (`assertSameOrigin`) on state-changing API routes.
- [x] Sliding-window rate limiting on login, forgot-password, reset-password, and mutations.
- [x] Anti-enumeration generic responses on `forgot-password`; reset codes never returned in production.
- [x] Mass-assignment protection on `PUT /api/hotels/[id]`.
- [x] Magic-byte file signature validation + orphaned upload cleanup on receipt uploads.
- [x] Strict receipt download authorization + `nosniff` + `no-store` + `path.resolve` containment check.
- [x] Excel formula injection neutralization on `/api/reports?export=excel`.
- [x] HTTP security headers configured in `next.config.mjs` (CSP, HSTS, X-Frame-Options, X-Content-Type-Options, Referrer-Policy, Permissions-Policy).
- [x] Payment delete button & `DELETE` API route absent; duplicate payment prevention active.
- [x] Minimal `/api/health` endpoint added.
- [ ] Run isolated test suite (`npm test`) and verify 0 failures *(in progress — see `TEST_REPORT.md`)*.
- [ ] Configure ESLint (`eslint.config.*`) so `npm run lint` runs non-interactively in CI.

## Manual Production Actions (Requires Owner Authorization)
- [ ] Review and execute `supabase/migrations/005_security_hardening_and_audit_logs.sql` in Supabase SQL Editor.
- [ ] Confirm `SESSION_SECRET` (32+ random bytes) and `INITIAL_ADMIN_PASSWORD` (if bootstrapping empty DBs) are set in Vercel environment variables.
- [ ] Rotate any default/weak initial Shop Owner password if still in use.
- [ ] Enable MFA (TOTP) for the Shop Owner account in Supabase Auth.
- [ ] Configure Custom SMTP in Supabase Auth for reliable password reset emails.
- [ ] Verify Supabase Auth Site URL & Redirect URLs include your production domain.
- [ ] Configure Upstash Redis / Vercel WAF rate-limiting for global multi-instance protection.
- [ ] Set up scheduled encrypted `pg_dump` + Storage backups and billing alerts in Supabase/Vercel dashboards.
- [ ] Commit, push, and deploy hardened build to Vercel **after approval**.
