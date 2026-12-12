import { NextRequest, NextResponse } from 'next/server'
import { createServerSupabaseClient, createAdminClient } from '@/lib/supabase-server'
import { checkRateLimitStrict } from '@/lib/rate-limit'
import { suspensionStatus } from '@/lib/suspension'
import { logger } from '@/lib/logger'
import { emailOtpEnabled, normaliseEmail, normaliseCode, isBannedEmail, userIdByEmail, authErrorResponse } from '@/lib/email-otp'

export const dynamic = 'force-dynamic'

// POST /api/auth/link-email — add a verified email address to the SIGNED-IN
// account (someone who signed in with their mobile). PROJECT.md §8.1.
//   { action:'send', email }   → Supabase sends an email-change code to it
//   { action:'verify', email, code } → verifyOtp type 'email_change'
// Supabase checks the code and refuses an address another auth user already
// has; we also refuse one public.users shows on another account (409).
export async function POST(req: NextRequest) {
  if (!emailOtpEnabled()) return NextResponse.json({ error: 'Adding an email is not available yet.' }, { status: 404 })
  const sb = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await sb.auth.getUser()
  if (authErr && !user) return NextResponse.json({ error: 'Could not check your session. Please try again.' }, { status: 503 })
  if (!user) return NextResponse.json({ error: 'Please sign in first.' }, { status: 401 })

  const body = await req.json().catch(() => ({}))
  const action = body?.action === 'verify' ? 'verify' : body?.action === 'send' ? 'send' : null
  if (!action) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
  const email = normaliseEmail(body?.email)
  if (!email) return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 })
  if (user.email && user.email_confirmed_at) {
    if (user.email.toLowerCase() === email) return NextResponse.json({ success: true, email, already: true })
    return NextResponse.json({ error: 'Your account already has an email address. Contact support to change it.', code: 'email_already_set' }, { status: 409 })
  }
  if (!await checkRateLimitStrict(`link-email-${action}:${user.id}`, action === 'send' ? 5 : 10, 15 * 60_000)) {
    return NextResponse.json({ error: 'Too many attempts. Please wait a few minutes.' }, { status: 429 })
  }

  const admin = createAdminClient()
  const status = await suspensionStatus(admin, user.id)
  if (status === 'error') return NextResponse.json({ error: 'Could not verify account status. Please try again.' }, { status: 503 })
  if (status === 'suspended') return NextResponse.json({ error: 'Your account has been suspended.' }, { status: 403 })

  if (action === 'send') {
    const banned = await isBannedEmail(admin, email)
    if (banned === null) return NextResponse.json({ error: 'Could not check that email right now. Please try again.' }, { status: 503 })
    if (banned) return NextResponse.json({ error: 'This email address is not eligible. Please contact support if you believe this is an error.' }, { status: 403 })
    const owner = await userIdByEmail(admin, email)
    if (owner && owner !== user.id) {
      return NextResponse.json({
        error: 'That email address is already used by another How Was Your Day account. Sign out and sign in with it instead, or use a different address.',
        code: 'email_in_use',
      }, { status: 409 })
    }
    const { error } = await sb.auth.updateUser({ email })
    if (error) {
      logger.warn('link-email: send failed', { userId: user.id, error: error.message })
      const r = authErrorResponse(error, 'send')
      return NextResponse.json({ error: r.error }, { status: r.status })
    }
    return NextResponse.json({ sent: true })
  }

  const code = normaliseCode(body?.code)
  if (!code) return NextResponse.json({ error: 'Enter the full code from the email.' }, { status: 400 })
  const { data, error } = await sb.auth.verifyOtp({ email, token: code, type: 'email_change' })
  if (error || !data?.user) {
    logger.warn('link-email: verify failed', { userId: user.id, error: error?.message })
    const r = authErrorResponse(error ?? {}, 'verify')
    return NextResponse.json({ error: r.error }, { status: r.status })
  }
  const { error: rowErr } = await admin.from('users').update({ email }).eq('id', user.id)
  if (rowErr) logger.error('link-email: auth email set but users row did not update', { userId: user.id, error: rowErr.message })
  logger.info('link-email: email added', { userId: user.id })
  return NextResponse.json({ success: true, email })
}
