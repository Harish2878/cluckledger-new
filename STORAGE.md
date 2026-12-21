# CluckLedger — File Storage Architecture

## 1. Storage Provider
- **Production**: Supabase Storage private bucket `payment-receipts` (`public: false`).
- **Local / Test Mode**: Local filesystem under `${DATA_DIR}/receipts` (or `data/receipts` in dev).

## 2. Bucket Configuration (`supabase/schema.sql`)
- `public`: `false` (no public URLs; all downloads pass through `/api/payments/receipts/[filename]`).
- `file_size_limit`: `5242880` bytes (5 MB).
- `allowed_mime_types`: `image/png`, `image/jpeg`, `image/webp`, `application/pdf`.

## 3. Upload Validation & Safety Pipeline (`src/app/api/payments/route.ts`)
1. Authenticate user and validate CSRF origin + rate limit.
2. Validate **all** payment form fields (`amount`, `paymentDate`, `paymentMode`, `notes`, `transactionRef`) **before** touching storage.
3. Reject empty files and files exceeding 5 MB.
4. Validate file extension and declared MIME type against the allowlist (`.png`, `.jpg`, `.jpeg`, `.webp`, `.pdf`).
5. Run **magic-byte signature verification** (`validateReceiptSignature`):
   - PNG: `89 50 4E 47 0D 0A 1A 0A`
   - JPEG: `FF D8 FF`
   - WEBP: `RIFF....WEBP`
   - PDF: `%PDF-`
6. Generate a randomized filename (`rcpt_<timestamp>_<6 random bytes hex>.<ext>`) and upload with `upsert: false`.
7. If the subsequent DB insert fails (e.g., duplicate payment), delete the uploaded object immediately via `deleteReceiptFromStorage()` / `fs.unlinkSync()` to prevent orphaned files.

## 4. Authorized Download Pipeline (`src/app/api/payments/receipts/[filename]/route.ts`)
1. Require authenticated session (`401` if absent).
2. Validate filename strictly (no path separators, no `..`, allowed extension regex).
3. Resolve payment record in DB; verify `user.role === 'owner' || payment.hotelId === user.hotelId` (`403` otherwise).
4. In local fallback mode, enforce `path.resolve(file).startsWith(path.resolve(dir) + path.sep)`.
5. Return file with:
   - `X-Content-Type-Options: nosniff`
   - `Cache-Control: private, no-store, max-age=0`
   - `Referrer-Policy: no-referrer`
   - `Content-Security-Policy: frame-ancestors 'self'`
   - `Content-Disposition: inline` (or `attachment` when `?download=1`).

## 5. Known Limitations
- Built-in malware/antivirus scanning is not provided on Supabase Storage free tier.
- Thumbnails / image compression are not performed server-side; enforce 5 MB upload cap.
- Storage backup strategy is documented in `BACKUP_RECOVERY.md`.
