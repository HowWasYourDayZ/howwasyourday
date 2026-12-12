import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import { createServerSupabaseClient, createAdminClient } from '@/lib/supabase-server'
import { checkRateLimitStrict } from '@/lib/rate-limit'
import { ensureUserRow } from '@/lib/ensure-user-row'
import { recordSensitiveDataConsent } from '@/lib/consent-record'
import { isAdminContact } from '@/lib/require-admin'
import { logger } from '@/lib/logger'
import { suspensionStatus } from '@/lib/suspension'
import { verifyMsg91Token, findAuthUserIdByPhone, isBannedPhone } from '@/lib/msg91'

// Phone sign-in via the MSG91 OTP Widget.
//
// WHY THIS EXISTS: India's DLT regime blocks the clean "Supabase generates the
// OTP, a carrier just delivers it" path (that needs a DLT-registered template,
// which needs an active GST How Was Your Day no longer has — see CLAUDE.md). MSG91's only
// no-DLT product is the OTP *Widget*, where MSG91 generates AND verifies the
// OTP itself and hands the browser a short-lived JWT. Supabase never sees that
// OTP, so it cannot mint the session the way it does for its own OTPs.
//
// THE TRUST MODEL (read before touching this):
//   1. The browser proves phone ownership to MSG91 via the widget and receives
//      an access token (JWT).
//   2. This route sends that token to MSG91's verifyAccessToken endpoint with
//      our SERVER auth key. MSG91 confirms the token and returns the phone it
//      was issued for. THE VERIFIED PHONE COMES FROM MSG91'S RESPONSE, NEVER
//      from the request body — trusting a client-supplied number would let
//      anyone log in as anyone.
//   3. We then mint a genuine Supabase session for that phone: find-or-create
//      the auth user, set a fresh random password on it (server-side, never
//      stored, never shown), and sign in with phone+password. That yields real
//      Supabase access/refresh tokens with proper rotation — NOT a hand-signed
//      JWT. This is the least-fragile way to bridge an external verification
//      into a Supabase session; it is still custom auth plumbing, so it lives
//      entirely server-side and is the only place allowed to do it.
//
// OPERATIONAL NOTES:
//   * The auth key used here is called from Vercel's rotating egress IPs, so it
//     must have IP Security OFF in the MSG91 dashboard, or every verify fails.
//   * MSG91's verifyAccessToken success shape is not documented crisply and
//     could vary by account. On success we log the raw JSON (it contains only a
//     phone number, nothing secret) exactly once per call so the exact field
//     can be confirmed on the first live test, and extract the phone
//     defensively across the plausible fields.

export const runtime = 'nodejs' // node:crypto for the random password
export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  // Use the FIRST x-forwarded-for entry for rate-limiting.
  // Cloudflare (and most CDNs) inject the real client IP at position 0 and append
  // their own egress IPs at the end. Taking the last entry would give Cloudflare's
  // shared egress IP, meaning one attacker could exhaust the limit for all users,
  // or the limit would be ineffective against attackers (all appear as one IP).
  // Clients cannot spoof fwdParts[0] when Cloudflare is in front — Cloudflare
  // overwrites the header with the verified client IP.
  const fwdChain = req.headers.get('x-forwarded-for') ?? ''
  const fwdParts = fwdChain.split(',').map(s => s.trim()).filter(Boolean)
  const ip = fwdParts.length > 0 ? fwdParts[0] : (req.headers.get('x-real-ip') ?? 'unknown')
  // MSG91 already rate-limits OTP sends; this guards the session-mint endpoint.
  // Use the async variant so Redis (when configured) enforces this across all
  // Vercel serverless containers — prevents bypass via concurrent cold starts.
  if (!await checkRateLimitStrict(`phone-widget:${ip}`, 20, 15 * 60_000)) {
    return NextResponse.json({ error: 'Too many attempts. Please wait a few minutes.' }, { status: 429 })
  }

  const body = await req.json().catch(() => ({}))
  const token = typeof body?.token === 'string' ? body.token : ''
  if (!token) return NextResponse.json({ error: 'Missing verification token.' }, { status: 400 })
  // Admin sign-in (/auth?redirect=/admin) shows no seeker consent boxes; it is
  // checked against the admin list once MSG91 has told us the verified number.
  const adminSignIn = body?.adminSignIn === true
  if (!adminSignIn) {
    // How Was Your Day is 18+ (Terms). The sign-in page asks the user to confirm it; refuse without.
    if (body?.ageConfirmed !== true) {
      return NextResponse.json({ error: 'Please confirm you are 18 or older to continue.', code: 'age_not_confirmed' }, { status: 400 })
    }
    // Explicit consent to sensitive (health-related) data — UK/EU GDPR Art. 9.
    if (body?.sensitiveDataConsent !== true) {
      return NextResponse.json({ error: 'Please give your consent to continue.', code: 'consent_not_given' }, { status: 400 })
    }
  }
  // ISO country code from the auth page's country selector (e.g. 'GB', 'IE', 'FR').
  // Validated as a simple 2-letter string; unknown values are stored as-is (tolerated).
  const accountCountry = typeof body?.country === 'string' && /^[A-Z]{2}$/.test(body.country)
    ? body.country : null

  // ── 1+2. Verify the widget token with MSG91 (authoritative). The phone comes
  //        from MSG91's response — NEVER from the request body (lib/msg91.ts).
  const verified = await verifyMsg91Token(token, 'phone-widget')
  if (!verified.ok) return NextResponse.json({ error: verified.error }, { status: verified.status })
  const e164 = verified.e164
  if (adminSignIn && !isAdminContact({ phone: e164 })) {
    return NextResponse.json({ error: 'This number is not an admin account. Sign in from the normal sign-in page instead.', code: 'not_admin' }, { status: 403 })
  }

  const admin = createAdminClient()

  // ── 3. Find or create the auth user for this phone ─────────────────────────
  let userId = await findAuthUserIdByPhone(admin, e164)
  let isNewUser = false

  // ── 3a. Block suspended accounts from getting a new session ─────────────────
  // The OTP widget is an external verification — it doesn't know about our DB
  // state. A suspended user who re-does OTP would otherwise receive a fresh
  // Supabase session. Check BEFORE minting any session. Covers both the account
  // suspension/ban and the listener-only suspension (lib/suspension.ts).
  if (userId) {
    const status = await suspensionStatus(admin, userId)
    if (status === 'error') {
      logger.error('phone-widget: suspension check DB error', { userId })
      return NextResponse.json({ error: 'Could not verify account status. Please try again.' }, { status: 503 })
    }
    if (status === 'suspended') {
      logger.warn('phone-widget: blocked login for suspended account', { userId })
      return NextResponse.json(
        { error: 'Your account has been suspended. Please contact support to appeal.' },
        { status: 403 }
      )
    }
  }

  // ── 3b. Block re-registration after ban/deletion ─────────────────────────────
  // When an account is deleted (scrubUserData), the auth user is removed but
  // public.users is kept with phone = "DELETE<digits>" and is_suspended = true.
  // Without this check a banned user can re-register with the same phone.
  if (!userId) {
    const banned = await isBannedPhone(admin, e164)
    if (banned === null) {
      return NextResponse.json({ error: 'Could not verify account eligibility. Please try again.' }, { status: 503 })
    }
    if (banned) {
      logger.warn('phone-widget: blocked re-registration for banned phone', { last4: e164.slice(-4) })
      return NextResponse.json(
        { error: 'This phone number is not eligible for registration. Please contact support if you believe this is an error.' },
        { status: 403 }
      )
    }
  }

  if (!userId) {
    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      phone: e164,
      phone_confirm: true, // we just proved ownership via MSG91
    })
    if (createErr || !created?.user) {
      // "User already registered" means our phone lookup missed the existing user
      // (e.g. stored in a different format). Do a broader search by listing all
      // users to find the match, rather than hard-failing with a confusing error.
      const alreadyExists = createErr && /already registered|already exists/i.test(createErr.message)
      if (alreadyExists) {
        logger.warn('phone-widget: createUser said already exists — scanning for existing user', { e164: e164.slice(-4) })
        const { data: listData } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 })
        const digits = e164.replace(/\D/g, '')
        const match = (listData?.users ?? []).find(u => {
          const stored = (u.phone ?? '').replace(/\D/g, '')
          return stored === digits || (digits.length === 12 && stored === digits.slice(2))
        })
        if (match) {
          userId = match.id
          // Re-run suspension check — the earlier check at step 3a only ran
          // when findAuthUserIdByPhone returned a userId. This path sets userId
          // from the listUsers fallback scan, bypassing that check entirely.
          const retryStatus = await suspensionStatus(admin, userId)
          if (retryStatus === 'error') {
            logger.error('phone-widget: suspension check DB error (listUsers fallback path)', { userId })
            return NextResponse.json({ error: 'Could not verify account status. Please try again.' }, { status: 503 })
          }
          if (retryStatus === 'suspended') {
            logger.warn('phone-widget: blocked login for suspended account (listUsers fallback path)', { userId })
            return NextResponse.json(
              { error: 'Your account has been suspended. Please contact support to appeal.' },
              { status: 403 }
            )
          }
        } else {
          logger.error('phone-widget: createUser failed and no match found', { error: createErr?.message })
          return NextResponse.json({ error: 'Could not create your account. Please try again.' }, { status: 500 })
        }
      } else {
        logger.error('phone-widget: createUser failed', { error: createErr?.message })
        return NextResponse.json({ error: 'Could not create your account. Please try again.' }, { status: 500 })
      }
    } else {
      userId = created.user.id
      isNewUser = true
    }
  }

  // ── 4. Mint a real Supabase session ─────────────────────────────────────────
  // We use a STABLE derived password (HMAC-SHA256 of userId, keyed on the
  // service role secret) instead of a fresh random one on every call.
  //
  // WHY: Supabase invalidates ALL existing sessions for a user whenever
  // updateUserById() is called (it's a security feature — password change =
  // sign out everywhere). Calling it on every sign-in meant that opening the
  // app on a second device or tab immediately logged out the first. With a
  // stable derived password we only call updateUserById() on the FIRST sign-in
  // (when the stored random password doesn't match the derived value). From that
  // point on, signInWithPassword succeeds without touching updateUserById, so
  // multiple concurrent sessions coexist without invalidating each other.
  //
  // The derived password is never stored, never returned, and can never be
  // independently learned — an attacker must compromise the service role key
  // (which already gives full DB access) to derive it.
  // SESSION_PASSWORD_SECRET is a stable secret dedicated to this HMAC.
  // Intentionally NOT keyed on SUPABASE_SERVICE_ROLE_KEY: rotating that key would
  // change every user's derived password → updateUserById fires for everyone on
  // next login → all their existing sessions on other devices are invalidated.
  // Add SESSION_PASSWORD_SECRET to Vercel env; fallback to service role key for
  // existing deployments without it (same security, but rotation risk remains).
  // SESSION_PASSWORD_SECRET should be a dedicated, stable secret in Vercel env.
  // Fall back to SUPABASE_SERVICE_ROLE_KEY only for existing deployments that
  // haven't added SESSION_PASSWORD_SECRET yet — the fallback keeps logins working
  // but carries rotation risk: if the service role key changes, every user's
  // derived password changes and their next login triggers updateUserById(),
  // invalidating other active sessions. Set SESSION_PASSWORD_SECRET in Vercel
  // to eliminate this risk; once set, the fallback is never reached.
  const passwordSecret = process.env.SESSION_PASSWORD_SECRET ?? process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!passwordSecret) {
    logger.error('phone-widget: SESSION_PASSWORD_SECRET and SUPABASE_SERVICE_ROLE_KEY are both unset — cannot mint session')
    return NextResponse.json({ error: 'Phone sign-in is misconfigured.' }, { status: 500 })
  }
  if (!process.env.SESSION_PASSWORD_SECRET) {
    logger.warn('phone-widget: SESSION_PASSWORD_SECRET not set — falling back to service role key. Add SESSION_PASSWORD_SECRET to Vercel env to eliminate key-rotation logout risk.')
  }
  const password = crypto
    .createHmac('sha256', passwordSecret)
    .update(userId!)
    .digest('base64url')

  // Sign in on the cookie-writing server client so the session lands in the
  // response cookies (SSR + middleware read it from there).
  const sb = createServerSupabaseClient()

  // Fast path: try both phone formats before ever touching updateUserById.
  // Supabase may store the phone as E.164 (+91...) or bare (91...) depending on
  // how old the account is. Trying both here prevents a format mismatch from
  // incorrectly triggering the slow path, which calls updateUserById and
  // invalidates ALL other sessions for this user.
  const bare = e164.replace(/^\+/, '')
  let { error: signInErr } = await sb.auth.signInWithPassword({ phone: e164, password })
  if (signInErr) {
    const { error: bareErr } = await sb.auth.signInWithPassword({ phone: bare, password })
    if (!bareErr) signInErr = null  // bare format worked
    else signInErr = bareErr        // keep the last error for the slow-path check
  }

  if (signInErr) {
    // Slow path — only run when the error is definitively a wrong-password
    // (credential) error, NOT a transient network or service error.
    // updateUserById invalidates ALL existing sessions for this user, so
    // triggering it on a transient failure would log the user out of every
    // other device.
    // IMPORTANT: status 400 alone is NOT sufficient — HTTP 400 can come from
    // load balancers, WAFs, or other Supabase service errors. BOTH conditions
    // must be true: status 400 AND the error message identifies invalid credentials.
    const isCredentialError =
      signInErr.status === 400 &&
      /invalid.*login|invalid.*credentials|invalid.*password/i.test(signInErr.message ?? '')
    if (!isCredentialError) {
      logger.error('phone-widget: signInWithPassword failed (transient — not updating password)', { error: signInErr.message, status: signInErr.status })
      return NextResponse.json({ error: 'Could not sign you in. Please try again.' }, { status: 500 })
    }

    // Credential error: password not yet migrated to the stable derived value.
    // Set it once — this IS the one updateUserById call that invalidates other
    // sessions, but it only fires when the stored password genuinely differs.
    // Also normalises the stored phone to E.164 (heals legacy bare-10-digit rows).
    const { error: pwErr } = await admin.auth.admin.updateUserById(userId!, {
      password,
      phone: e164,
      phone_confirm: true,
    })
    if (pwErr) {
      logger.error('phone-widget: could not set session password', { error: pwErr.message })
      return NextResponse.json({ error: 'Could not sign you in. Please try again.' }, { status: 500 })
    }
    const { error: retryE164 } = await sb.auth.signInWithPassword({ phone: e164, password })
    if (retryE164) {
      const { error: retryBare } = await sb.auth.signInWithPassword({ phone: bare, password })
      if (retryBare) {
        logger.error('phone-widget: signInWithPassword failed after password update', { error: retryBare.message })
        return NextResponse.json({ error: 'Could not sign you in. Please try again.' }, { status: 500 })
      }
    }
  }

  // ── 5. Backfill public.users (wallet/sessions/browse all read the public row)
  const { error: rowErr } = await ensureUserRow(admin, {
    id: userId,
    phone: e164,
    phoneVerified: true,
    // The country selected in the phone prefix dropdown (auth/page.tsx).
    // Informational only — pricing is the same everywhere.
    accountCountry: accountCountry ?? null,
  })
  if (rowErr) {
    // The session is already valid — do not fail the login over the mirror row.
    logger.error('phone-widget: session minted but users row did not', { userId })
  }
  else if (!adminSignIn) await recordSensitiveDataConsent(admin, userId)

  logger.info('phone-widget: signed in via MSG91 widget', { userId, isNewUser })
  return NextResponse.json({ success: true, isNewUser })
}
