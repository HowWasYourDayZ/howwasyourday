import { NextRequest, NextResponse } from 'next/server'
import { createServerSupabaseClient, createAdminClient } from '@/lib/supabase-server'
import { checkRateLimitStrict } from '@/lib/rate-limit'
import { ensureUserRow } from '@/lib/ensure-user-row'
import { recordSensitiveDataConsent } from '@/lib/consent-record'
import { isAdminContact } from '@/lib/require-admin'
import { suspensionStatus } from '@/lib/suspension'
import { logger } from '@/lib/logger'
import {
  emailOtpEnabled, normaliseEmail, normaliseCode, isBannedEmail, userIdByEmail, clientIp, authErrorResponse,
} from '@/lib/email-otp'

export const dynamic = 'force-dynamic'

// POST /api/auth/email-otp — sign in with a one-time code sent to an email
// address (PROJECT.md §8.1, docs/EMAIL_OTP.md).
//   { action:'send',   email, ageConfirmed, sensitiveDataConsent }
//   { action:'verify', email, code, ageConfirmed, sensitiveDataConsent }
// Supabase Auth generates and checks the code. We run both calls server-side so
// the 18+/Terms and the separate Art. 9 consent, bans and suspensions are
// enforced BEFORE a session exists, exactly like /api/auth/phone-widget.
export async function POST(req: NextRequest) {
  if (!emailOtpEnabled()) return NextResponse.json({ error: 'Email sign-in is not available yet.' }, { status: 404 })

  const ip = clientIp(req.headers)
  const body = await req.json().catch(() => ({}))
  const action = body?.action === 'verify' ? 'verify' : body?.action === 'send' ? 'send' : null
  if (!action) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
  const email = normaliseEmail(body?.email)
  if (!email) return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 })
  // Admin sign-in (/auth?redirect=/admin) shows no seeker consent boxes. It is
  // honoured ONLY for an email on the admin list; for any other email it sends
  // nothing and answers exactly as if it had (no admin-list enumeration).
  const adminSignIn = body?.adminSignIn === true
  const adminOk = adminSignIn && isAdminContact({ email })
  if (!adminSignIn) {
    if (body?.ageConfirmed !== true) {
      return NextResponse.json({ error: 'Please confirm you are 18 or older to continue.', code: 'age_not_confirmed' }, { status: 400 })
    }
    if (body?.sensitiveDataConsent !== true) {
      return NextResponse.json({ error: 'Please give your consent to continue.', code: 'consent_not_given' }, { status: 400 })
    }
  } else if (!adminOk) {
    if (action === 'send') return NextResponse.json({ sent: true })
    return NextResponse.json({ error: 'That code is incorrect or has expired.' }, { status: 400 })
  }

  const admin = createAdminClient()
  const sb = createServerSupabaseClient()

  if (action === 'send') {
    if (!await checkRateLimitStrict(`email-otp-send:${ip}`, 10, 15 * 60_000)
      || !await checkRateLimitStrict(`email-otp-send:${email}`, 5, 60 * 60_000)) {
      return NextResponse.json({ error: 'Too many codes requested. Please wait a few minutes.' }, { status: 429 })
    }
    const banned = await isBannedEmail(admin, email)
    if (banned === null) return NextResponse.json({ error: 'Could not check that email right now. Please try again.' }, { status: 503 })
    if (banned) {
      return NextResponse.json({ error: 'This email address is not eligible for registration. Please contact support if you believe this is an error.' }, { status: 403 })
    }
    const existing = await userIdByEmail(admin, email)
    if (existing) {
      const status = await suspensionStatus(admin, existing)
      if (status === 'error') return NextResponse.json({ error: 'Could not verify account status. Please try again.' }, { status: 503 })
      if (status === 'suspended') return NextResponse.json({ error: 'Your account has been suspended. Please contact support to appeal.' }, { status: 403 })
    }
    const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: true } })
    if (error) {
      logger.warn('email-otp: send failed', { error: error.message, status: error.status })
      const r = authErrorResponse(error, 'send')
      return NextResponse.json({ error: r.error }, { status: r.status })
    }
    return NextResponse.json({ sent: true })
  }

  // verify
  if (!await checkRateLimitStrict(`email-otp-verify:${ip}`, 20, 15 * 60_000)
    || !await checkRateLimitStrict(`email-otp-verify:${email}`, 10, 15 * 60_000)) {
    return NextResponse.json({ error: 'Too many attempts. Please wait a few minutes.' }, { status: 429 })
  }
  const code = normaliseCode(body?.code)
  if (!code) return NextResponse.json({ error: 'Enter the full code from the email.' }, { status: 400 })

  const { data, error } = await sb.auth.verifyOtp({ email, token: code, type: 'email' })
  const user = data?.user
  if (error || !user) {
    logger.warn('email-otp: verify failed', { error: error?.message, status: error?.status })
    const r = authErrorResponse(error ?? {}, 'verify')
    return NextResponse.json({ error: r.error }, { status: r.status })
  }

  // Suspension / ban: Supabase's auth ban (sync_auth_ban) normally stops verify
  // already; check our own flags too and drop the fresh session if needed.
  const status = await suspensionStatus(admin, user.id)
  const banned = await isBannedEmail(admin, email)
  if (status !== 'ok' || banned !== false) {
    await sb.auth.signOut().catch(() => {})
    if (status === 'error' || banned === null) {
      return NextResponse.json({ error: 'Could not verify account status. Please try again.' }, { status: 503 })
    }
    if (banned) {
      // New auth user for an admin-banned email: ban it too, so it can't retry.
      await admin.auth.admin.updateUserById(user.id, { ban_duration: '876000h' }).catch(() => {})
      return NextResponse.json({ error: 'This email address is not eligible for registration. Please contact support if you believe this is an error.' }, { status: 403 })
    }
    return NextResponse.json({ error: 'Your account has been suspended. Please contact support to appeal.' }, { status: 403 })
  }

  const isNewUser = !(await admin.from('users').select('id').eq('id', user.id).maybeSingle()).data
  const sessionPhone = user.phone ? '+' + user.phone.replace(/^\+/, '') : null
  const { error: rowErr } = await ensureUserRow(admin, {
    id: user.id,
    phone: sessionPhone,
    phoneVerified: !!user.phone,
    accountCountry: 'GB',
  })
  if (rowErr) {
    logger.error('email-otp: session minted but users row did not', { userId: user.id })
  } else {
    await admin.from('users').update({ email }).eq('id', user.id)
      .then(({ error: e }) => { if (e) logger.warn('email-otp: email write failed', { error: e.message }) })
    if (!adminSignIn) await recordSensitiveDataConsent(admin, user.id)
  }
  logger.info('email-otp: signed in', { userId: user.id, isNewUser })
  return NextResponse.json({ success: true, isNewUser })
}
