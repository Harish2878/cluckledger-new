import { NextRequest, NextResponse } from 'next/server'
import { completePasswordReset } from '@/lib/db'

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const usernameOrEmail = String(body.usernameOrEmail || '').trim()
    const code = String(body.code || '').trim()
    const newPassword = String(body.newPassword || '')

    if (!usernameOrEmail || !code || !newPassword) {
      return NextResponse.json({ error: 'All fields are required.' }, { status: 400 })
    }

    const res = await completePasswordReset(usernameOrEmail, code, newPassword, req)
    if (!res.success) {
      return NextResponse.json({ error: res.error || 'Could not reset password' }, { status: 400 })
    }

    return NextResponse.json({ success: true, message: 'Password updated successfully. You can now sign in.' })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Password reset failed' }, { status: 500 })
  }
}
