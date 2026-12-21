import crypto from 'node:crypto'
import { cookies } from 'next/headers'
import { NextRequest } from 'next/server'
import { UserRole } from '@/types'
import { shouldUseSecureCookie } from './security'

const SESSION_COOKIE_NAME = 'cs_session'

const globalForAuth = globalThis as unknown as {
  __CLUCKLEDGER_EPHEMERAL_SECRET__?: string
  __CLUCKLEDGER_REVOKED_JTIS__?: Map<string, number>
}

function getSessionSecret(): string {
  const configured = (process.env.SESSION_SECRET || '').trim()
  if (configured.length >= 32) {
    return configured
  }
  if (
    process.env.NODE_ENV === 'production' &&
    process.env.NEXT_PHASE !== 'phase-production-build'
  ) {
    throw new Error(
      'SESSION_SECRET must be configured with at least 32 random characters in production.'
    )
  }
  // Ephemeral random secret for non-production local development / unit tests only
  if (!globalForAuth.__CLUCKLEDGER_EPHEMERAL_SECRET__) {
    globalForAuth.__CLUCKLEDGER_EPHEMERAL_SECRET__ = crypto.randomBytes(48).toString('hex')
  }
  return globalForAuth.__CLUCKLEDGER_EPHEMERAL_SECRET__
}

function getRevokedJtis(): Map<string, number> {
  if (!globalForAuth.__CLUCKLEDGER_REVOKED_JTIS__) {
    globalForAuth.__CLUCKLEDGER_REVOKED_JTIS__ = new Map()
  }
  return globalForAuth.__CLUCKLEDGER_REVOKED_JTIS__
}

export function revokeSessionToken(token: string | undefined): void {
  const payload = verifySessionToken(token)
  if (!payload) return
  const store = getRevokedJtis()
  const now = Date.now()
  for (const [jti, exp] of store.entries()) {
    if (exp < now) store.delete(jti)
  }
  store.set(payload.jti, payload.exp)
}

export function isSessionRevoked(jti: string): boolean {
  const store = getRevokedJtis()
  const exp = store.get(jti)
  if (!exp) return false
  if (exp < Date.now()) {
    store.delete(jti)
    return false
  }
  return true
}

export function hashPassword(password: string): string {
  if (typeof password !== 'string' || password.length === 0) {
    throw new Error('Password cannot be empty.')
  }
  const salt = crypto.randomBytes(16).toString('hex')
  const derived = crypto.scryptSync(password, salt, 64).toString('hex')
  return `${salt}:${derived}`
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (typeof password !== 'string' || typeof storedHash !== 'string' || !storedHash) {
    return false
  }
  // Strictly accept salted scrypt hashes only (legacy unsalted SHA-256 rejected)
  const parts = storedHash.split(':')
  if (parts.length !== 2) return false
  const [salt, keyHex] = parts
  if (!salt || !keyHex || !/^[a-f0-9]+$/i.test(salt) || !/^[a-f0-9]+$/i.test(keyHex)) {
    return false
  }
  try {
    const keyBuf = Buffer.from(keyHex, 'hex')
    if (keyBuf.length !== 64) return false
    const derivedBuf = crypto.scryptSync(password, salt, 64)
    if (keyBuf.length !== derivedBuf.length) return false
    return crypto.timingSafeEqual(keyBuf, derivedBuf)
  } catch {
    return false
  }
}

export interface SessionPayload {
  jti: string
  userId: string
  username: string
  role: UserRole
  hotelId: string | null
  iat: number
  exp: number
}

export function signSessionToken(
  userId: string,
  username: string,
  role: UserRole,
  hotelId: string | null,
  rememberMe = false
): string {
  const now = Date.now()
  const ttlMs = rememberMe ? 30 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000
  const payload: SessionPayload = {
    jti: crypto.randomBytes(16).toString('hex'),
    userId,
    username,
    role: role === 'hotel' ? 'hotel' : 'owner',
    hotelId: hotelId || null,
    iat: now,
    exp: now + ttlMs,
  }
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url')
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url')
  return `${encoded}.${sig}`
}

export function verifySessionToken(token: string | undefined): SessionPayload | null {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null
  const parts = token.split('.')
  if (parts.length !== 2) return null
  const [encoded, sig] = parts
  if (!encoded || !sig) return null

  let secret: string
  try {
    secret = getSessionSecret()
  } catch {
    return null
  }

  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(encoded)
    .digest('base64url')

  const sigBuf = Buffer.from(sig)
  const expBuf = Buffer.from(expectedSig)
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null
  }

  try {
    const decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as Partial<SessionPayload>
    if (
      !decoded ||
      typeof decoded.jti !== 'string' ||
      decoded.jti.length < 16 ||
      typeof decoded.userId !== 'string' ||
      !decoded.userId ||
      typeof decoded.username !== 'string' ||
      !decoded.username ||
      (decoded.role !== 'owner' && decoded.role !== 'hotel') ||
      typeof decoded.exp !== 'number' ||
      !Number.isFinite(decoded.exp) ||
      decoded.exp < Date.now()
    ) {
      return null
    }
    if (isSessionRevoked(decoded.jti)) {
      return null
    }
    return {
      jti: decoded.jti,
      userId: decoded.userId,
      username: decoded.username,
      role: decoded.role,
      hotelId: typeof decoded.hotelId === 'string' ? decoded.hotelId : null,
      iat: typeof decoded.iat === 'number' ? decoded.iat : 0,
      exp: decoded.exp,
    }
  } catch {
    return null
  }
}

export function extractRawSessionToken(req?: NextRequest | Request): string | undefined {
  if (req && 'cookies' in req && typeof (req as NextRequest).cookies?.get === 'function') {
    return (req as NextRequest).cookies.get(SESSION_COOKIE_NAME)?.value
  }
  if (req && req.headers) {
    const cookieHeader = req.headers.get('cookie') || ''
    const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE_NAME}=([^;]+)`))
    if (match) {
      try {
        return decodeURIComponent(match[1].trim())
      } catch {
        return match[1].trim()
      }
    }
  }
  return undefined
}

export function getSessionFromRequest(req?: NextRequest | Request): SessionPayload | null {
  return verifySessionToken(extractRawSessionToken(req))
}

export async function getSessionFromCookies(): Promise<SessionPayload | null> {
  try {
    const store = await cookies()
    const token = store.get(SESSION_COOKIE_NAME)?.value
    return verifySessionToken(token)
  } catch {
    return null
  }
}

export const SESSION_COOKIE_CONFIG = {
  name: SESSION_COOKIE_NAME,
  httpOnly: true,
  sameSite: 'lax' as const,
  path: '/',
  rememberMaxAge: 60 * 60 * 24 * 30,
  defaultMaxAge: 60 * 60 * 24,
}

export function buildSessionCookieOptions(req: NextRequest | Request, rememberMe: boolean) {
  return {
    httpOnly: SESSION_COOKIE_CONFIG.httpOnly,
    sameSite: SESSION_COOKIE_CONFIG.sameSite,
    path: SESSION_COOKIE_CONFIG.path,
    secure: shouldUseSecureCookie(req),
    maxAge: rememberMe ? SESSION_COOKIE_CONFIG.rememberMaxAge : SESSION_COOKIE_CONFIG.defaultMaxAge,
  }
}
