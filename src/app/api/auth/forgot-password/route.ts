import { NextRequest, NextResponse } from 'next/server'
import { initiatePasswordReset, isUsingSupabase } from '@/lib/db'

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const usernameOrEmail = String(body.usernameOrEmail || '').trim()
    if (!usernameOrEmail) {
      return NextResponse.json({ error: 'Please enter your username or email address.' }, { status: 400 })
    }

    const result = await initiatePasswordReset(usernameOrEmail, req)
    if (!result.found) {
      return NextResponse.json({ error: 'No account found matching that username or email.' }, { status: 404 })
    }

    if (isUsingSupabase()) {
      return NextResponse.json({
        success: true,
        maskedEmail: result.maskedEmail,
        message: `Supabase recovery code sent to ${result.maskedEmail}.`,
      })
    }

    return NextResponse.json({
      success: true,
      maskedEmail: result.maskedEmail,
      resetCode: result.code,
      message: `Verification code generated for ${result.maskedEmail}.`,
    })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Reset request failed' }, { status: 500 })
  }
}
