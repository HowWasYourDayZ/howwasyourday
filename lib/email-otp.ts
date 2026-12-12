import type { SupabaseClient } from '@supabase/supabase-js'
import { logger } from '@/lib/logger'

// Email one-time-code sign-in (PROJECT.md §8.1, docs/EMAIL_OTP.md).
// Supabase Auth generates, sends (Resend SMTP) and verifies the code.

/** Server-side switch; the page reads NEXT_PUBLIC_EMAIL_OTP_ENABLED too. */
export const emailOtpEnabled = () => process.env.NEXT_PUBLIC_EMAIL_OTP_ENABLED === 'true'

const EMAIL_RE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[a-z]{2,}$/i

export function normaliseEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const e = raw.trim().toLowerCase()
  if (e.length < 6 || e.length > 254 || !EMAIL_RE.test(e)) return null
  return e
}

/** Supabase email codes are digits; length is set in Auth settings (6–10). */
export function normaliseCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const c = raw.replace(/\s/g, '')
  return /^\d{6,10}$/.test(c) ? c : null
}

/** Scrubbed form an ADMIN deletion leaves in users.email (app/api/account scrubUserData). */
export const bannedEmailMarker = (email: string) => `DELETE:${email}`

/** true = an admin deleted/banned this email; null = DB error (fail closed). */
export async function isBannedEmail(admin: SupabaseClient, email: string): Promise<boolean | null> {
  const { data, error } = await admin.from('users').select('is_suspended').eq('email', bannedEmailMarker(email))
  if (error) { logger.error('isBannedEmail: DB error', { error: error.message }); return null }
  return (data ?? []).some(r => r.is_suspended)
}

/** The public.users id currently holding this (verified) email, if any. */
export async function userIdByEmail(admin: SupabaseClient, email: string): Promise<string | null> {
  const { data } = await admin.from('users').select('id').eq('email', email).limit(1)
  return (data?.[0]?.id as string | undefined) ?? null
}

export function clientIp(headers: Headers): string {
  const fwd = (headers.get('x-forwarded-for') ?? '').split(',').map(s => s.trim()).filter(Boolean)
  return fwd[0] ?? headers.get('x-real-ip') ?? 'unknown'
}

/** Map Supabase Auth errors from send/verify to a user-facing message + status. */
export function authErrorResponse(err: { message?: string; status?: number; code?: string }, kind: 'send' | 'verify'): { error: string; status: number } {
  const msg = `${err.code ?? ''} ${err.message ?? ''}`
  if (/rate|too many|security purposes|seconds/i.test(msg)) {
    return { error: 'Please wait a minute before asking for another code.', status: 429 }
  }
  if (/already.*(registered|exists)|email_exists/i.test(msg)) {
    return { error: 'That email address is already used by another How Was Your Day account. Sign in with it instead.', status: 409 }
  }
  if (kind === 'verify' && /expired|invalid|otp/i.test(msg)) {
    return { error: 'That code is wrong or has expired. Check it, or ask for a new one.', status: 401 }
  }
  if (/banned/i.test(msg)) {
    return { error: 'Your account has been suspended. Please contact support to appeal.', status: 403 }
  }
  return { error: kind === 'send' ? 'Could not send the code. Please try again.' : 'Could not verify that code. Please try again.', status: 500 }
}
