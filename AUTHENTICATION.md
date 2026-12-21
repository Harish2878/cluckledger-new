# CluckLedger — Authentication & Session Management

## 1. Providers
- **Production Mode**: **Supabase Auth** (`@supabase/supabase-js` + `@supabase/ssr`).
  - Passwords are managed exclusively by Supabase Auth (`auth.users`); legacy password hashes are never migrated or checked in Supabase mode.
  - Sessions are stored in SSR cookies refreshed by `src/middleware.ts` -> `src/utils/supabase/middleware.ts`.
- **Offline / Isolated Test Mode**: Local SQLite auth using salted `scrypt` (`16-byte` random salt, `64-byte` derived key, `crypto.timingSafeEqual`) and HMAC-SHA256 signed `cs_session` cookies with random `jti` revocation IDs.

## 2. Login, Logout & Password Recovery
- **`POST /api/auth/login`**
  - Same-origin CSRF check + per-IP (`20 / 15m`) and per-IP+user (`10 / 15m`) rate limits.
  - Generic `"Invalid username or password."` error on failure.
  - Writes `login_success` / `login_failed` events to `audit_logs`.
- **`POST /api/auth/logout`**
  - Same-origin CSRF check.
  - Supabase mode: `supabase.auth.signOut({ scope: 'global' })` (revokes refresh/sessions).
  - SQLite mode: revokes token `jti` immediately and clears `cs_session` cookie.
- **`POST /api/auth/forgot-password`**
  - Rate limited (`5 / 15m` per IP).
  - Always returns a generic `200` message regardless of whether the account exists (prevents account enumeration).
  - Never returns reset codes in HTTP responses when `NODE_ENV=production`.
- **`POST /api/auth/reset-password`**
  - Rate limited (`10 / 15m` per IP).
  - Enforces password length `8–128` characters.
  - SQLite mode stores reset code as salted `scrypt` hash with 15-minute expiry and 5-attempt lockout.
- **`GET /api/auth/session`**
  - Returns `{ authenticated, user }` with `Cache-Control: private, no-store`.

## 3. Server-Side Identity Verification
Every protected API route calls `requireAuth(req)` or `requireOwner(req)` (`src/lib/route-guard.ts`):
- In Supabase mode, validates JWT strictly via `supabase.auth.getUser()` and maps `auth_user_id` to `public.users`. Email fallback linking only occurs when `byEmail.auth_user_id` is empty.
- In SQLite mode, verifies HMAC signature (timing-safe), checks expiry, checks `jti` revocation list, and loads the user from DB.

## 4. Recommended Manual Auth Hardening (Supabase Dashboard)
- Enable **MFA (TOTP)** on the Shop Owner account.
- Configure **Site URL** and **Redirect URLs** for `https://cluckledger-new.vercel.app`.
- Configure **Custom SMTP** for reliable password-recovery emails in production.
- Review Supabase Auth rate limits under **Authentication → Rate Limits**.
