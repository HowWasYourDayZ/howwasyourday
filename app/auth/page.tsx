'use client'
import { useState, useRef, useEffect, useCallback, useId } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase'
import { phoneCountries, DEFAULT_PHONE_COUNTRY, nationalNumber, looseDigits, type PhoneCountry } from '@/lib/phone-countries'

// Sign-in (PROJECT.md §8.1, owner decision 2026-12-12): a one-time code to an
// EMAIL (Supabase Auth email OTP via /api/auth/email-otp) or a UK MOBILE (MSG91
// OTP Widget, below). After sign-in we ask for the OTHER contact and add it to
// the same account (/api/auth/link-phone, /api/auth/link-email). Listeners must
// add a mobile; seekers may skip. `/auth?link=phone|email` opens that step
// directly for a signed-in user (profile, dashboard, become-listener).
//
// Phone sign-in via the MSG91 OTP Widget.
//
// India's DLT regime blocks the "Supabase generates the OTP, a carrier delivers
// it" path (needs a DLT template → needs an active GST How Was Your Day no longer has —
// see CLAUDE.md). MSG91's only no-DLT product is the OTP Widget, where MSG91
// generates AND verifies the OTP and hands the browser a short-lived token.
//
// This page drives the widget with exposeMethods:true so the UI stays ours
// (window.sendOtp / verifyOtp), then posts the token to /api/auth/phone-widget,
// which verifies it server-side with MSG91 and mints a real Supabase session.
// Supabase never sees this OTP, so the session is minted server-side — see the
// route for the full trust model.

// Mobile sign-in is open to every country (owner decision 2026-12-12; MSG91's
// widget allows all countries). List, flags and number checks: lib/phone-countries.ts.
type Country = PhoneCountry
const COUNTRIES = phoneCountries()
const DEFAULT_COUNTRY: Country = COUNTRIES.find(c => c.code === DEFAULT_PHONE_COUNTRY) ?? COUNTRIES[0]

const WIDGET_ID  = process.env.NEXT_PUBLIC_MSG91_WIDGET_ID || ''
const TOKEN_AUTH = process.env.NEXT_PUBLIC_MSG91_TOKEN_AUTH || ''
// The widget's OTP length is set in the MSG91 dashboard; keep this in sync.
const OTP_LEN = Math.max(4, Math.min(8, Number(process.env.NEXT_PUBLIC_MSG91_OTP_LENGTH) || 6))
const widgetConfigured = Boolean(WIDGET_ID && TOKEN_AUTH)
// Email one-time codes: on once Supabase email OTP + Resend SMTP are set up
// (docs/EMAIL_OTP.md). Code length = Supabase Auth "Email OTP length".
const emailEnabled = process.env.NEXT_PUBLIC_EMAIL_OTP_ENABLED === 'true'
const EMAIL_OTP_LEN = Math.max(6, Math.min(10, Number(process.env.NEXT_PUBLIC_EMAIL_OTP_LENGTH) || 6))
// Google sign-in was dropped (2026-12-12). Kept only as a transitional fallback
// while email codes are not configured; never shown alongside email.
const googleEnabled = process.env.NEXT_PUBLIC_GOOGLE_AUTH_ENABLED === 'true' && !emailEnabled
const OAUTH_ERRORS: Record<string, string> = {
  google: 'Google sign-in did not complete. Please try again.',
  consent: 'Please tick both boxes before continuing with Google.',
  suspended: 'This account has been suspended. Please contact support.',
}

// MSG91 exposes these on window once initSendOTP() runs with exposeMethods:true.
declare global {
  interface Window {
    initSendOTP?: (config: unknown) => void
    sendOtp?: (identifier: string, success?: (d: unknown) => void, failure?: (e: unknown) => void) => void
    verifyOtp?: (otp: string, success?: (d: unknown) => void, failure?: (e: unknown) => void) => void
    retryOtp?: (channel: string | null, success?: (d: unknown) => void, failure?: (e: unknown) => void, identifier?: string) => void
  }
}

const S = `

  *,*::before,*::after{box-sizing:border-box;margin:0;padding:0;}
  :root{--navy:#172B4D;--teal:#C2471A;--orange:#E65A22;--gray:#4A5A73;--border:#EEDFCB;--light:#FFF6E8;}
  body{font-family:Karla,sans-serif;color:var(--navy);-webkit-font-smoothing:antialiased;
    background:radial-gradient(ellipse 90% 55% at 0% 0%, #FCE5D3 0%, #FDEEDB 22%, #FFFFFF 58%) fixed;}
  a{text-decoration:none;color:inherit;}
  .page{min-height:100vh;display:flex;flex-direction:column;max-width:420px;margin:0 auto;padding:0 20px;}
  .topbar{display:flex;align-items:center;justify-content:space-between;padding:16px 0;}
  .back{width:40px;height:40px;border-radius:12px;background:rgba(255,255,255,0.8);border:1.5px solid var(--border);cursor:pointer;font-size:18px;color:var(--navy);display:flex;align-items:center;justify-content:center;}
  .logo{height:36px;width:auto;display:block;}
  .spacer{width:40px;}
  .content{flex:1;padding:32px 0;}
  .step-icon{width:60px;height:60px;border-radius:20px;background:var(--navy);display:flex;align-items:center;justify-content:center;font-size:28px;margin-bottom:24px;}
  h1{font-size:28px;font-weight:900;color:var(--navy);line-height:1.2;margin-bottom:10px;}
  .subtitle{font-size:16px;color:var(--gray);font-weight:500;line-height:1.6;margin-bottom:32px;}
  .label{font-size:14px;font-weight:800;color:var(--navy);margin-bottom:8px;display:block;}
  .phone-wrap{display:flex;align-items:center;background:white;border:2px solid var(--border);border-radius:14px;transition:border-color 0.2s;margin-bottom:8px;}
  .phone-wrap:focus-within{border-color:var(--navy);}
  .country-btn-wrap{position:relative;border-right:2px solid var(--border);flex-shrink:0;border-radius:12px 0 0 12px;overflow:visible;}
  .country-btn{display:flex;align-items:center;gap:4px;background:transparent;border:none;outline:none;padding:14px 28px 14px 14px;font-family:Karla,sans-serif;font-weight:800;font-size:16px;color:var(--navy);cursor:pointer;white-space:nowrap;-webkit-tap-highlight-color:transparent;border-radius:12px 0 0 12px;}
  .country-btn:focus-visible{box-shadow:inset 0 0 0 2px var(--orange);}
  .country-btn .flag{font-size:18px;line-height:1;}
  .country-btn .dial{font-size:15px;font-weight:800;color:var(--gray);}
  .country-caret{position:absolute;right:8px;top:50%;transform:translateY(-50%);pointer-events:none;font-size:11px;color:var(--gray);}
  .country-panel{position:absolute;top:calc(100% + 4px);left:0;z-index:200;background:white;border:2px solid var(--border);border-radius:14px;box-shadow:0 8px 32px rgba(23,43,77,0.14);min-width:280px;max-width:calc(100vw - 40px);max-height:280px;overflow-y:auto;padding:6px;}
  .country-panel::-webkit-scrollbar{width:4px;}
  .country-panel::-webkit-scrollbar-thumb{background:var(--border);border-radius:4px;}
  .country-option{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:10px;cursor:pointer;font-family:Karla,sans-serif;font-size:15px;font-weight:700;color:var(--navy);white-space:nowrap;background:none;border:none;width:100%;text-align:left;}
  .country-option:hover,.country-option:focus{background:var(--light);outline:none;}
  .country-option.selected{background:var(--light);color:var(--teal);}
  .country-option .opt-flag{font-size:18px;line-height:1;}
  .country-option .opt-dial{color:var(--gray);font-weight:800;font-size:14px;min-width:38px;}
  .country-option .opt-name{flex:1;white-space:normal;}
  .country-search{width:100%;padding:10px 12px;margin-bottom:6px;border:1.5px solid var(--border);border-radius:10px;font-family:Karla,sans-serif;font-size:16px;color:var(--navy);outline:none;position:sticky;top:0;background:#fff;}
  .phone-prefix{padding:14px 14px 14px 16px;font-weight:800;font-size:17px;color:var(--gray);border-right:2px solid var(--border);white-space:nowrap;}
  .phone-input{flex:1;padding:14px 16px;font-family:Karla,sans-serif;font-size:17px;font-weight:700;color:var(--navy);border:none;outline:none;background:transparent;border-radius:0 12px 12px 0;}
  .phone-input::placeholder{color:#E9CDB9;font-weight:500;}
  .text-input{width:100%;padding:14px 16px;font-family:Karla,sans-serif;font-size:17px;font-weight:700;color:var(--navy);border:2px solid var(--border);border-radius:14px;outline:none;background:white;transition:border-color 0.2s;margin-bottom:8px;}
  .text-input:focus{border-color:var(--navy);}
  .text-input::placeholder{color:#E9CDB9;font-weight:500;}
  .otp-row{display:flex;gap:10px;justify-content:center;margin-bottom:8px;}
  .otp-box{width:48px;height:56px;border:2px solid var(--border);border-radius:14px;font-family:Karla,sans-serif;font-size:22px;font-weight:900;color:var(--navy);text-align:center;background:white;outline:none;transition:all 0.2s;}
  .otp-box:focus{border-color:var(--orange);background:#FFFBF3;}
  .btn{width:100%;padding:16px;font-family:Karla,sans-serif;font-size:17px;font-weight:800;color:white;background:var(--orange);border:none;border-radius:50px;cursor:pointer;transition:all 0.2s;margin-top:24px;box-shadow:0 4px 20px rgba(230,90,34,0.3);}
  .btn-google{display:flex;align-items:center;justify-content:center;gap:10px;background:#fff;color:#1F1F1F;border:1.5px solid #DADCE0;box-shadow:none;margin-top:12px;}
  .or-divider{display:flex;align-items:center;gap:12px;margin:20px 0 0;color:#4A5A73;font-size:14px;font-weight:700;}
  .or-divider::before,.or-divider::after{content:'';flex:1;height:1px;background:#EEDFCB;}
  .btn:hover{background:#D9531F;}
  .btn:disabled{opacity:0.5;cursor:not-allowed;}
  .resend-row{text-align:center;margin-top:20px;}
  .resend-btn{background:none;border:none;font-family:Karla,sans-serif;font-size:15px;font-weight:700;color:var(--teal);cursor:pointer;}
  .resend-count{font-size:15px;color:var(--gray);font-weight:600;}
  .error{color:#E53935;font-size:14px;font-weight:700;margin-top:8px;}
  .tos{font-size:13px;color:var(--gray);font-weight:500;margin-top:12px;line-height:1.5;}
  .tos a{color:var(--teal);}
  .spin{display:inline-block;animation:spin 0.8s linear infinite;}
  @keyframes spin{to{transform:rotate(360deg);}}
  .loading-screen{display:flex;align-items:center;justify-content:center;height:100vh;font-family:Karla,sans-serif;color:#172B4D;font-size:17px;font-weight:600;}
  #msg91-captcha{margin-bottom:12px;}
  .seg{display:flex;background:#fff;border:2px solid var(--border);border-radius:14px;padding:4px;gap:4px;margin-bottom:20px;}
  .seg button{flex:1;padding:10px 8px;border:none;border-radius:10px;background:transparent;font-family:Karla,sans-serif;font-size:16px;font-weight:800;color:var(--gray);cursor:pointer;}
  .seg button[aria-pressed="true"]{background:var(--navy);color:#fff;}
  .skip-btn{display:block;width:100%;margin-top:14px;background:none;border:none;font-family:Karla,sans-serif;font-size:16px;font-weight:700;color:var(--gray);cursor:pointer;text-decoration:underline;}
  .note{font-size:14px;color:var(--gray);font-weight:500;line-height:1.5;margin-top:14px;}
  .otp-row.long{gap:6px;}
  .otp-row.long .otp-box{width:38px;height:50px;font-size:19px;}
`

type Profile = { name: string | null; phone: string | null; email: string | null }
type LinkKind = 'phone' | 'email'

// Prevent open redirect — only allow relative paths we control
function safeRedirect(raw: string | null, fallback: string): string {
  if (!raw) return fallback
  if (raw.startsWith('/') && !raw.startsWith('//') && !raw.includes('\\')) return raw
  return fallback
}

/** MSG91 hands the verified token back in slightly different shapes; accept all.
 *  Priority order matters: 'access-token' / 'accessToken' / 'token' / 'jwt'
 *  are the real JWT fields. 'message' is a human-readable status string that
 *  MSG91 also sets (e.g. "OTP verified") — always try it LAST so we never
 *  mistake a status message for the actual token. */
function extractToken(data: unknown): string | null {
  if (!data) return null
  if (typeof data === 'string') return data
  if (typeof data === 'object') {
    const d = data as Record<string, unknown>
    for (const k of ['access-token', 'accessToken', 'token', 'jwt', 'message']) {
      if (typeof d[k] === 'string' && d[k]) return d[k] as string
    }
  }
  return null
}

const errText = (e: unknown): string | null =>
  typeof e === 'string' ? e
  : (e && typeof e === 'object' && typeof (e as { message?: unknown }).message === 'string')
      ? (e as { message: string }).message
  : null

export default function AuthPage() {
  const router = useRouter()
  const sb = createClient()
  // start → otp (sign in) → name (new accounts) → link → linkOtp (add the other contact)
  const [step, setStep]         = useState<'start'|'otp'|'name'|'link'|'linkOtp'>('start')
  const [method, setMethod]     = useState<LinkKind>(emailEnabled ? 'email' : 'phone')
  const [phone, setPhone]       = useState('')
  const [email, setEmail]       = useState('')
  const [otp, setOtp]           = useState<string[]>(Array(OTP_LEN).fill(''))
  const [name, setName]         = useState('')
  const [loading, setLoading]   = useState(false)
  const [checking, setChecking] = useState(true)
  const [error, setError]       = useState('')
  const [countdown, setCountdown] = useState(0)
  const [widgetReady, setWidgetReady] = useState(false)
  const [reviewMode, setReviewMode] = useState(false) // Play reviewer demo number — no SMS
  // 18+ only (Terms). Sent to the server, which refuses sign-in without it. A ref
  // because handleToken is a stable callback that would otherwise see a stale value.
  const [adultConfirmed, setAdultConfirmed] = useState(false)
  // Separate, explicit consent for sensitive (health-related) information —
  // UK/EU GDPR Art. 9(2)(a). Must not be bundled into the Terms checkbox.
  const [sensitiveConsent, setSensitiveConsent] = useState(false)
  const consentRef = useRef(false)
  useEffect(() => { consentRef.current = sensitiveConsent }, [sensitiveConsent])
  const adultRef = useRef(false)
  useEffect(() => { adultRef.current = adultConfirmed }, [adultConfirmed])
  const otpRefs = useRef<(HTMLInputElement|null)[]>([])
  const handledRef = useRef(false)      // guards the final navigation
  const tokenHandledRef = useRef(false) // guards double token delivery (verifyOtp cb + config.success)

  // Adding the other contact after sign-in (PROJECT.md §8.1).
  const [linkKind, setLinkKind] = useState<LinkKind>('phone')
  const [linkRequired, setLinkRequired] = useState(false)
  const linkingRef = useRef(false)      // MSG91 token → /api/auth/link-phone instead of sign-in
  const pendingRef = useRef<{ dest: string; isNew: boolean }>({ dest: '/browse', isNew: false })

  const [isListenerMode, setIsListenerMode] = useState(false)
  // /auth?redirect=/admin: staff sign-in. No seeker consent boxes, no name or
  // add-contact steps — the server only honours it for contacts on the admin list.
  const [isAdminMode, setIsAdminMode] = useState(false)
  const adminModeRef = useRef(false)
  useEffect(() => { adminModeRef.current = isAdminMode }, [isAdminMode])
  // Came from Talk now: the seeker already chose a topic — say this is the last step.
  const [fromTalk, setFromTalk] = useState(false)
  const [country, setCountry] = useState<Country>(DEFAULT_COUNTRY)
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const dropdownRef = useRef<HTMLDivElement>(null)
  const dropdownId = useId()

  // Which kind of code the boxes are for right now.
  const channel: LinkKind = step === 'linkOtp' ? linkKind : method
  const codeLen = channel === 'email' ? EMAIL_OTP_LEN : OTP_LEN

  // National number without the trunk 0 (UK 07… → 7…), checked against the
  // country's numbering plan so no SMS is paid for an impossible number.
  const digits = () => nationalNumber(phone, country.code) ?? looseDigits(phone)
  const isValidPhone = () => nationalNumber(phone, country.code) !== null
  const [countryQuery, setCountryQuery] = useState('')
  const isValidEmail = () => /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email.trim())

  function getDestination(): string {
    const stored = sessionStorage.getItem('auth_redirect')
    const mode = sessionStorage.getItem('auth_mode')
    // Default fallback — if the user came from a topic page (/browse?topic=X),
    // that topic was stored in sessionStorage.howwasyourday_last_topic by browse/page.tsx.
    let fallback = mode === 'listener' ? '/dashboard' : '/browse'
    if (mode !== 'listener') {
      try {
        const lastTopic = sessionStorage.getItem('howwasyourday_last_topic')
        if (lastTopic) {
          fallback = `/browse?topic=${encodeURIComponent(lastTopic)}`
          // Also keep a copy for the WelcomeBanner modal (browse clears the other key).
          sessionStorage.setItem('howwasyourday_intent_topic', lastTopic)
        }
      } catch { /* sessionStorage unavailable */ }
    }
    return safeRedirect(stored, fallback)
  }

  async function loadProfile(): Promise<Profile | null> {
    try {
      const p = await fetch('/api/auth/profile')
      if (!p.ok) return null
      const d = await p.json()
      return { name: d?.name ?? null, phone: d?.phone ?? null, email: d?.email ?? null }
    } catch { return null }
  }

  function go(dest: string, isNew: boolean) {
    sessionStorage.removeItem('auth_redirect')
    sessionStorage.removeItem('auth_mode')
    if (isNew) sessionStorage.setItem('howwasyourday_welcome_new', '1')
    handledRef.current = true
    window.location.assign(dest)
  }

  function openLink(kind: LinkKind, required: boolean) {
    setLinkKind(kind)
    setLinkRequired(required)
    setError('')
    setOtp(Array(kind === 'email' ? EMAIL_OTP_LEN : OTP_LEN).fill(''))
    setStep('link')
    setLoading(false)
  }

  // Signed in and named: ask for the contact they did not sign in with, then go on.
  // Listeners must have a mobile (payouts, safety); everything else can be skipped.
  function continueAfterProfile(p: Profile | null, dest: string, isNew: boolean) {
    pendingRef.current = { dest, isNew }
    const listener = sessionStorage.getItem('auth_mode') === 'listener'
    if (p && !p.phone && widgetConfigured) { openLink('phone', listener); return }
    if (p && !p.email && emailEnabled) { openLink('email', false); return }
    go(dest, isNew)
  }

  // Session cookies are now set by the server route. Decide new-vs-returning
  // by asking the server for a profile name (admin read, bypasses RLS).
  async function afterSignIn() {
    if (adminModeRef.current) { go(getDestination(), false); return }
    const p = await loadProfile()
    if (!p?.name) { setStep('name'); setLoading(false); return }
    continueAfterProfile(p, getDestination(), false)
  }

  // Exchange the widget token for a Supabase session (sign-in), or add the
  // verified number to the signed-in account (linking), then route the user.
  const handleToken = useCallback(async (raw: unknown) => {
    const token = extractToken(raw)
    if (!token || tokenHandledRef.current) return
    tokenHandledRef.current = true
    setError('')
    setLoading(true)
    const linking = linkingRef.current
    try {
      const res = await fetch(linking ? '/api/auth/link-phone' : '/api/auth/phone-widget', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // country is stored as users.account_country (informational). sensitiveDataConsent
        // records the separate explicit consent (UK/EU GDPR Art. 9) ticked on the first step.
        body: JSON.stringify(linking
          ? { token }
          : { token, country: country.code, ageConfirmed: adultRef.current, sensitiveDataConsent: consentRef.current, adminSignIn: adminModeRef.current }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data?.error || (linking ? 'Could not add your number. Please try again.' : 'Could not sign you in. Please try again.'))
        tokenHandledRef.current = false
        setLoading(false)
        return
      }
      if (linking) { go(pendingRef.current.dest, pendingRef.current.isNew); return }
      await afterSignIn()
    } catch {
      setError('Network error. Please check your connection and try again.')
      tokenHandledRef.current = false
      setLoading(false)
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Transitional Google sign-in (only while email codes are off — see googleEnabled).
  async function signInWithGoogle() {
    if (!adultConfirmed) { setError('Please confirm you are 18 or older to continue.'); return }
    if (!sensitiveConsent) { setError('Please give your consent to continue.'); return }
    setError('')
    setLoading(true)
    try {
      const res = await fetch('/api/auth/consent-intent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ageConfirmed: true, sensitiveDataConsent: true }),
      })
      if (!res.ok) {
        const d = await res.json().catch(() => ({}))
        setError(d?.error || 'Could not start Google sign-in. Please try again.')
        setLoading(false)
        return
      }
      const { error: oauthErr } = await sb.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: `${window.location.origin}/auth/callback`, queryParams: { prompt: 'select_account' } },
      })
      if (oauthErr) { setError('Could not start Google sign-in. Please try again.'); setLoading(false) }
    } catch {
      setError('Network error. Please check your connection and try again.')
      setLoading(false)
    }
  }

  // Google Play reviewer login (lib/review-login.ts): the demo number gets a
  // fixed code instead of an SMS. Returns true if this number is the demo one.
  async function isReviewNumber(phone: string): Promise<boolean> {
    try {
      const res = await fetch('/api/auth/review-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone }),
      })
      if (!res.ok) return false
      return (await res.json())?.review === true
    } catch { return false }
  }

  // Keep the widget's config callback pointing at the latest handleToken.
  const handleTokenRef = useRef(handleToken)
  useEffect(() => { handleTokenRef.current = handleToken }, [handleToken])

  // Read redirect/mode + resume any existing session.
  useEffect(() => {
    if (typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    const redirect = params.get('redirect')
    const mode = params.get('mode')
    const link = params.get('link')
    if (redirect) sessionStorage.setItem('auth_redirect', redirect)
    if (mode) sessionStorage.setItem('auth_mode', mode)
    if (mode === 'listener') setIsListenerMode(true)
    if (redirect?.startsWith('/talk')) setFromTalk(true)
    if (redirect === '/admin' || redirect?.startsWith('/admin/') || redirect?.startsWith('/admin?')) setIsAdminMode(true)
    const oauthError = params.get('error')
    if (oauthError && OAUTH_ERRORS[oauthError]) setError(OAUTH_ERRORS[oauthError])
    const fromGoogle = params.get('oauth') === '1'

    // A transient getUser() error is not "signed out" (CLAUDE.md): we only ever
    // show the sign-in form then, never redirect, so the user can just retry.
    sb.auth.getUser().then(async ({ data: { user } }) => {
      if (user && fromGoogle && !handledRef.current) {
        setLoading(true)
        setChecking(false)
        afterSignIn()
        return
      }
      if (user && !handledRef.current) {
        const dest = safeRedirect(sessionStorage.getItem('auth_redirect'), mode === 'listener' ? '/dashboard' : '/browse')
        // Asked to add a contact (profile / dashboard / become-listener), or a
        // listener without the mobile they need: show that step, don't bounce back.
        if (link === 'phone' || link === 'email' || mode === 'listener') {
          const p = await loadProfile()
          const want: LinkKind | null =
            link === 'phone' || link === 'email' ? link
            : (mode === 'listener' && p && !p.phone) ? 'phone' : null
          const available = want === 'phone' ? widgetConfigured : want === 'email' ? emailEnabled : false
          if (p && want && available && !p[want]) {
            pendingRef.current = { dest, isNew: false }
            openLink(want, want === 'phone' && mode === 'listener')
            setChecking(false)
            return
          }
        }
        handledRef.current = true
        sessionStorage.removeItem('auth_redirect')
        router.replace(dest)
        return
      }
      setChecking(false)
    }).catch(() => setChecking(false))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Load MSG91's widget script once and initialise it.
  useEffect(() => {
    if (!widgetConfigured || typeof window === 'undefined') return
    if (window.initSendOTP) { setWidgetReady(true); return }

    const configuration = {
      widgetId: WIDGET_ID,
      tokenAuth: TOKEN_AUTH,
      exposeMethods: true, // drive the UI ourselves; also hides MSG91's popup
      captchaRenderId: 'msg91-captcha',
      success: (d: unknown) => { handleTokenRef.current(d) }, // token can arrive here…
      failure: (e: unknown) => { setError(errText(e) || 'Verification failed. Please try again.') },
    }

    const urls = ['https://verify.msg91.com/otp-provider.js', 'https://verify.phone91.com/otp-provider.js']
    let i = 0
    let cancelled = false
    const attempt = () => {
      if (cancelled) return
      const s = document.createElement('script')
      s.src = urls[i]
      s.async = true
      s.onload = () => {
        if (typeof window.initSendOTP === 'function') {
          window.initSendOTP(configuration)
          setWidgetReady(true)
        }
      }
      s.onerror = () => { i++; if (i < urls.length) attempt() }
      document.head.appendChild(s)
    }
    attempt()
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    if (countdown <= 0) return
    const t = setTimeout(() => setCountdown(c => c-1), 1000)
    return () => clearTimeout(t)
  }, [countdown])

  // Start on the visitor's own country when the browser says where they are
  // (en-US → United States); the UK otherwise. Listeners adding the mobile they
  // need stay on the UK (PROJECT.md §14: listeners live in the UK).
  useEffect(() => {
    if (isListenerMode) { setCountry(DEFAULT_COUNTRY); return }
    try {
      const region = new Intl.Locale(navigator.language).maximize().region
      const hit = region && COUNTRIES.find(c => c.code === region)
      if (hit) setCountry(hit)
    } catch { /* keep the UK */ }
  }, [isListenerMode])

  // Close country dropdown on outside click or Escape
  useEffect(() => {
    if (!dropdownOpen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setDropdownOpen(false) }
    const onClick = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) setDropdownOpen(false)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onClick)
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onClick) }
  }, [dropdownOpen])

  function consentOk(): boolean {
    if (isAdminMode) return true
    if (!adultConfirmed) { setError('Please confirm you are 18 or older to continue.'); return false }
    if (!sensitiveConsent) { setError('Please give your consent to continue.'); return false }
    return true
  }

  function phoneError(): string | null {
    if (isValidPhone()) return null
    return `Enter a valid mobile number for ${country.name}`
  }

  // Send an SMS code — for sign-in (forLink=false) or to add a number (forLink=true).
  async function requestOtp(forLink = false) {
    setError('')
    if (!forLink && !consentOk()) return
    const pe = phoneError(); if (pe) { setError(pe); return }
    linkingRef.current = forLink
    const nextStep = forLink ? 'linkOtp' : 'otp'
    if (!forLink) {
      setLoading(true)
      const review = await isReviewNumber(country.dialCode + digits())
      setReviewMode(review)
      setLoading(false)
      if (review) { setOtp(Array(OTP_LEN).fill('')); setStep('otp'); return }
    }
    if (!widgetReady || typeof window.sendOtp !== 'function') {
      setError('Verification is still loading — give it a second and try again.')
      return
    }
    tokenHandledRef.current = false
    setLoading(true)
    // MSG91 expects the number WITHOUT '+': dialCode + local digits (no leading 0)
    window.sendOtp(
      country.dialCode + digits(),
      () => { setLoading(false); setOtp(Array(OTP_LEN).fill('')); setStep(nextStep); setCountdown(30) },
      (err) => { setLoading(false); setError(errText(err) || 'Could not send the code. Please try again.') },
    )
  }

  // Send an email code — for sign-in or to add an email to this account.
  async function requestEmailCode(forLink = false) {
    setError('')
    if (!forLink && !consentOk()) return
    if (!isValidEmail()) { setError('Enter a valid email address.'); return }
    setLoading(true)
    try {
      const res = await fetch(forLink ? '/api/auth/link-email' : '/api/auth/email-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(forLink
          ? { action: 'send', email: email.trim() }
          : { action: 'send', email: email.trim(), ageConfirmed: adultRef.current, sensitiveDataConsent: consentRef.current, adminSignIn: adminModeRef.current }),
      })
      const data = await res.json().catch(() => ({}))
      setLoading(false)
      if (!res.ok) { setError(data?.error || 'Could not send the code. Please try again.'); return }
      if (forLink && data?.already) { go(pendingRef.current.dest, pendingRef.current.isNew); return }
      setOtp(Array(EMAIL_OTP_LEN).fill(''))
      setStep(forLink ? 'linkOtp' : 'otp')
      setCountdown(60)
    } catch {
      setLoading(false)
      setError('Network error. Please check your connection and try again.')
    }
  }

  async function verifyEmailCode(code: string, forLink: boolean) {
    setLoading(true)
    try {
      const res = await fetch(forLink ? '/api/auth/link-email' : '/api/auth/email-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(forLink
          ? { action: 'verify', email: email.trim(), code }
          : { action: 'verify', email: email.trim(), code, ageConfirmed: adultRef.current, sensitiveDataConsent: consentRef.current, adminSignIn: adminModeRef.current }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { setError(data?.error || 'Incorrect code. Please check and try again.'); setLoading(false); return }
      if (forLink) { go(pendingRef.current.dest, pendingRef.current.isNew); return }
      await afterSignIn()
    } catch {
      setError('Network error. Please check your connection and try again.')
      setLoading(false)
    }
  }

  function verify() {
    setError('')
    const code = otp.join('')
    if (code.length < codeLen) { setError(`Enter the full ${codeLen}-digit code`); return }
    const forLink = step === 'linkOtp'
    if (channel === 'email') { verifyEmailCode(code, forLink); return }
    if (!forLink && reviewMode) { verifyReview(code); return }
    if (typeof window.verifyOtp !== 'function') { setError('Verification not ready. Please try again.'); return }
    linkingRef.current = forLink
    setLoading(true)
    window.verifyOtp(
      code,
      (d: unknown) => { handleToken(d) }, // …or here. handleToken de-dupes.
      (err: unknown) => { setLoading(false); setError(errText(err) || 'Incorrect code. Please check and try again.') },
    )
  }

  async function verifyReview(code: string) {
    setLoading(true)
    try {
      const res = await fetch('/api/auth/review-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: country.dialCode + digits(), code, country: country.code, ageConfirmed: adultRef.current, sensitiveDataConsent: consentRef.current }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { setError(data?.error || 'Incorrect code. Please check and try again.'); setLoading(false); return }
      await afterSignIn()
    } catch {
      setError('Network error. Please check your connection and try again.')
      setLoading(false)
    }
  }

  function resend() {
    setError('')
    const forLink = step === 'linkOtp'
    if (channel === 'email') { requestEmailCode(forLink); return }
    if (reviewMode && !forLink) return
    // Re-send via sendOtp (robust) rather than guessing retryOtp's channel code.
    if (typeof window.sendOtp === 'function') {
      window.sendOtp(country.dialCode + digits(), () => setCountdown(30), (err) => setError(errText(err) || 'Could not resend. Please try again.'))
    }
  }

  async function saveName() {
    setError('')
    if (name.trim().length < 2) { setError('Enter at least a first name'); return }
    setLoading(true)
    const { data: { user } } = await sb.auth.getUser()
    if (!user) { setError('Session expired. Please try again.'); setLoading(false); return }

    let saveErrMsg: string | null = null
    try {
      const res = await fetch('/api/auth/profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim() }),
      })
      if (!res.ok) saveErrMsg = (await res.json().catch(() => ({}))).error || 'Could not save your profile. Please try again.'
    } catch { saveErrMsg = 'Network error. Please check your connection and try again.' }
    if (saveErrMsg) { setLoading(false); setError(saveErrMsg); return }

    const storedRedirect = sessionStorage.getItem('auth_redirect')
    const mode = sessionStorage.getItem('auth_mode')
    let listenerDest = '/become-listener'
    if (mode === 'listener' && !storedRedirect) {
      try {
        const appRes = await sb.from('listener_applications').select('id', { count: 'exact', head: true }).eq('user_id', user.id)
        if ((appRes.count ?? 0) > 0) listenerDest = '/dashboard'
      } catch { /* default to /become-listener */ }
    }
    // A brand-new seeker with nowhere specific to go starts at Talk now — the
    // match-first entry — rather than the full listener list.
    const dest = storedRedirect ? getDestination() : mode === 'listener' ? listenerDest : '/talk?src=signup'
    continueAfterProfile(await loadProfile(), dest, true)
  }

  function handleOtpChange(i: number, val: string) {
    if (!/^\d*$/.test(val)) return
    const next = [...otp]; next[i] = val.slice(-1); setOtp(next)
    if (val && i < codeLen - 1) otpRefs.current[i+1]?.focus()
    if (next.every(d => d) && next.length === codeLen) {
      setTimeout(() => { if (!loading) document.getElementById('verify-btn')?.click() }, 100)
    }
  }
  function handleOtpKey(i: number, e: React.KeyboardEvent) {
    if (e.key === 'Backspace' && !otp[i] && i > 0) otpRefs.current[i-1]?.focus()
  }
  function handleOtpPaste(e: React.ClipboardEvent) {
    const ds = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, codeLen)
    if (ds.length < codeLen) return
    e.preventDefault()
    setOtp(ds.split(''))
    setTimeout(() => { if (!loading) document.getElementById('verify-btn')?.click() }, 100)
  }

  if (checking) {
    return (<><style dangerouslySetInnerHTML={{ __html: S }} /><div className="loading-screen">Checking your session…</div></>)
  }

  if (!widgetConfigured && !emailEnabled && !googleEnabled) {
    return (
      <>
        <style dangerouslySetInnerHTML={{ __html: S }} />
        <div className="page">
          <div className="topbar"><a href="/" className="back">←</a><img className="logo" src="/brand/logo.png?v=3" alt="How Was Your Day" /><div className="spacer" /></div>
          <div className="content">
            <div className="step-icon">🔧</div>
            <h1>Sign-in is being set up</h1>
            <p className="subtitle">Sign-in isn&apos;t configured yet. Please check back shortly.</p>
          </div>
        </div>
      </>
    )
  }

  const bothMethods = emailEnabled && widgetConfigured
  const otherName = (k: LinkKind) => k === 'email' ? 'email address' : 'mobile number'

  // The mobile-number input (sign-in and add-a-number share it).
  const phoneInput = (onEnter: () => void) => (
    <>
      <label className="label">Mobile number</label>
      <div className="phone-wrap">
        {/* Custom country code dropdown — emoji flags render properly in a div-based list */}
        <div className="country-btn-wrap" ref={dropdownRef}>
          <button
            type="button"
            className="country-btn"
            aria-haspopup="listbox"
            aria-expanded={dropdownOpen}
            aria-controls={dropdownId}
            aria-label={`Country: ${country.name} +${country.dialCode}`}
            onClick={() => setDropdownOpen(o => !o)}
          >
            <span className="flag">{country.flag}</span>
            <span className="dial">+{country.dialCode}</span>
          </button>
          <span className="country-caret" aria-hidden="true">▾</span>
          {dropdownOpen && (
            <div id={dropdownId} className="country-panel" role="listbox" aria-label="Select country">
              <input className="country-search" type="search" autoFocus placeholder="Search country or code"
                aria-label="Search country" value={countryQuery} onChange={e => setCountryQuery(e.target.value)} />
              {COUNTRIES.filter(c => {
                const q = countryQuery.trim().toLowerCase().replace(/^\+/, '')
                return !q || c.name.toLowerCase().includes(q) || c.dialCode.startsWith(q) || c.code.toLowerCase() === q
              }).map(c => (
                <button
                  key={c.code}
                  type="button"
                  role="option"
                  aria-selected={c.code === country.code}
                  className={`country-option${c.code === country.code ? ' selected' : ''}`}
                  onClick={() => { setCountry(c); setPhone(''); setError(''); setCountryQuery(''); setDropdownOpen(false) }}
                >
                  <span className="opt-flag">{c.flag}</span>
                  <span className="opt-dial">+{c.dialCode}</span>
                  <span className="opt-name">{c.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <input
          className="phone-input"
          type="tel"
          inputMode="numeric"
          maxLength={20} // digits + spaces; isValidPhone() checks the real length for the country
          placeholder={country.code === 'GB' ? '07700 900123' : 'Mobile number'}
          autoFocus
          aria-label="Mobile number"
          value={phone}
          onChange={e => setPhone(e.target.value.replace(/[^\d\s]/g, ''))}
          onKeyDown={e => e.key === 'Enter' && onEnter()}
        />
      </div>
    </>
  )

  const emailInput = (onEnter: () => void) => (
    <>
      <label className="label" htmlFor="email-input">Email address</label>
      <input id="email-input" className="text-input" type="email" inputMode="email" autoComplete="email"
        placeholder="you@example.com" autoFocus value={email}
        onChange={e => setEmail(e.target.value)}
        onKeyDown={e => e.key === 'Enter' && onEnter()} />
    </>
  )

  const codeTarget = channel === 'email' ? email.trim() : `+${country.dialCode} ${digits()}`

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: S }} />
      <div className="page">
        <div className="topbar">
          {step === 'otp'
            ? <button className="back" aria-label="Back" onClick={() => { setStep('start'); setError('') }}>←</button>
            : step === 'linkOtp'
              ? <button className="back" aria-label="Back" onClick={() => { setStep('link'); setError('') }}>←</button>
              : step === 'start'
                ? <a href="/" className="back" aria-label="Home">←</a>
                : <div className="spacer" />}
          <img className="logo" src="/brand/logo.png?v=3" alt="How Was Your Day" />
          <div className="spacer" />
        </div>

        <div className="content">
          {step === 'start' && (
            <>
              <div className="step-icon">{isListenerMode ? '🎧' : !emailEnabled && !widgetConfigured ? '👋' : method === 'email' ? '✉️' : '📱'}</div>
              <h1>{isAdminMode ? 'Admin sign in' : isListenerMode ? 'Listener sign in' : fromTalk ? 'One last step' : 'Sign in or create an account'}</h1>
              <p className="subtitle">
                {isAdminMode
                  ? "Sign in with your admin email or mobile number. Only admin accounts receive a code. You'll enter your admin PIN next."
                  : isListenerMode
                  ? (emailEnabled || widgetConfigured) ? 'Sign in with the email or mobile number you registered with.' : 'Sign in to your listener dashboard.'
                  : fromTalk
                    ? "Confirm it's you with a one-time code, and we'll connect you with a listener straight away. Your details are never shown to them."
                    : (emailEnabled || widgetConfigured)
                      ? "We'll send you a one-time code — no password needed. No spam, ever."
                      : 'Listeners see only the first name you choose. No spam, ever.'}
              </p>
              {bothMethods && (
                <div className="seg" role="group" aria-label="Sign in with">
                  <button type="button" aria-pressed={method === 'email'} onClick={() => { setMethod('email'); setError('') }}>Email</button>
                  <button type="button" aria-pressed={method === 'phone'} onClick={() => { setMethod('phone'); setError('') }}>Mobile</button>
                </div>
              )}
              {method === 'email' && emailEnabled && emailInput(() => requestEmailCode())}
              {method === 'phone' && widgetConfigured && phoneInput(() => requestOtp())}
              {error && <p className="error">{error}</p>}
              {!isAdminMode && (<>
              <label className="tos" style={{ display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer', textAlign: 'left' }}>
                <input type="checkbox" checked={adultConfirmed} onChange={e => setAdultConfirmed(e.target.checked)} style={{ width: 18, height: 18, marginTop: 1, flexShrink: 0, accentColor: '#C2471A' }} />
                <span>I am 18 or older. How Was Your Day is for adults only. I agree to the <a href="/terms">Terms</a> and have read the <a href="/privacy">Privacy Policy</a>.</span>
              </label>
              <label className="tos" style={{ display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer', textAlign: 'left' }}>
                <input type="checkbox" checked={sensitiveConsent} onChange={e => setSensitiveConsent(e.target.checked)} style={{ width: 18, height: 18, marginTop: 1, flexShrink: 0, accentColor: '#C2471A' }} />
                <span>I explicitly consent to How Was Your Day processing what I share about my wellbeing and mental health in conversations, so the service can work and keep people safe. I can withdraw this consent at any time by deleting my account (<a href="/privacy#sensitive">how we use it</a>).</span>
              </label>
              </>)}
              {method === 'email' && emailEnabled && (
                <button className="btn" onClick={() => requestEmailCode()} disabled={loading || !isValidEmail() || (!isAdminMode && (!adultConfirmed || !sensitiveConsent))}>
                  {loading ? <span className="spin">⟳</span> : 'Email me a code →'}
                </button>
              )}
              {method === 'phone' && widgetConfigured && (
                <button className="btn" onClick={() => requestOtp()} disabled={loading || !isValidPhone() || (!isAdminMode && (!adultConfirmed || !sensitiveConsent))}>
                  {loading ? <span className="spin">⟳</span> : !widgetReady ? 'Loading…' : 'Text me a code →'}
                </button>
              )}
              {bothMethods && !isAdminMode && (
                <p className="note">Use the same email or number each time. Once you&apos;re in, we&apos;ll ask for your {otherName(method === 'email' ? 'phone' : 'email')} too, so you can sign in either way. Listeners never see either.</p>
              )}
              {googleEnabled && !isAdminMode && (
                <>
                  {widgetConfigured && <div className="or-divider" aria-hidden="true"><span>or</span></div>}
                  <button type="button" className="btn btn-google" onClick={signInWithGoogle} disabled={loading || !adultConfirmed || !sensitiveConsent}>
                    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
                    Continue with Google
                  </button>
                  <p className="note" style={{ textAlign: 'center' }}>
                    Listeners see only the first name you choose.
                    {widgetConfigured && ' Signing in with Google and with your phone creates two separate accounts.'}
                  </p>
                </>
              )}
            </>
          )}

          {(step === 'otp' || step === 'linkOtp') && (
            <>
              <div className="step-icon">🔐</div>
              <h1>Enter the code</h1>
              <p className="subtitle">
                {channel === 'email'
                  ? <>We emailed a {codeLen}-digit code to {codeTarget}. It can take a minute — check your spam folder too.</>
                  : <>Sent to {codeTarget}</>}
              </p>
              <div className={`otp-row${codeLen > 6 ? ' long' : ''}`} onPaste={handleOtpPaste}>
                {otp.map((d,i) => (
                  <input key={`${channel}-${i}`} ref={el => { otpRefs.current[i] = el }} className="otp-box"
                    type="text" inputMode="numeric" maxLength={1} value={d} autoFocus={i===0}
                    autoComplete={i === 0 ? 'one-time-code' : 'off'}
                    aria-label={`Code digit ${i + 1}`}
                    onChange={e => handleOtpChange(i, e.target.value)}
                    onKeyDown={e => handleOtpKey(i, e)} />
                ))}
              </div>
              {error && <p className="error" style={{textAlign:'center'}}>{error}</p>}
              <button id="verify-btn" className="btn" onClick={verify} disabled={loading || otp.join('').length < codeLen}>
                {loading ? <span className="spin">⟳</span> : 'Verify & continue →'}
              </button>
              <div className="resend-row">
                {countdown > 0
                  ? <span className="resend-count">Resend in {countdown}s</span>
                  : <button className="resend-btn" onClick={resend}>Resend code</button>}
              </div>
            </>
          )}

          {step === 'name' && (
            <>
              <div className="step-icon">👋</div>
              <h1>What should we call you?</h1>
              <p className="subtitle">{isListenerMode ? 'Just a first name. This is what seekers will see on your profile.' : 'Just a first name. This is what listeners will see.'}</p>
              <label className="label">Your first name</label>
              <input className="text-input" type="text" placeholder="e.g. Sam" autoFocus
                aria-label="Your first name"
                value={name} onChange={e => setName(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && saveName()} />
              {error && <p className="error">{error}</p>}
              <button className="btn" onClick={saveName} disabled={loading || name.trim().length < 2}>
                {loading ? <span className="spin">⟳</span> : "Let's go →"}
              </button>
            </>
          )}

          {step === 'link' && (
            <>
              <div className="step-icon">{linkKind === 'email' ? '✉️' : '📱'}</div>
              <h1>{linkKind === 'email' ? 'Add your email' : 'Add your mobile number'}</h1>
              <p className="subtitle">
                {linkKind === 'phone'
                  ? linkRequired
                    ? 'Listeners need a verified UK mobile number — it’s for payouts and safety. Seekers never see it.'
                    : 'So you can also sign in with a code by text. Listeners never see it.'
                  : 'So you can also sign in with a code by email, and get back into your account if you change phone. Listeners never see it.'}
              </p>
              {linkKind === 'email' ? emailInput(() => requestEmailCode(true)) : phoneInput(() => requestOtp(true))}
              {error && <p className="error">{error}</p>}
              {linkKind === 'email' ? (
                <button className="btn" onClick={() => requestEmailCode(true)} disabled={loading || !isValidEmail()}>
                  {loading ? <span className="spin">⟳</span> : 'Email me a code →'}
                </button>
              ) : (
                <button className="btn" onClick={() => requestOtp(true)} disabled={loading || !isValidPhone()}>
                  {loading ? <span className="spin">⟳</span> : !widgetReady ? 'Loading…' : 'Text me a code →'}
                </button>
              )}
              {linkRequired
                ? <button type="button" className="skip-btn" onClick={async () => {
                    await sb.auth.signOut().catch(() => {})
                    window.location.assign('/auth?mode=listener')
                  }}>Sign out and use a different account</button>
                : <button type="button" className="skip-btn" onClick={() => go(pendingRef.current.dest, pendingRef.current.isNew)}>Skip for now</button>}
            </>
          )}
          {/* MSG91's invisible-captcha renders here when required (always in the DOM for the widget). */}
          {widgetConfigured && <div id="msg91-captcha" style={{ marginTop: 16 }} />}
        </div>
      </div>
    </>
  )
}
