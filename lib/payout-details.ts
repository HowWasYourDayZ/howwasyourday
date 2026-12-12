// Listener payout bank details (owner decision 2026-12-12: listeners may live in
// the UK, Ireland, France or elsewhere in Europe). Two shapes, stored in the
// existing text columns (no migration):
//   UK account : bank_account = 8-digit account number, ifsc_code = 6-digit sort code
//   IBAN       : bank_account = IBAN (no spaces, upper case), ifsc_code = BIC / SWIFT
// The column name ifsc_code is a legacy leftover — it never holds an IFSC any more.
// Shared by the become-listener form, /api/listener/apply and the admin bank edit
// so they can never disagree. Payouts are paid in GBP.

export type PayoutKind = 'uk' | 'iban'

export const normaliseIban = (v: string) => v.replace(/[\s-]/g, '').toUpperCase()
export const normaliseBic = (v: string) => v.replace(/\s/g, '').toUpperCase()
const digitsOnly = (v: string) => v.replace(/\D/g, '')

/** ISO 13616 check: structure + mod-97 checksum. */
export function isValidIban(raw: string): boolean {
  const iban = normaliseIban(raw)
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false
  const moved = iban.slice(4) + iban.slice(0, 4)
  let rem = 0
  for (const ch of moved) {
    const code = ch >= 'A' && ch <= 'Z' ? String(ch.charCodeAt(0) - 55) : ch
    for (const d of code) rem = (rem * 10 + Number(d)) % 97
  }
  return rem === 1
}

/** BIC / SWIFT: 8 or 11 characters (bank, country, location, optional branch). */
export const isValidBic = (raw: string) => /^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(normaliseBic(raw))

export function ukAccountError(v: string): string {
  return /^\d{8}$/.test(digitsOnly(v)) ? '' : 'Enter your 8-digit UK account number'
}
export function sortCodeError(v: string): string {
  return /^\d{6}$/.test(digitsOnly(v)) ? '' : 'Enter your 6-digit sort code (e.g. 12-34-56)'
}
export function ibanError(v: string): string {
  return isValidIban(v) ? '' : 'Enter a valid IBAN (e.g. IE29 AIBK 9311 5212 3456 78) — check it against your bank app'
}
export function bicError(v: string): string {
  return isValidBic(v) ? '' : 'Enter your bank’s BIC / SWIFT code (8 or 11 characters, e.g. AIBKIE2D)'
}

/** Validate + normalise for storage. `kind` comes from the form; the stored shape speaks for itself. */
export function parsePayoutDetails(kind: unknown, account: unknown, code: unknown):
  { error: string } | { bank_account: string; ifsc_code: string } {
  const a = typeof account === 'string' ? account : ''
  const c = typeof code === 'string' ? code : ''
  if (kind === 'iban') {
    const e = ibanError(a) || bicError(c)
    return e ? { error: e + '.' } : { bank_account: normaliseIban(a), ifsc_code: normaliseBic(c) }
  }
  const e = ukAccountError(a) || sortCodeError(c)
  return e ? { error: e + '.' } : { bank_account: digitsOnly(a), ifsc_code: digitsOnly(c) }
}

/** Which shape stored details are in — for labels in admin and the dashboard. */
export function payoutKindOf(bankAccount?: string | null, code?: string | null): PayoutKind | null {
  if (!bankAccount) return null
  if (/^\d{8}$/.test(bankAccount) && /^\d{6}$/.test(code ?? '')) return 'uk'
  if (/^[A-Z]{2}\d{2}/.test(bankAccount)) return 'iban'
  return null
}
export const payoutCodeLabel = (code?: string | null) => (/^\d{6}$/.test(code ?? '') ? 'Sort code' : 'BIC')
