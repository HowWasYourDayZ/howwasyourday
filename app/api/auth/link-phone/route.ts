import { NextRequest, NextResponse } from 'next/server'
import { createServerSupabaseClient, createAdminClient } from '@/lib/supabase-server'
import { checkRateLimitStrict } from '@/lib/rate-limit'
import { ensureUserRow } from '@/lib/ensure-user-row'
import { suspensionStatus } from '@/lib/suspension'
import { verifyMsg91Token, findAuthUserIdByPhone, isBannedPhone } from '@/lib/msg91'
import { logger } from '@/lib/logger'
import { parsePhoneNumberFromString } from 'libphonenumber-js/min'

export const dynamic = 'force-dynamic'

// POST /api/auth/link-phone { token } — add a verified mobile number (any country) to the
// SIGNED-IN account (someone who signed in by email). PROJECT.md §8.1.
// Identity comes from the session cookie; the phone comes from MSG91's
// verifyAccessToken response, NEVER from the request body.
// A number that belongs to another account is refused (409) — no merging.
export async function POST(req: NextRequest) {
  const sb = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await sb.auth.getUser()
  if (authErr && !user) return NextResponse.json({ error: 'Could not check your session. Please try again.' }, { status: 503 })
  if (!user) return NextResponse.json({ error: 'Please sign in first.' }, { status: 401 })
  if (!await checkRateLimitStrict(`link-phone:${user.id}`, 10, 15 * 60_000)) {
    return NextResponse.json({ error: 'Too many attempts. Please wait a few minutes.' }, { status: 429 })
  }
  const body = await req.json().catch(() => ({}))
  const token = typeof body?.token === 'string' ? body.token : ''
  if (!token) return NextResponse.json({ error: 'Missing verification token.' }, { status: 400 })

  const admin = createAdminClient()
  const status = await suspensionStatus(admin, user.id)
  if (status === 'error') return NextResponse.json({ error: 'Could not verify account status. Please try again.' }, { status: 503 })
  if (status === 'suspended') return NextResponse.json({ error: 'Your account has been suspended.' }, { status: 403 })

  const verified = await verifyMsg91Token(token, 'link-phone')
  if (!verified.ok) return NextResponse.json({ error: verified.error }, { status: verified.status })
  const e164 = verified.e164
  const bare = e164.replace(/^\+/, '')

  if ((user.phone ?? '').replace(/^\+/, '') === bare) {
    return NextResponse.json({ success: true, phone: e164, already: true })
  }
  if (user.phone) {
    // Changing a verified number is not offered here (it is the listener's payout/safety contact).
    return NextResponse.json({ error: 'Your account already has a mobile number. Contact support to change it.', code: 'phone_already_set' }, { status: 409 })
  }

  const banned = await isBannedPhone(admin, e164)
  if (banned === null) return NextResponse.json({ error: 'Could not check that number right now. Please try again.' }, { status: 503 })
  if (banned) return NextResponse.json({ error: 'This phone number is not eligible. Please contact support if you believe this is an error.' }, { status: 403 })

  const owner = await findAuthUserIdByPhone(admin, e164)
  if (owner && owner !== user.id) {
    // public.users can hold a stale phone whose auth user was deleted
    // (no FK — CLAUDE.md); only a LIVE auth user makes it someone else's.
    const { data: other } = await admin.auth.admin.getUserById(owner)
    if (other?.user) {
      logger.warn('link-phone: number belongs to another account', { userId: user.id, last4: bare.slice(-4) })
      return NextResponse.json({
        error: 'That number is already used by another How Was Your Day account. Sign out and sign in with your mobile number instead, or use a different number.',
        code: 'phone_in_use',
      }, { status: 409 })
    }
  }

  const { error: updErr } = await admin.auth.admin.updateUserById(user.id, { phone: e164, phone_confirm: true })
  if (updErr) {
    if (/already|exists|registered/i.test(updErr.message)) {
      return NextResponse.json({ error: 'That number is already used by another How Was Your Day account.', code: 'phone_in_use' }, { status: 409 })
    }
    logger.error('link-phone: updateUserById failed', { userId: user.id, error: updErr.message })
    return NextResponse.json({ error: 'Could not save your number. Please try again.' }, { status: 500 })
  }

  const { error: rowErr } = await ensureUserRow(admin, { id: user.id, phone: e164, phoneVerified: true, accountCountry: parsePhoneNumberFromString(e164)?.country ?? null })
  if (rowErr) logger.error('link-phone: auth phone set but users row did not update', { userId: user.id })
  // Refresh the cookie session so user.phone is current on the next request.
  await sb.auth.refreshSession().catch(() => {})
  logger.info('link-phone: phone added', { userId: user.id })
  return NextResponse.json({ success: true, phone: e164 })
}
