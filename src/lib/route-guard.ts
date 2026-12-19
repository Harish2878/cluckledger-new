import { NextRequest } from 'next/server'
import { getSessionFromRequest } from './auth'
import { getUserByAuthUid, getUserById } from './db'
import { createSupabaseRouteAuthClient, isSupabaseConfigured } from './supabase'
import { User } from '@/types'

export async function requireAuth(req: NextRequest): Promise<User | null> {
  // When Supabase is configured, validate strictly through Supabase Auth JWT (no legacy cookie/hash fallback)
  if (isSupabaseConfigured()) {
    try {
      const { supabase } = createSupabaseRouteAuthClient(req)
      const { data, error } = await supabase.auth.getUser()
      if (error || !data.user) return null
      return getUserByAuthUid(data.user.id, data.user.email)
    } catch {
      return null
    }
  }

  // Offline local SQLite fallback mode only
  const session = getSessionFromRequest(req)
  if (!session) return null
  return getUserById(session.userId)
}

export async function requireOwner(req: NextRequest): Promise<User | null> {
  const user = await requireAuth(req)
  if (!user || user.role !== 'owner') return null
  return user
}
