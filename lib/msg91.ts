import type { SupabaseClient } from '@supabase/supabase-js'
import { logger } from '@/lib/logger'

// Shared MSG91 OTP-Widget helpers (CLAUDE.md "Phone sign-in uses the MSG91 OTP
// WIDGET"). Used by /api/auth/phone-widget (sign in) and /api/auth/link-phone
// (add a verified mobile to an account that signed in by email).
// THE VERIFIED PHONE ALWAYS COMES FROM MSG91'S RESPONSE — never a request body.

const MSG91_VERIFY_URL =
  process.env.MSG91_VERIFY_URL || 'https://control.msg91.com/api/v5/widget/verifyAccessToken'
const MSG91_TIMEOUT_MS = 10_000

/** Supabase auth stores phone WITHOUT a leading '+'; app/public.users use E.164. */
export function toE164(raw: string): string | null {
  const d = String(raw).replace(/\D/g, '')
  if (!d) return null
  if (d.length === 10) return `+91${d}`                       // bare legacy 10-digit
  if (d.length === 11 && d.startsWith('0')) return `+91${d.slice(1)}`
  if (d.length === 12 && d.startsWith('91')) return `+${d}`   // 91XXXXXXXXXX
  if (d.length >= 11 && d.length <= 15) return `+${d}`        // already country-coded
  return null
}

/**
 * Pull the verified phone out of MSG91's verifyAccessToken response. The field
 * is not crisply documented, so probe the plausible locations rather than
 * hard-coding one. Anything that normalises to a valid phone wins.
 */
export function extractVerifiedPhone(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null
  const b = body as Record<string, unknown>
  const data = (b.data && typeof b.data === 'object' ? b.data as Record<string, unknown> : {})
  const candidates = [
    b.message, b.mobile, b.identifier, b.phone,
    data.identifier, data.mobile, data.phone, data.message,
  ]
  for (const c of candidates) {
    if (typeof c === 'string' || typeof c === 'number') {
      const e164 = toE164(String(c))
      if (e164) return e164
    }
  }
  return null
}

export type Msg91VerifyResult =
  | { ok: true; e164: string }
  | { ok: false; status: number; error: string }

/** Verify a widget access token with MSG91 (server auth key) and return the phone it was issued for. */
export async function verifyMsg91Token(token: string, tag: string): Promise<Msg91VerifyResult> {
  const authkey = process.env.MSG91_WIDGET_AUTHKEY
  if (!authkey) {
    logger.error(`${tag}: MSG91_WIDGET_AUTHKEY not set`)
    return { ok: false, status: 500, error: 'Phone verification is misconfigured.' }
  }
  let verifyJson: unknown
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), MSG91_TIMEOUT_MS)
    const res = await fetch(MSG91_VERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', authkey },
      body: JSON.stringify({ authkey, 'access-token': token }),
      signal: controller.signal,
    }).finally(() => clearTimeout(timer))
    verifyJson = await res.json().catch(() => ({}))
    const type = (verifyJson as { type?: string })?.type
    if (!res.ok || type !== 'success') {
      logger.warn(`${tag}: MSG91 rejected the token`, { status: res.status, body: JSON.stringify(verifyJson).slice(0, 300) })
      return { ok: false, status: 401, error: 'Could not verify that code. Please try again.' }
    }
  } catch (err) {
    const aborted = err instanceof Error && err.name === 'AbortError'
    logger.error(`${tag}: verifyAccessToken failed`, { error: aborted ? 'timeout' : String(err) })
    return { ok: false, status: 502, error: 'Could not reach the verification service.' }
  }
  const e164 = extractVerifiedPhone(verifyJson)
  if (!e164) {
    // A phone number, nothing secret — safe to log so the shape can be confirmed.
    logger.error(`${tag}: could not read verified phone from MSG91 response`, { body: JSON.stringify(verifyJson).slice(0, 500) })
    return { ok: false, status: 502, error: 'Verification succeeded but no phone was returned. Please try again.' }
  }
  return { ok: true, e164 }
}

export async function findAuthUserIdByPhone(admin: SupabaseClient, e164: string): Promise<string | null> {
  const bare = e164.replace(/^\+/, '')
  // Legacy bare 10-digit rows (users created before the widget stored no country code).
  const tenDigit = (bare.startsWith('91') && bare.length === 12) ? bare.slice(2) : null

  // Fast path: public.users carries the phone and is indexed.
  const { data: pubRow } = await admin.from('users').select('id').eq('phone', e164).maybeSingle()
  if (pubRow?.id) return pubRow.id as string
  if (tenDigit) {
    const { data: pubRow10 } = await admin.from('users').select('id').eq('phone', tenDigit).maybeSingle()
    if (pubRow10?.id) return pubRow10.id as string
  }

  // Fallback: page through auth.users (GoTrue has no getUserByPhone). Guarded.
  const perPage = 1000
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage })
    if (error) { logger.error('findAuthUserIdByPhone: listUsers failed', { error: error.message }); return null }
    const users = data?.users ?? []
    const hit = users.find(u => {
      const stored = (u.phone ?? '').replace(/^\+/, '')
      return stored === bare || (tenDigit !== null && stored === tenDigit)
    })
    if (hit) return hit.id
    if (users.length < perPage) return null
    if (page === 20) logger.warn('findAuthUserIdByPhone: listUsers hit the 20-page guard', { bare: bare.slice(-4) })
  }
  return null
}

/** True when an admin deletion/ban parked this phone as DELETE<digits> with is_suspended. null = DB error. */
export async function isBannedPhone(admin: SupabaseClient, e164: string): Promise<boolean | null> {
  const digits = e164.replace(/\D/g, '')
  const tenDigit = digits.length > 10 ? digits.slice(-10) : null
  const scrubForms = [`DELETE${digits}`, ...(tenDigit ? [`DELETE${tenDigit}`] : [])]
  const { data, error } = await admin.from('users').select('is_suspended').in('phone', scrubForms)
  if (error) { logger.error('isBannedPhone: DB error', { error: error.message, last4: digits.slice(-4) }); return null }
  return (data ?? []).some(r => r.is_suspended)
}
