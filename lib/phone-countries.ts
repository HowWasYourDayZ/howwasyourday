import { getCountries, getCountryCallingCode, parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js/min'

// Countries offered for mobile sign-in (owner decision 2026-12-12: every country
// MSG91 delivers to; its widget "Country Wise Restriction" allows all). The UK
// stays first and is the default. Numbers are checked with libphonenumber's
// metadata BEFORE an SMS is paid for.

export type PhoneCountry = { code: CountryCode; name: string; dialCode: string; flag: string }

const flagOf = (iso: string) =>
  String.fromCodePoint(...iso.toUpperCase().split('').map(c => 0x1f1e6 + c.charCodeAt(0) - 65))

function displayName(iso: string): string {
  try {
    return new Intl.DisplayNames(['en-GB'], { type: 'region' }).of(iso) ?? iso
  } catch { return iso }
}

let cache: PhoneCountry[] | null = null
export function phoneCountries(): PhoneCountry[] {
  if (cache) return cache
  const all = getCountries().map(code => ({
    code, name: displayName(code), dialCode: String(getCountryCallingCode(code)), flag: flagOf(code),
  }))
  all.sort((a, b) => a.name.localeCompare(b.name, 'en-GB'))
  const gb = all.find(c => c.code === 'GB')!
  cache = [gb, ...all.filter(c => c.code !== 'GB')]
  return cache
}

export const DEFAULT_PHONE_COUNTRY = 'GB' as CountryCode

/** National number (no trunk 0) for a typed number, or null when it isn't a valid number for that country. */
export function nationalNumber(input: string, country: CountryCode): string | null {
  const p = parsePhoneNumberFromString(input, country)
  if (!p || !p.isValid() || p.country !== country && String(p.countryCallingCode) !== String(getCountryCallingCode(country))) return null
  return String(p.nationalNumber)
}

/** Digits only, minus one leading trunk 0 — used for display / partial input. */
export const looseDigits = (input: string) => input.replace(/\D/g, '').replace(/^0/, '')
