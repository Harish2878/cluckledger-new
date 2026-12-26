'use client'

import React, { Suspense, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
} from 'lucide-react'
import CluckLedgerLogo from '@/components/branding/CluckLedgerLogo'
import ThemeToggle from '@/components/theme/ThemeToggle'
import { APP_CHECKOUT_TAGLINE, APP_NAME, APP_TAGLINE } from '@/lib/branding'
import { getSafeBrowserClient } from '@/utils/supabase/client'

function ResetPasswordContent() {
  const router = useRouter()
  const searchParams = useSearchParams()

  const [checking, setChecking] = useState(true)
  const [sessionValid, setSessionValid] = useState(false)
  const [maskedEmail, setMaskedEmail] = useState('')
  const [linkError, setLinkError] = useState('')

  // Reset form
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showNew, setShowNew] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState('')

  // Request new email form (when expired/invalid)
  const [resendIdentifier, setResendIdentifier] = useState('')
  const [resending, setResending] = useState(false)
  const [resendError, setResendError] = useState('')
  const [resendSuccess, setResendSuccess] = useState('')

  useEffect(() => {
    let active = true

    async function inspectRecoveryState() {
      const errQuery = searchParams.get('error')
      const hash = typeof window !== 'undefined' ? window.location.hash : ''
      const hashParams = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : '')
      const hashError = hashParams.get('error_code') || hashParams.get('error')

      if (errQuery || hashError) {
        if (!active) return
        const isExpired =
          String(errQuery || hashError).includes('expired') ||
          String(hashError) === 'otp_expired'
        setLinkError(
          isExpired
            ? 'Your password reset link has expired or was already used. Please request a new reset email below.'
            : 'This password reset link is invalid. Please request a new reset email below.'
        )
        setSessionValid(false)
        setChecking(false)
        return
      }

      // Support implicit hash fragment (#access_token=...&type=recovery) if sent by Supabase
      const accessToken = hashParams.get('access_token')
      const refreshToken = hashParams.get('refresh_token')
      const hashType = hashParams.get('type')
      if (accessToken && refreshToken && hashType === 'recovery') {
        const sb = getSafeBrowserClient()
        if (sb) {
          const { error: setErr } = await sb.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          })
          if (typeof window !== 'undefined') {
            window.history.replaceState({}, '', '/reset-password')
          }
          if (setErr) {
            if (!active) return
            setLinkError(
              'Your password reset link has expired or was already used. Please request a new reset email below.'
            )
            setSessionValid(false)
            setChecking(false)
            return
          }
        }
      }

      try {
        const res = await fetch('/api/auth/recovery-session', { cache: 'no-store' })
        const data = await res.json()
        if (!active) return
        if (res.ok && data.valid) {
          setSessionValid(true)
          setMaskedEmail(data.maskedEmail || '')
        } else {
          setSessionValid(false)
          setLinkError(
            'Your password reset link has expired or is no longer active. Please request a new reset email below.'
          )
        }
      } catch {
        if (!active) return
        setSessionValid(false)
        setLinkError('Unable to verify recovery session. Please request a new reset email below.')
      } finally {
        if (active) setChecking(false)
      }
    }

    inspectRecoveryState()
    return () => {
      active = false
    }
  }, [searchParams])

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault()
    setFormError('')

    if (newPassword.length < 8 || newPassword.length > 128) {
      setFormError('New password must be between 8 and 128 characters.')
      return
    }
    if (newPassword !== confirmPassword) {
      setFormError('New Password and Confirm Password do not match.')
      return
    }

    setSubmitting(true)
    try {
      const res = await fetch('/api/auth/update-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newPassword, confirmPassword }),
      })
      const data = await res.json()
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Could not update password')
      }
      router.replace('/?reset=success')
    } catch (err: any) {
      setFormError(err.message || 'Password reset failed. Please request a new reset email.')
    } finally {
      setSubmitting(false)
    }
  }

  const handleRequestNewEmail = async (e: React.FormEvent) => {
    e.preventDefault()
    setResendError('')
    setResendSuccess('')
    if (!resendIdentifier.trim()) {
      setResendError('Please enter your registered username or email.')
      return
    }
    setResending(true)
    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ usernameOrEmail: resendIdentifier.trim() }),
      })
      const data = await res.json()
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Could not send reset email')
      }
      setResendSuccess(
        data.message ||
          'If an account matches that username or email, a new password reset link has been sent.'
      )
    } catch (err: any) {
      setResendError(err.message || 'Failed to send reset email')
    } finally {
      setResending(false)
    }
  }

  return (
    <div className="min-h-screen w-full flex flex-col md:grid md:grid-cols-12 bg-slate-50 md:bg-white">
      <div
        className="md:col-span-5 relative overflow-hidden flex flex-col items-center justify-center px-5 py-7 sm:px-8 sm:py-10 md:py-12 text-white select-none"
        style={{
          background: 'radial-gradient(circle at 50% 38%, #103268 0%, #071b3b 58%, #021126 100%)',
        }}
      >
        <div className="relative z-10 flex flex-col items-center text-center max-w-sm">
          <div className="p-2.5 sm:p-4 rounded-3xl bg-white/[0.06] border border-white/10 shadow-2xl mb-4 sm:mb-6">
            <CluckLedgerLogo size={88} className="sm:hidden" showRing />
            <CluckLedgerLogo size={132} className="hidden sm:block" showRing />
          </div>
          <h1 className="text-3xl sm:text-5xl font-black tracking-tight text-white">
            {APP_NAME}
          </h1>
          <div className="mt-2 px-3 py-1 rounded-full bg-red-600/95 text-white text-[11px] font-black uppercase tracking-[0.2em]">
            {APP_TAGLINE}
          </div>
          <p className="mt-3 text-xs sm:text-sm text-slate-300 leading-relaxed max-w-xs">
            {APP_CHECKOUT_TAGLINE}
          </p>
        </div>
      </div>

      <div className="md:col-span-7 flex-1 flex items-center justify-center p-5 sm:p-10 bg-slate-50 md:bg-white">
        <div className="w-full max-w-md space-y-6 bg-white md:bg-transparent p-5 sm:p-6 md:p-0 rounded-2xl shadow-sm md:shadow-none border border-slate-200 md:border-none">
          <div className="flex items-center justify-between gap-2">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-[#0b192c]"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Login</span>
            </Link>
            <ThemeToggle showLabelsOnMobile />
          </div>

          {checking ? (
            <div className="py-10 text-center space-y-3">
              <div className="w-8 h-8 border-2 border-[#0b192c] border-t-transparent rounded-full animate-spin mx-auto" />
              <p className="text-xs font-semibold text-slate-500">
                Verifying your password reset session...
              </p>
            </div>
          ) : sessionValid ? (
            <div className="space-y-5">
              <div>
                <h2 className="text-2xl font-black text-[#0b192c] flex items-center gap-2">
                  <KeyRound className="w-5 h-5 text-red-600" />
                  <span>Reset New Password</span>
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  {maskedEmail
                    ? `Create a new password for ${maskedEmail}.`
                    : 'Enter and confirm your new password below.'}
                </p>
              </div>

              {formError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
                  <span>{formError}</span>
                </div>
              )}

              <form onSubmit={handleUpdatePassword} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                    New Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                    <input
                      id="reset-new-password"
                      type={showNew ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Minimum 8 characters"
                      className="w-full pl-10 pr-11 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0b192c]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNew(!showNew)}
                      className="absolute right-3 top-3 text-slate-400 hover:text-slate-700"
                    >
                      {showNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                    Confirm Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                    <input
                      id="reset-confirm-password"
                      type={showConfirm ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter new password"
                      className="w-full pl-10 pr-11 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0b192c]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirm(!showConfirm)}
                      className="absolute right-3 top-3 text-slate-400 hover:text-slate-700"
                    >
                      {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-3.5 bg-[#061831] hover:bg-[#0e2a54] text-white font-bold text-sm rounded-xl shadow-md transition disabled:opacity-50"
                >
                  {submitting ? 'Updating Password...' : 'Save New Password'}
                </button>
              </form>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-red-800 space-y-1.5">
                <div className="font-black text-sm flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                  <span>Reset Link Invalid or Expired</span>
                </div>
                <p className="text-xs leading-relaxed">
                  {linkError ||
                    'Your password reset link has expired or was already used. Please request a new reset email below.'}
                </p>
              </div>

              {resendSuccess && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{resendSuccess}</span>
                </div>
              )}

              {resendError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                  <span>{resendError}</span>
                </div>
              )}

              <form onSubmit={handleRequestNewEmail} className="space-y-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                    Registered Username or Email
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                    <input
                      type="text"
                      required
                      value={resendIdentifier}
                      onChange={(e) => setResendIdentifier(e.target.value)}
                      placeholder="e.g. hotel@example.com or username"
                      className="w-full pl-10 pr-3.5 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0b192c]"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={resending}
                  className="w-full py-3 bg-red-600 hover:bg-red-700 text-white font-bold text-sm rounded-xl shadow-md transition disabled:opacity-50"
                >
                  {resending ? 'Sending Reset Email...' : 'Request New Reset Email'}
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-slate-50">
          <div className="w-8 h-8 border-2 border-[#0b192c] border-t-transparent rounded-full animate-spin" />
        </div>
      }
    >
      <ResetPasswordContent />
    </Suspense>
  )
}
