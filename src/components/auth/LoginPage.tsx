'use client'

import React, { useEffect, useState } from 'react'
import {
  Eye,
  EyeOff,
  Lock,
  User as UserIcon,
  ArrowRight,
  AlertCircle,
  CheckCircle2,
  KeyRound,
  ArrowLeft,
} from 'lucide-react'
import { User } from '@/types'
import CluckLedgerLogo from '@/components/branding/CluckLedgerLogo'
import ThemeToggle from '@/components/theme/ThemeToggle'
import {
  APP_CHECKOUT_TAGLINE,
  APP_NAME,
  APP_TAGLINE,
} from '@/lib/branding'

interface LoginPageProps {
  onLoginSuccess: (user: User) => void
}

export default function LoginPage({ onLoginSuccess }: LoginPageProps) {
  const [mode, setMode] = useState<'login' | 'forgot' | 'reset'>('login')

  // Login Form
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [rememberMe, setRememberMe] = useState(true)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [successMsg, setSuccessMsg] = useState('')

  useEffect(() => {
    if (typeof window === 'undefined') return
    const sp = new URLSearchParams(window.location.search)
    if (sp.get('reset') === 'success') {
      setSuccessMsg('Password updated successfully! You can now sign in with your new password.')
      window.history.replaceState({}, '', '/')
    }
  }, [])

  // Forgot / Reset Password Form
  const [resetIdentifier, setResetIdentifier] = useState('')
  const [resetCode, setResetCode] = useState('')
  const [generatedDemoCode, setGeneratedDemoCode] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [showNewPassword, setShowNewPassword] = useState(false)

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setSuccessMsg('')
    setLoading(true)

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password, rememberMe }),
      })
      const data = await res.json()
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Invalid username or password')
      }
      onLoginSuccess(data.user)
    } catch (err: any) {
      setError(err.message || 'Sign in failed. Please check your credentials.')
    } finally {
      setLoading(false)
    }
  }

  const handleForgotRequest = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setSuccessMsg('')
    setLoading(true)

    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ usernameOrEmail: resetIdentifier }),
      })
      const data = await res.json()
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Could not locate account')
      }
      setGeneratedDemoCode(data.resetCode || '')
      setSuccessMsg(
        data.message ||
          (data.maskedEmail
            ? `Password reset link sent to ${data.maskedEmail}. Check your email and click the Reset Password link.`
            : 'If an account matches that username or email, a password reset link has been sent to your email.')
      )
      setMode('reset')
    } catch (err: any) {
      setError(err.message || 'Could not initiate password reset')
    } finally {
      setLoading(false)
    }
  }

  const handleResetConfirm = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setSuccessMsg('')
    setLoading(true)

    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          usernameOrEmail: resetIdentifier,
          code: resetCode,
          newPassword,
        }),
      })
      const data = await res.json()
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Password reset failed')
      }
      setSuccessMsg('Password updated! You can now sign in with your new password.')
      setUsername(resetIdentifier)
      setPassword('')
      setResetCode('')
      setNewPassword('')
      setGeneratedDemoCode('')
      setMode('login')
    } catch (err: any) {
      setError(err.message || 'Could not update password')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen w-full flex flex-col md:grid md:grid-cols-12 bg-slate-50 md:bg-white">
      {/* Left Deep Navy Branding Showcase Panel (Compact on Mobile so Login sits above the fold) */}
      <div
        className="md:col-span-5 relative overflow-hidden flex flex-col items-center justify-center px-5 py-7 sm:px-8 sm:py-10 md:py-12 text-white select-none"
        style={{
          background: 'radial-gradient(circle at 50% 38%, #103268 0%, #071b3b 58%, #021126 100%)',
        }}
      >
        {/* Top-Left Red Layered Wave Ribbon */}
        <svg
          viewBox="0 0 300 180"
          className="hidden md:block absolute top-0 left-0 w-44 sm:w-56 h-auto pointer-events-none"
          aria-hidden="true"
        >
          <path d="M0,0 L260,0 C190,48 95,88 0,145 Z" fill="#991b1b" opacity="0.7" />
          <path d="M0,0 L220,0 C155,32 72,62 0,110 Z" fill="#dc2626" />
          <path d="M0,0 L145,0 C95,18 45,35 0,68 Z" fill="#ef4444" opacity="0.85" />
        </svg>

        {/* Bottom Crimson Layered Ribbon Waves */}
        <svg
          viewBox="0 0 500 160"
          preserveAspectRatio="none"
          className="hidden md:block absolute bottom-0 left-0 w-full h-24 sm:h-32 pointer-events-none"
          aria-hidden="true"
        >
          <path
            d="M0,130 C140,110 290,105 500,0 L500,160 L0,160 Z"
            fill="#991b1b"
            opacity="0.75"
          />
          <path
            d="M0,150 C175,130 335,105 500,32 L500,160 L0,160 Z"
            fill="#dc2626"
          />
          <path
            d="M210,160 C320,130 415,100 500,68 L500,160 Z"
            fill="#b91c1c"
            opacity="0.9"
          />
        </svg>

        {/* Centered Modern Silhouette Emblem + CluckLedger + Smart Hotel Billing Identity */}
        <div className="relative z-10 flex flex-col items-center text-center max-w-sm w-full space-y-3 md:space-y-4">
          <div className="p-1.5 md:p-2 rounded-2xl md:rounded-3xl bg-white/10 border border-white/15 shadow-2xl">
            <CluckLedgerLogo size={84} className="md:hidden" />
            <CluckLedgerLogo size={136} className="hidden md:block drop-shadow-[0_14px_30px_rgba(0,0,0,0.45)]" />
          </div>

          <div className="space-y-1.5">
            <h2 className="text-2xl sm:text-3xl md:text-4xl font-black tracking-tight text-white leading-none">
              {APP_NAME}
            </h2>
            <div className="inline-flex items-center px-3.5 py-1 rounded-full bg-red-600 text-white text-[11px] font-extrabold uppercase tracking-wider shadow-lg shadow-red-900/40 border border-red-400/30">
              {APP_TAGLINE}
            </div>
            <p className="text-xs sm:text-sm text-slate-200 font-medium leading-relaxed max-w-xs mx-auto pt-0.5">
              {APP_CHECKOUT_TAGLINE}
            </p>
          </div>
        </div>
      </div>

      {/* Right Clean White Unified Login Panel (Strictly No Role Selection) */}
      <div className="flex-1 md:col-span-7 bg-slate-50 md:bg-white text-slate-900 flex flex-col items-center justify-center p-4 sm:p-8 lg:p-16 relative">
        <div className="w-full max-w-md flex justify-end mb-3 md:mb-4">
          <ThemeToggle showLabelsOnMobile />
        </div>
        <div className="w-full max-w-md bg-white md:bg-transparent p-6 sm:p-8 md:p-0 rounded-3xl md:rounded-none border border-slate-200/80 md:border-0 shadow-lg md:shadow-none">
          {mode === 'login' && (
            <div className="space-y-5">
              <div>
                <div className="inline-flex md:hidden items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-red-50 text-red-700 border border-red-200 text-[10px] font-extrabold uppercase tracking-wider mb-2">
                  {APP_TAGLINE}
                </div>
                <h1 className="text-2xl sm:text-3xl font-black text-[#0b192c] tracking-tight">
                  Welcome Back!
                </h1>
                <p className="text-xs sm:text-sm text-slate-500 mt-1">
                  Please enter your credentials to continue.
                </p>
              </div>

              {error && (
                <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
                  <span>{error}</span>
                </div>
              )}

              {successMsg && (
                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                  <span>{successMsg}</span>
                </div>
              )}

              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label
                    htmlFor="login-username"
                    className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5"
                  >
                    Username
                  </label>
                  <div className="relative">
                    <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                    <input
                      id="login-username"
                      type="text"
                      required
                      autoComplete="username"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="Enter your username"
                      className="w-full pl-10 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0b192c] focus:bg-white transition"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="login-password"
                    className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5"
                  >
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full pl-10 pr-11 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0b192c] focus:bg-white transition"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      title={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-3 p-0.5 text-slate-400 hover:text-slate-700 transition"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {/* Remember Me & Forgot Password Row */}
                <div className="flex items-center justify-between pt-0.5">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-[#061831] focus:ring-[#061831]"
                    />
                    <span>Remember Me</span>
                  </label>

                  <button
                    type="button"
                    onClick={() => {
                      setError('')
                      setSuccessMsg('')
                      setResetIdentifier(username)
                      setMode('forgot')
                    }}
                    className="text-xs font-bold text-red-600 hover:text-red-700 transition"
                  >
                    Forgot Password?
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3.5 bg-[#061831] hover:bg-[#0e2a54] text-white font-bold text-sm rounded-xl shadow-lg shadow-[#061831]/25 transition flex items-center justify-center gap-2 disabled:opacity-50 active:scale-[0.99] mt-2"
                >
                  {loading ? (
                    <span className="inline-flex items-center gap-2">
                      <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      Signing In...
                    </span>
                  ) : (
                    <>
                      <span>Login</span>
                      <ArrowRight className="w-4 h-4 text-red-400" />
                    </>
                  )}
                </button>
              </form>
            </div>
          )}

          {mode === 'forgot' && (
            <div className="space-y-5">
              <button
                type="button"
                onClick={() => {
                  setError('')
                  setSuccessMsg('')
                  setMode('login')
                }}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-[#0b192c]"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to Login
              </button>

              <div>
                <h2 className="text-2xl font-black text-[#0b192c] flex items-center gap-2">
                  <KeyRound className="w-5 h-5 text-red-600" />
                  Forgot Password
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  Enter your registered username or email to generate a 6-digit password reset code.
                </p>
              </div>

              {error && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleForgotRequest} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                    Username or Email
                  </label>
                  <input
                    type="text"
                    required
                    value={resetIdentifier}
                    onChange={(e) => setResetIdentifier(e.target.value)}
                    placeholder="Enter your username or email"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0b192c]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 bg-red-600 hover:bg-red-700 text-white font-bold text-sm rounded-xl shadow-md transition disabled:opacity-50"
                >
                  {loading ? 'Sending Code...' : 'Generate Verification Code'}
                </button>
              </form>
            </div>
          )}

          {mode === 'reset' && (
            <div className="space-y-5">
              <button
                type="button"
                onClick={() => {
                  setError('')
                  setMode('login')
                }}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-[#0b192c]"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to Login
              </button>

              <div>
                <h2 className="text-2xl font-black text-[#0b192c]">Reset Your Password</h2>
                <p className="text-xs text-slate-500 mt-1">{successMsg}</p>
              </div>

              {generatedDemoCode && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  <strong>Verification Code:</strong>{' '}
                  <span className="font-mono font-black text-sm px-2 py-0.5 bg-white rounded border border-amber-300 ml-1">
                    {generatedDemoCode}
                  </span>
                </div>
              )}

              {error && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleResetConfirm} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                    Verification Code
                  </label>
                  <input
                    type="text"
                    required
                    value={resetCode}
                    onChange={(e) => setResetCode(e.target.value)}
                    placeholder="Enter verification code"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0b192c]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                    New Password
                  </label>
                  <div className="relative">
                    <input
                      type={showNewPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Minimum 8 characters"
                      className="w-full px-3.5 pr-10 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0b192c]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword(!showNewPassword)}
                      className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-700"
                    >
                      {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 bg-[#061831] hover:bg-[#0e2a54] text-white font-bold text-sm rounded-xl shadow-md transition disabled:opacity-50"
                >
                  {loading ? 'Updating Password...' : 'Save New Password'}
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
