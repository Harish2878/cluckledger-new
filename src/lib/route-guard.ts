import { NextRequest } from 'next/server'
import { getSessionFromRequest } from './auth'
import { getUserById } from './sqlite'
import { User } from '@/types'

export function requireAuth(req: NextRequest): User | null {
  const session = getSessionFromRequest(req)
  if (!session) return null
  return getUserById(session.userId)
}

export function requireOwner(req: NextRequest): User | null {
  const user = requireAuth(req)
  if (!user || user.role !== 'owner') return null
  return user
}
