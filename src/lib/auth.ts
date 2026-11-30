import crypto from 'node:crypto'
import { cookies } from 'next/headers'
import { NextRequest } from 'next/server'
import { UserRole } from '@/types'

const SESSION_COOKIE_NAME = 'cs_session'
const SESSION_SECRET =
  process.env.SESSION_SECRET || 'chicken-shop-hotel-billing-secret-key-2026-india'

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex')
  const derived = crypto.scryptSync(password, salt, 64).toString('hex')
  return `${salt}:${derived}`
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash) return false
  if (storedHash.includes(':')) {
    const [salt, keyHex] = storedHash.split(':')
    const keyBuf = Buffer.from(keyHex, 'hex')
    const derivedBuf = crypto.scryptSync(password, salt, 64)
    if (keyBuf.length !== derivedBuf.length) return false
    return crypto.timingSafeEqual(keyBuf, derivedBuf)
  }
  // Fallback for raw SHA-256 hashes
  const sha = crypto.createHash('sha256').update(password).digest('hex')
  return sha === storedHash
}

export interface SessionPayload {
  userId: string
  username: string
  role: UserRole
  hotelId: string | null
  exp: number
}

export function signSessionToken(
  userId: string,
  username: string,
  role: UserRole,
  hotelId: string | null,
  rememberMe = false
): string {
  const ttlMs = rememberMe ? 30 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000
  const payload: SessionPayload = {
    userId,
    username,
    role,
    hotelId,
    exp: Date.now() + ttlMs,
  }
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url')
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url')
  return `${encoded}.${sig}`
}

export function verifySessionToken(token: string | undefined): SessionPayload | null {
  if (!token || !token.includes('.')) return null
  const [encoded, sig] = token.split('.')
  if (!encoded || !sig) return null

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url')

  const sigBuf = Buffer.from(sig)
  const expBuf = Buffer.from(expectedSig)
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null
  }

  try {
    const decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as SessionPayload
    if (!decoded.userId || decoded.exp < Date.now()) {
      return null
    }
    return decoded
  } catch {
    return null
  }
}

export function getSessionFromRequest(req?: NextRequest | Request): SessionPayload | null {
  if (req && 'cookies' in req && typeof (req as NextRequest).cookies?.get === 'function') {
    const token = (req as NextRequest).cookies.get(SESSION_COOKIE_NAME)?.value
    return verifySessionToken(token)
  }

  if (req && req.headers) {
    const cookieHeader = req.headers.get('cookie') || ''
    const match = cookieHeader.match(new RegExp(`${SESSION_COOKIE_NAME}=([^;]+)`))
    if (match) {
      return verifySessionToken(decodeURIComponent(match[1].trim()))
    }
  }

  return null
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
}
