# CluckLedger — Automated Verification & Test Report

**Date**: 2026-12-19
**Environment**: Isolated local production build (`next start -H 127.0.0.1 -p 3199`) backed by a synthetic temporary SQLite `DATA_DIR` inside `os.tmpdir()`. Neither `data/chicken_shop.db` nor live Supabase production (`jvjzzictrhxbtkvnekvl`) was modified.

## 1. Check Summary

| Check | Command | Result | Notes |
| --- | --- | --- | --- |
| TypeScript typecheck | `npx tsc --noEmit` | **PASS** (exit `0`) | Zero type errors |
| Production build | `npm run build` | **PASS** (exit `0`) | 17/17 static pages; all API routes compiled cleanly |
| ESLint | `npm run lint` | **NOT CONFIGURED** (exit `1`) | Prompts for initial ESLint config; no ESLint config file exists in repo yet |
| Security & integration suite | `npm test` | **PASS** (`28 passed, 0 failed`) | Runs `scripts/security-and-integration.test.mjs` |

## 2. Automated Test Cases Executed (`28 / 28 PASS`)
1. Health endpoint returns `ok` in isolated `sqlite` mode without leaking secrets.
2. HTTP security headers present (`Content-Security-Policy`, `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy`, `Permissions-Policy`) and `X-Powered-By` disabled.
3. Sensitive API endpoints return `Cache-Control: private, no-store, max-age=0`.
4. Unauthenticated requests to `/api/dashboard`, `/api/hotels`, `/api/bills`, `/api/payments`, `/api/rate`, `/api/reports`, `/api/settings`, `/api/audit-logs`, and `/api/payments/receipts/rcpt_missing.png` return `401`.
5. Cross-origin state-changing login request (`Origin: https://evil-attacker.example`) rejected with `403` (CSRF).
6. Invalid login returns generic `401` message (`"Invalid username or password."`).
7. Forgot password prevents account enumeration (identical `200` message) and never leaks `resetCode` in production mode.
8. Password reset rejects weak passwords (`< 8` characters) with `400`.
9. Owner login succeeds with `HttpOnly`, `SameSite=Lax` cookie and zero leaked password hashes.
10. Tampered session cookie rejected with `401`.
11. Daily paper rate rejects negative and `> 100000` values and accepts valid positive rate (`310`).
12. Dynamic hotel registration supports opening balance (`1500`) and defaults omitted opening balance to `0`.
13. Opening balance update (`1500 -> 2000`) records 2 audit history rows and recalculates outstanding balance.
14. `PUT /api/hotels/[id]` ignores unexpected mass-assignment fields (`id`, `role`, `totalPaid`).
15. Bill creation recalculates totals strictly server-side in integer paise (ignoring spoofed frontend `finalAmount`/`finalPayableAmount`); balance matches `2000 + 2600 - 600 = 4000`.
16. Excel report export (`GET /api/reports?export=excel`) returns valid `.xlsx` with `nosniff` and `no-store` headers.
17. Owner audit logs (`/api/audit-logs`) return recorded events with zero secrets leaked.
18. Hotel A receives `403` on all owner-only routes (`PUT /api/rate`, `POST /api/hotels`, `POST /api/bills`, `GET /api/reports`, `GET /api/audit-logs`, `PUT /api/settings`).
19. Spoofed receipt (`<script>alert(1)</script>` disguised as `.png`) rejected with `400` by magic-byte signature validation.
20. Valid 1×1 PNG upload succeeds (`201`) and duplicate payment submission with identical `transactionRef` is rejected (`400`).
21. Hotel A receives `403` attempting to approve its own payment and `405` attempting `DELETE /api/payments/[id]`.
22. Hotel A can download its own receipt (`200`, `image/png`, `nosniff`, `no-store`).
23. Hotel B is isolated from Hotel A's hotel record (`403`), opening balance history (`403`), bill (`403`), payment (`403`), and receipt (`403`).
24. Path traversal attempt on `/api/payments/receipts/..%2F..%2F.env.local` blocked (`400`/`404`).
25. Owner approval of Hotel A's `₹500` payment recalculates Hotel A's balance to `₹3,500`.
26. Logout revokes local session token immediately (`401` on reuse).
27. Login rate limiter triggers `429 Too Many Requests` with `Retry-After` header.
28. Full server stop + restart against the same temp `DATA_DIR` preserves Hotel A, opening balance `2000`, `1` bill, `1100` approved paid, and `3500` outstanding balance.

## 3. Not Executed / Unverified Here
- **Live Supabase migration `005`**: Intentionally NOT executed on production without explicit owner authorization.
- **Supabase Auth / RLS cross-tenant SQL tests**: Not re-executed against live production Supabase during this hardening pass to avoid intrusive testing on live customer data. Run against a staging Supabase project when available.
- **Multi-device browser visual checks**: Not re-run in this hardening pass; UI layout/branding files were preserved untouched except anti-enumeration message copy in `LoginPage.tsx`.
- **ESLint**: Not configured in repository yet.
