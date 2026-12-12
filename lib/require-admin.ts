import crypto from 'crypto'
import { createServerSupabaseClient, createAdminClient } from '@/lib/supabase-server'
import { isRateLimited, recordAttempt, isRateLimitedAsync, recordAttemptAsync } from '@/lib/rate-limit'

// Brute-force guard for admin credentials.
//
// IMPORTANT: this budget is consumed by FAILED attempts only. The admin UI is
// stateless — it re-sends the phone+PIN headers on EVERY request — so counting
// successful auths locked the admin out of their own panel after ~10 actions,
// making bulk work (e.g. approving 20+ pending listeners) impossible.
// Limiting successful authentications also buys no security: an attacker does
// not possess valid credentials by definition.
const FAILED_AUTH_LIMIT = 10
const FAILED_AUTH_WINDOW_MS = 60_000

// Throughput cap for authenticated admin ACTIONS (distinct from the brute-force
// guard above). Raised 30 → 150/min: every phone+PIN admin shares the same
// synthetic user id, so the budget is shared across admins, and one click in the
// UI costs 2-3 calls (the action itself, the list reload, sometimes a KPI
// refresh). At 30 that meant a lockout after ~10 approvals, which made bulk work
// like clearing 20+ pending listeners impossible. 150 still stops a runaway
// loop or scraper while leaving real admin work unimpeded.
export const ADMIN_ACTION_LIMIT = 150
export const ADMIN_ACTION_WINDOW_MS = 60_000
import { logger } from '@/lib/logger'

// Constant-time string comparison — avoids timing side-channels on the PIN/password.
function timingSafeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a)
  const bb = Buffer.from(b)
  if (ab.length !== bb.length) {
    crypto.timingSafeEqual(ab, ab)
    return false
  }
  return crypto.timingSafeEqual(ab, bb)
}

// Synthetic user ID returned for password-authenticated admin sessions.
// NOT a real users row — never write it into columns with an FK to users(id);
// use dbUserIdOrNull() for those.
export const ADMIN_PASSWORD_USER_ID = '00000000-0000-0000-0000-000000000001'

// Returns the admin's user id if it maps to a real users row, else null.
// Use for FK columns like reports.resolved_by / listener_verifications.reviewed_by.
export function dbUserIdOrNull(userId: string): string | null {
  return userId === ADMIN_PASSWORD_USER_ID ? null : userId
}

/**
 * Shared admin auth check for all /api/admin/* routes.
 * ALWAYS pass `req` — the header checks require it.
 *
 * Two auth paths:
 *   A. x-admin-password header matching ADMIN_PASSWORD env var
 *      → bypasses Supabase session entirely; no OTP or phone needed.
 *   B. Valid Supabase session whose user matches ADMIN_PHONE/ADMIN_EMAIL/is_admin
 *      → phone-OTP flow; optionally gated by ADMIN_PIN second factor.
 *
 * Error codes:
 *   code:'NOT_ADMIN'    → user is logged in but is not admin → show Access Denied
 *   code:'PIN_REQUIRED' → user IS admin but PIN missing/wrong → show PIN gate
 */

const normalizePhone = (p: string | null | undefined) => (p ?? '').replace(/\D/g, '')

// ── Admin accounts (owner decision 2026-12-12: OTP sign-in + personal PIN) ──
// An admin signs in like everyone else — a one-time code to their phone or
// email (/auth?redirect=/admin) — and then enters their own PIN on /admin.
// No Google, no passwords. Configured via env vars ONLY (CLAUDE.md: admin
// identities never in code, DB or UI):
//   ADMIN_ACCOUNTS="<contact>:<pin>,<contact>:<pin>,…"
//      <contact> = an E.164 phone (+447700900123) OR an email address. One
//      person may have two entries (their phone AND their email, same PIN).
//   ADMIN_PHONE / ADMIN_EMAIL + ADMIN_PIN — the primary admin (the owner);
//      only the primary admin sees owner-only data such as chat transcripts.
// A PIN is ALWAYS required: an admin with no PIN configured is refused
// (fail closed), so a stolen email inbox or SIM alone never opens /admin.
type AdminAccount = { phone?: string; email?: string; pin: string }

const normalizeEmail = (e: string | null | undefined) => (e ?? '').trim().toLowerCase()

function adminAccounts(): AdminAccount[] {
  const list: AdminAccount[] = []
  const primaryPin = process.env.ADMIN_PIN?.trim()
  if (process.env.ADMIN_PHONE && primaryPin) list.push({ phone: normalizePhone(process.env.ADMIN_PHONE), pin: primaryPin })
  if (process.env.ADMIN_EMAIL && primaryPin) list.push({ email: normalizeEmail(process.env.ADMIN_EMAIL), pin: primaryPin })
  for (const entry of (process.env.ADMIN_ACCOUNTS || '').split(',')) {
    const sep = entry.lastIndexOf(':')
    if (sep <= 0) continue
    const contact = entry.slice(0, sep).trim()
    const pin   = entry.slice(sep + 1).trim()
    if (!contact || !pin) continue
    if (contact.includes('@')) list.push({ email: normalizeEmail(contact), pin })
    else if (normalizePhone(contact)) list.push({ phone: normalizePhone(contact), pin })
  }
  return list
}

// "Primary admin" = the owner: signed in with ADMIN_PHONE or ADMIN_EMAIL —
// never an ADMIN_ACCOUNTS entry and never the shared ADMIN_SECRET path. Gates
// owner-only features (e.g. reading raw session transcripts).
function isPrimaryAccount(a: AdminAccount): boolean {
  const pPhone = process.env.ADMIN_PHONE, pEmail = process.env.ADMIN_EMAIL
  if (a.phone && pPhone && a.phone === normalizePhone(pPhone)) return true
  if (a.email && pEmail && a.email === normalizeEmail(pEmail)) return true
  return false
}

// True when a verified phone (E.164) or email belongs to a configured admin —
// PIN or not. Used ONLY by the sign-in routes to let an admin sign in at
// /auth?redirect=/admin without the seeker consent boxes (owner decision
// 2026-12-12). It grants nothing: /admin still needs requireAdmin() + the PIN.
export function isAdminContact(c: { phone?: string | null; email?: string | null }): boolean {
  const phone = normalizePhone(c.phone)
  const email = normalizeEmail(c.email)
  if (!phone && !email) return false
  const contacts: string[] = []
  if (process.env.ADMIN_PHONE) contacts.push('p:' + normalizePhone(process.env.ADMIN_PHONE))
  if (process.env.ADMIN_EMAIL) contacts.push('e:' + normalizeEmail(process.env.ADMIN_EMAIL))
  for (const entry of (process.env.ADMIN_ACCOUNTS || '').split(',')) {
    const sep = entry.lastIndexOf(':')
    const contact = (sep > 0 ? entry.slice(0, sep) : entry).trim()
    if (!contact) continue
    contacts.push(contact.includes('@') ? 'e:' + normalizeEmail(contact) : 'p:' + normalizePhone(contact))
  }
  return (!!phone && contacts.includes('p:' + phone)) || (!!email && contacts.includes('e:' + email))
}

export async function requireAdmin(req: Request) {
  // ── Step 0: ADMIN_SECRET / ADMIN_PASSWORD header — programmatic-only path ───
  // Used exclusively by automated systems (e2e tests, CI scripts) that cannot
  // carry a browser OTP session. The admin UI NEVER sends this header — its
  // only path is Step 1 below (Supabase OTP session + PIN). Keep this path
  // narrow: it never grants isPrimaryAdmin, and its user id is a synthetic
  // constant (ADMIN_PASSWORD_USER_ID) so it cannot touch FK-constrained columns.
  //
  // NOTE: The old x-admin-phone + x-admin-pin header path has been removed.
  // It was dead code (the UI never sent x-admin-phone) and bypassed OTP. All
  // human admin access must go through Supabase OTP (Step 1).
  const adminPassword = process.env.ADMIN_SECRET || process.env.ADMIN_PASSWORD
  if (adminPassword) {
    const providedPw = req.headers.get('x-admin-password') ?? ''
    if (providedPw) {
      // Use the LAST entry in x-forwarded-for, which is the Vercel CDN-injected real IP.
      // The first entry is user-controlled (client can prepend fake IPs), so keying on
      // it lets an attacker bypass the limit by rotating spoofed IPs.
      const fwdChain = req.headers.get('x-forwarded-for') ?? ''
      const fwdParts = fwdChain.split(',').map(s => s.trim()).filter(Boolean)
      const clientIp = fwdParts.length > 0 ? fwdParts[fwdParts.length - 1] : (req.headers.get('x-real-ip') ?? 'unknown')
      const key = `admin-pw:${clientIp}`
      if (await isRateLimitedAsync(key, FAILED_AUTH_LIMIT, FAILED_AUTH_WINDOW_MS)) {
        return { error: 'Too many attempts. Please wait.', code: 'PIN_RATE_LIMITED', status: 429 as const, user: null }
      }
      if (timingSafeEqual(providedPw, adminPassword)) {
        return {
          error: null, code: null, status: 200 as const,
          user: { id: ADMIN_PASSWORD_USER_ID, email: process.env.ADMIN_EMAIL } as { id: string; email?: string; phone?: string },
          isPrimaryAdmin: false,
        }
      }
      await recordAttemptAsync(key, FAILED_AUTH_WINDOW_MS)
      await new Promise(r => setTimeout(r, 1000))
      return { error: 'Forbidden', code: 'NOT_ADMIN', status: 403 as const, user: null }
    }
  }

  // ── Step 1: verify Supabase session ─────────────────────────────────────────
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()

  if (authErr) {
    logger.warn('requireAdmin: auth.getUser() error', { error: authErr.message })
  }
  if (!user) {
    return { error: 'Unauthenticated', code: 'UNAUTHENTICATED', status: 401 as const, user: null }
  }

  // ── Step 2: identity check (env vars first — no DB dependency) ──────────────
  // The verified phone or verified email on the session must match an entry.
  const userPhone = normalizePhone(user.phone)
  const userEmail = user.email && user.email_confirmed_at ? normalizeEmail(user.email) : ''
  const accounts = adminAccounts()
  const matchedAccount =
    (userPhone && accounts.find(a => a.phone === userPhone)) ||
    (userEmail && accounts.find(a => a.email === userEmail)) || null
  const isAdminByPhone = !!(matchedAccount && matchedAccount.phone)
  const isAdminByEmail = !!(matchedAccount && matchedAccount.email)

  let isAdminByDB = false
  try {
    const sb = createAdminClient()
    const { data: dbUser, error: dbErr } = await sb
      .from('users')
      .select('is_admin, role')
      .eq('id', user.id)
      .single()
    if (dbErr) {
      logger.warn('requireAdmin: DB is_admin query failed', {
        userId: user.id,
        error: dbErr.message,
        hint: 'Run migration 014 to add is_admin column if missing',
      })
    } else {
      isAdminByDB = dbUser?.is_admin === true || dbUser?.role === 'admin'
    }
  } catch (e) {
    logger.error('requireAdmin: unexpected DB error', {
      error: e instanceof Error ? e.message : String(e),
    })
  }

  // Do NOT log phone/email (admin or user) — CLAUDE.md: admin identity lives in
  // env vars only and the owner's identity must never be exposed, including in logs.
  logger.info('requireAdmin: identity check', {
    userId: user.id,
    isAdminByPhone,
    isAdminByEmail,
    isAdminByDB,
  })

  if (!isAdminByPhone && !isAdminByEmail && !isAdminByDB) {
    return { error: 'Forbidden', code: 'NOT_ADMIN', status: 403 as const, user: null }
  }

  // ── Step 3: PIN check (only for confirmed Supabase-session admins) ───────────
  // Env-matched admins verify against their OWN PIN; DB-flagged admins use the
  // primary ADMIN_PIN. No PIN configured → refused (fail closed).
  const requiredPin = matchedAccount?.pin ?? process.env.ADMIN_PIN?.trim()
  if (!requiredPin) {
    logger.error('requireAdmin: admin has no PIN configured — refusing (set ADMIN_PIN / ADMIN_ACCOUNTS)', { userId: user.id })
    return { error: 'Admin PIN not configured', code: 'PIN_NOT_CONFIGURED', status: 403 as const, user: null }
  }
  {
    const key = `admin-pin:${user.id}`
    if (await isRateLimitedAsync(key, FAILED_AUTH_LIMIT, FAILED_AUTH_WINDOW_MS)) {
      return { error: 'Too many attempts. Please wait.', code: 'PIN_RATE_LIMITED', status: 429 as const, user: null }
    }
    const authHeader = req.headers.get('x-admin-pin') ?? req.headers.get('authorization')
    const providedPin = (authHeader?.replace(/^Bearer\s+/i, '') ?? '')
    if (!timingSafeEqual(providedPin, requiredPin)) {
      await recordAttemptAsync(key, FAILED_AUTH_WINDOW_MS)
      return { error: 'PIN required', code: 'PIN_REQUIRED', status: 403 as const, user: null }
    }
  }

  return {
    error: null, code: null, status: 200 as const, user,
    isPrimaryAdmin: matchedAccount ? isPrimaryAccount(matchedAccount) : false,
  }
}
