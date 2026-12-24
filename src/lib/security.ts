import { NextRequest, NextResponse } from 'next/server'
import { PaymentMode } from '@/types'

// -----------------------------------------------------------------------------
// Headers & Safe Error Handling
// -----------------------------------------------------------------------------
export const PRIVATE_NO_STORE_HEADERS: Record<string, string> = {
  'Cache-Control': 'private, no-store, max-age=0',
  Pragma: 'no-cache',
  'X-Content-Type-Options': 'nosniff',
}

const SENSITIVE_KEY_RE =
  /password|secret|token|apikey|api_key|service_role|authorization|cookie|hash|resetcode|reset_code/i

export function redactLogMeta(value: unknown, depth = 0): unknown {
  if (depth > 4) return '[TRUNCATED]'
  if (value === null || value === undefined) return value
  if (typeof value === 'string') {
    if (value.length > 300) return `${value.slice(0, 300)}...`
    return value
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => redactLogMeta(item, depth + 1))
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SENSITIVE_KEY_RE.test(k) ? '[REDACTED]' : redactLogMeta(v, depth + 1)
    }
    return out
  }
  return String(value)
}

export function logServerError(context: string, err: unknown, meta?: Record<string, unknown>): void {
  const message = err instanceof Error ? err.message : String(err)
  const payload = {
    level: 'error',
    context,
    message: message.slice(0, 500),
    meta: meta ? redactLogMeta(meta) : undefined,
    ts: new Date().toISOString(),
  }
  console.error(JSON.stringify(payload))
}

export function safeJsonError(
  error: unknown,
  fallbackMessage: string,
  status: number,
  context: string,
  exposeValidationMessage = false
): NextResponse {
  if (status >= 500) {
    logServerError(context, error)
    return NextResponse.json(
      { error: fallbackMessage },
      { status, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }
  const msg =
    exposeValidationMessage && error instanceof Error && error.message
      ? error.message.replace(/\[Supabase:[^\]]+\]\s*/g, '').slice(0, 240)
      : fallbackMessage
  return NextResponse.json({ error: msg }, { status, headers: PRIVATE_NO_STORE_HEADERS })
}

// -----------------------------------------------------------------------------
// Rate Limiting (Sliding Window In-Memory Store)
// Note: In multi-instance serverless deployments (Vercel), enforce global limits
// with Redis/Upstash or Vercel WAF in addition to this per-instance limiter.
// -----------------------------------------------------------------------------
interface RateBucket {
  timestamps: number[]
}

const globalForRateLimit = globalThis as unknown as {
  __CLUCKLEDGER_RATE_LIMIT_BUCKETS__?: Map<string, RateBucket>
  __CLUCKLEDGER_RATE_LIMIT_LAST_PRUNE__?: number
}

function getBuckets(): Map<string, RateBucket> {
  if (!globalForRateLimit.__CLUCKLEDGER_RATE_LIMIT_BUCKETS__) {
    globalForRateLimit.__CLUCKLEDGER_RATE_LIMIT_BUCKETS__ = new Map()
  }
  return globalForRateLimit.__CLUCKLEDGER_RATE_LIMIT_BUCKETS__
}

export interface RateLimitResult {
  allowed: boolean
  remaining: number
  retryAfterSeconds: number
}

export function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number
): RateLimitResult {
  const buckets = getBuckets()
  const now = Date.now()

  // Periodically prune stale keys to keep memory bounded
  const lastPrune = globalForRateLimit.__CLUCKLEDGER_RATE_LIMIT_LAST_PRUNE__ || 0
  if (now - lastPrune > 60_000 || buckets.size > 5_000) {
    for (const [k, b] of buckets.entries()) {
      const fresh = b.timestamps.filter((t) => now - t < windowMs)
      if (fresh.length === 0) {
        buckets.delete(k)
      } else {
        b.timestamps = fresh
      }
    }
    globalForRateLimit.__CLUCKLEDGER_RATE_LIMIT_LAST_PRUNE__ = now
  }

  const bucket = buckets.get(key) || { timestamps: [] }
  const active = bucket.timestamps.filter((t) => now - t < windowMs)

  if (active.length >= maxRequests) {
    const oldest = active[0] || now
    const retryAfterSeconds = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000))
    bucket.timestamps = active
    buckets.set(key, bucket)
    return { allowed: false, remaining: 0, retryAfterSeconds }
  }

  active.push(now)
  bucket.timestamps = active
  buckets.set(key, bucket)
  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - active.length),
    retryAfterSeconds: 0,
  }
}

export function resetRateLimitsForTest(): void {
  getBuckets().clear()
}

export function getClientIp(req: NextRequest | Request): string {
  const forwarded = req.headers.get('x-forwarded-for')
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim()
    if (first) return first.slice(0, 64)
  }
  const realIp = req.headers.get('x-real-ip')?.trim()
  if (realIp) return realIp.slice(0, 64)
  return 'unknown'
}

export function rateLimitResponse(retryAfterSeconds: number, message?: string): NextResponse {
  return NextResponse.json(
    {
      error: message || 'Too many requests. Please wait a moment and try again.',
    },
    {
      status: 429,
      headers: {
        ...PRIVATE_NO_STORE_HEADERS,
        'Retry-After': String(retryAfterSeconds),
      },
    }
  )
}

// -----------------------------------------------------------------------------
// CSRF / Same-Origin Protection for State-Changing Requests
// -----------------------------------------------------------------------------
function getAllowedOrigins(): Set<string> {
  const raw = (process.env.ALLOWED_ORIGINS || '').trim()
  const out = new Set<string>()
  if (!raw) return out
  for (const part of raw.split(',')) {
    const clean = part.trim().replace(/\/+$/, '').toLowerCase()
    if (clean) out.add(clean)
  }
  return out
}

export function assertSameOrigin(req: NextRequest | Request): { ok: boolean; reason?: string } {
  const method = req.method.toUpperCase()
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return { ok: true }
  }

  const originHeader = req.headers.get('origin')
  const refererHeader = req.headers.get('referer')
  const sourceHeader = originHeader || refererHeader

  // Non-browser clients (curl/automated backend callers) without Origin/Referer
  // remain gated by HttpOnly cookie auth + strict authentication checks.
  if (!sourceHeader) {
    return { ok: true }
  }

  let sourceOrigin = ''
  let sourceHost = ''
  try {
    const parsed = new URL(sourceHeader)
    sourceOrigin = parsed.origin.toLowerCase()
    sourceHost = parsed.host.toLowerCase()
  } catch {
    return { ok: false, reason: 'Invalid request origin header' }
  }

  const allowedOrigins = getAllowedOrigins()
  if (allowedOrigins.has(sourceOrigin)) {
    return { ok: true }
  }

  const forwardedHost = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim().toLowerCase()
  const hostHeader = req.headers.get('host')?.trim().toLowerCase()
  const expectedHost = forwardedHost || hostHeader

  if (!expectedHost) {
    return { ok: false, reason: 'Missing host header for origin check' }
  }

  if (sourceHost === expectedHost) {
    return { ok: true }
  }

  return { ok: false, reason: 'Cross-origin state-changing request rejected' }
}

// -----------------------------------------------------------------------------
// Input Validation & Sanitization Helpers
// -----------------------------------------------------------------------------
export const VALID_PAYMENT_MODES: PaymentMode[] = ['Cash', 'UPI', 'Bank Transfer', 'Credit']
export const VALID_HOTEL_PAYMENT_MODES: PaymentMode[] = ['Cash', 'UPI', 'Bank Transfer']

export function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== 'string') return false
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  if (m < 1 || m > 12 || d < 1 || d > 31) return false
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

export function isValidId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{3,80}$/.test(value)
}

export function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return ''
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, maxLen)
}

export function isValidFiniteNumber(value: unknown, min: number, max: number): value is number {
  const num = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(num) && num >= min && num <= max
}

export function isValidPhone(value: unknown): boolean {
  if (typeof value !== 'string') return false
  const clean = value.trim()
  if (clean.length < 7 || clean.length > 20) return false
  return /^[0-9+\-\s()]+$/.test(clean)
}

export function isValidPaymentMode(value: unknown, allowCredit = true): value is PaymentMode {
  if (typeof value !== 'string') return false
  const list = allowCredit ? VALID_PAYMENT_MODES : VALID_HOTEL_PAYMENT_MODES
  return list.includes(value as PaymentMode)
}

/**
 * Neutralizes spreadsheet formula injection (CSV/XLSX) by prefixing dangerous
 * leading characters with an apostrophe when exporting untrusted text cells.
 */
export function neutralizeSpreadsheetFormula(value: string): string {
  const text = String(value ?? '')
  if (/^[=+\-@\t\r]/.test(text)) {
    return `'${text}`
  }
  return text
}

// -----------------------------------------------------------------------------
// Magic-Byte File Signature Validation for Uploaded Payment Receipts
// -----------------------------------------------------------------------------
export type AllowedReceiptExt = '.png' | '.jpg' | '.jpeg' | '.webp' | '.pdf'

export function validateReceiptSignature(
  buffer: Buffer,
  ext: string
): { valid: boolean; detectedMime?: string; reason?: string } {
  if (!buffer || buffer.length < 12) {
    return { valid: false, reason: 'Receipt file is too small or corrupted.' }
  }

  const normalizedExt = ext.toLowerCase()
  const isPng =
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a

  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff

  const isWebp =
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'

  const isPdf = buffer.subarray(0, 5).toString('ascii') === '%PDF-'

  if (normalizedExt === '.png') {
    return isPng
      ? { valid: true, detectedMime: 'image/png' }
      : { valid: false, reason: 'File contents do not match a valid PNG image.' }
  }
  if (normalizedExt === '.jpg' || normalizedExt === '.jpeg') {
    return isJpeg
      ? { valid: true, detectedMime: 'image/jpeg' }
      : { valid: false, reason: 'File contents do not match a valid JPEG image.' }
  }
  if (normalizedExt === '.webp') {
    return isWebp
      ? { valid: true, detectedMime: 'image/webp' }
      : { valid: false, reason: 'File contents do not match a valid WEBP image.' }
  }
  if (normalizedExt === '.pdf') {
    return isPdf
      ? { valid: true, detectedMime: 'application/pdf' }
      : { valid: false, reason: 'File contents do not match a valid PDF document.' }
  }

  return { valid: false, reason: 'Unsupported receipt file type.' }
}

// -----------------------------------------------------------------------------
// Cookie Security & Environment Validation
// -----------------------------------------------------------------------------
export function shouldUseSecureCookie(req?: NextRequest | Request): boolean {
  if (process.env.VERCEL === '1') return true
  if (req) {
    const proto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase()
    if (proto === 'https') return true
    try {
      const url = new URL(req.url)
      if (url.protocol === 'https:') return true
      if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') return false
    } catch {
      // Fall through to NODE_ENV check
    }
  }
  return process.env.NODE_ENV === 'production'
}

/**
 * Resolves the canonical public base URL for auth callbacks & password reset links.
 * Never hardcodes localhost in production.
 */
export function getAppBaseUrl(req?: NextRequest | Request): string {
  const configured = (
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    ''
  )
    .trim()
    .replace(/\/+$/, '')
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured
  }

  if (req) {
    const forwardedHost = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim()
    const host = forwardedHost || req.headers.get('host')?.trim()
    if (host && !host.startsWith('0.0.0.0')) {
      const protoHeader = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase()
      const isLocalHost = host.startsWith('localhost') || host.startsWith('127.0.0.1')
      const proto = protoHeader || (isLocalHost ? 'http' : 'https')
      return `${proto}://${host}`
    }
    try {
      const parsed = new URL(req.url)
      if (parsed.origin && !parsed.hostname.includes('0.0.0.0')) {
        return parsed.origin
      }
    } catch {
      // Fall through
    }
  }

  const vercelProd = (process.env.VERCEL_PROJECT_PRODUCTION_URL || '').trim()
  if (vercelProd) return `https://${vercelProd.replace(/^https?:\/\//i, '').replace(/\/+$/, '')}`

  const vercelUrl = (process.env.VERCEL_URL || '').trim()
  if (vercelUrl) return `https://${vercelUrl.replace(/^https?:\/\//i, '').replace(/\/+$/, '')}`

  return 'http://localhost:3000'
}

export function validateEnvironmentSummary(): {
  mode: 'supabase' | 'sqlite'
  warnings: string[]
} {
  const warnings: string[] = []
  const hasUrl = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL?.startsWith('http'))
  const hasPub = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  )
  const hasService = Boolean(
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY
  )

  const mode = hasUrl && hasPub && hasService ? 'supabase' : 'sqlite'

  if (mode === 'sqlite' && process.env.NODE_ENV === 'production') {
    const secret = (process.env.SESSION_SECRET || '').trim()
    if (secret.length < 32) {
      warnings.push('SESSION_SECRET should be set to at least 32 random characters in production.')
    }
  }
  if (hasUrl && (!hasPub || !hasService)) {
    warnings.push('Supabase configuration is partial; verify public and server-only env variables.')
  }
  return { mode, warnings }
}
