import { NextRequest } from 'next/server'
import { getSessionFromRequest } from './auth'
import { getUserById } from './db'
import { User } from '@/types'

export async function requireAuth(req: NextRequest): Promise<User | null> {
  const session = getSessionFromRequest(req)
  if (!session) return null
  return await getUserById(session.userId)
}

export async function requireOwner(req: NextRequest): Promise<User | null> {
  const user = await requireAuth(req)
  if (!user || user.role !== 'owner') return null
  return user
}
