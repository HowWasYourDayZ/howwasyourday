'use client'
import BrandMark from '@/app/components/BrandMark'
import UpcomingSessions from '@/app/components/UpcomingSessions'
import AddContactCard from '@/app/components/AddContactCard'
import { formatGBP, formatRate } from '@/lib/money'
export const dynamic = 'force-dynamic'
import { syncServerClock, serverNow } from '@/lib/server-clock'
import { useState, useEffect, useRef, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { createBrowserClient } from '@supabase/ssr'
import { LANGUAGES, MIN_LISTENER_RATE, MAX_LISTENER_RATE, LISTENER_SERVICE_FEE_RATE, REQUEST_RESPONSE_WINDOW_SECS, VOICE_PRICING_ENABLED, VOICE_RATE_PREMIUM, STALE_HEARTBEAT_MINS, AWAY_WITH_ALERTS_MINS, LEAVE_GRACE_SECS } from '@/lib/constants'
import { SHOW_LISTENER_GROWTH_NOTICE, SHOW_LISTENER_PRICING_UPDATE_NOTICE } from '@/lib/feature-flags'
import { PRICING_NOTICE } from '@/lib/listener-announcements'
import { estimateListenerTakeHome } from '@/lib/session-billing'
import { showToast } from '@/lib/toast'
import { registerPushNotifications, getAlertStatus, getLastPushFailure, waitForTestPush, showLocalNotification, closeLocalNotifications, howWasYourDayApp, type AlertStatus } from '@/lib/firebase-client'
import { compressImage, extForType, MAX_INPUT_BYTES } from '@/lib/compress-image'
import Avatar from '@/app/components/Avatar'
import { TAGLINE_PHRASES, TAGLINE_PICK, LIVED_MIN_CHARS, LIVED_MAX_CHARS } from '@/lib/listener-onboarding'

let _sb: ReturnType<typeof createBrowserClient> | null = null
function initSb() {
  if (!_sb) _sb = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )
  return _sb
}
const sb = new Proxy({} as ReturnType<typeof createBrowserClient>, {
  get(_, prop) {
    const client = initSb()
    const val = (client as ReturnType<typeof createBrowserClient>)[prop as keyof ReturnType<typeof createBrowserClient>]
    return typeof val === 'function' ? (val as (...a: unknown[]) => unknown).bind(client) : val
  }
})

// Seconds a listener has to answer an incoming request. Single source of truth
// lives in lib/constants (REQUEST_RESPONSE_WINDOW_SECS) so the listener countdown,
// the seeker's waiting screen, and the server-side cancel can never drift apart.
const RESPONSE_WINDOW_SECS = REQUEST_RESPONSE_WINDOW_SECS

const SPECIALTY_TAGS = [
  {id:'loneliness',  label:'Loneliness 🌙'},
  {id:'anxiety',     label:'Anxiety 😰'},
  {id:'stress',      label:'Work stress 💼'},
  {id:'burnout',     label:'Burnout 🔥'},
  {id:'career',      label:'Career confusion 🧭'},
  {id:'relationships',label:'Relationships 💬'},
  {id:'breakup',     label:'Breakup & divorce 💔'},
  {id:'grief',       label:'Grief & loss 🌿'},
  {id:'students',    label:'Student pressure 📚'},
  {id:'selfesteem',  label:'Self-esteem 💙'},
  {id:'lgbtq',       label:'LGBTQ+ 🌈'},
  {id:'parenting',   label:'Parenting 👶'},
  {id:'startup',     label:'Startup journey 🚀'},
  {id:'general',     label:'Just need to talk ☕'},
]

const S = `

  *,*::before,*::after{box-sizing:border-box;margin:0;padding:0;}
  :root{--navy:#172B4D;--orange:#E65A22;--blue:#EEDFCB;--cream:#FFFBF3;--gray:#4A5A73;--border:#EEDFCB;--light:#FFF6E8;}
  body{font-family:Karla,sans-serif;background:var(--cream);color:var(--navy);-webkit-font-smoothing:antialiased;}
  .page{max-width:480px;margin:0 auto;padding:0 20px 60px;}
  .topbar{display:flex;align-items:center;justify-content:space-between;padding:16px 0 20px;}
  .topbar h1{font-size:22px;font-weight:900;}
  .avail-toggle{display:flex;align-items:center;gap:8px;background:white;border:1.5px solid var(--border);padding:8px 16px;border-radius:50px;cursor:pointer;font-weight:700;font-size:14px;transition:all 0.2s;}
  .avail-toggle.on{border-color:#34C759;background:#F0FFF4;color:#276749;}
  .avail-toggle.off{color:var(--gray);}
  .avail-dot{width:8px;height:8px;border-radius:50%;}
  .avail-dot.on{background:#34C759;} .avail-dot.off{background:#C7C7CC;}
  .stats-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:24px;}
  .stat-card{background:white;border:1.5px solid var(--border);border-radius:18px;padding:18px;}
  .stat-card.accent{background:var(--navy);border-color:var(--navy);}
  .stat-label{font-size:12px;font-weight:700;color:var(--gray);text-transform:uppercase;letter-spacing:0.05em;margin-bottom:6px;}
  .stat-card.accent .stat-label{color:rgba(251,224,204,0.7);}
  .stat-value{font-size:26px;font-weight:900;color:var(--navy);}
  .stat-card.accent .stat-value{color:white;}
  .stat-sub{font-size:13px;color:var(--gray);font-weight:500;margin-top:3px;}
  .stat-card.accent .stat-sub{color:rgba(251,224,204,0.6);}
  .section-title{font-size:17px;font-weight:800;color:var(--navy);margin-bottom:14px;}
  .payout-card{background:white;border:2px solid var(--border);border-radius:18px;padding:20px;margin-bottom:24px;}
  .payout-row{display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;}
  .payout-balance{font-size:32px;font-weight:900;color:var(--navy);}
  .payout-label{font-size:14px;color:var(--gray);font-weight:600;}
  .btn-payout{background:var(--orange);color:white;font-family:Karla,sans-serif;font-weight:800;font-size:15px;padding:12px 24px;border-radius:12px;border:none;cursor:pointer;box-shadow:0 3px 12px rgba(230,90,34,0.3);transition:all 0.2s;}
  .btn-payout:hover{background:#D9531F;}
  .btn-payout:disabled{opacity:.5;cursor:not-allowed;}
  .payout-note{font-size:13px;color:var(--gray);font-weight:500;}
  .session-list{display:flex;flex-direction:column;gap:8px;margin-bottom:28px;}
  .session-item{background:white;border:1.5px solid var(--border);border-radius:14px;padding:14px 16px;display:flex;justify-content:space-between;align-items:center;}
  .session-user{font-size:15px;font-weight:700;color:var(--navy);}
  .session-meta{font-size:13px;color:var(--gray);font-weight:500;margin-top:2px;}
  .session-earn{font-size:16px;font-weight:800;color:#34C759;}
  .profile-section{background:white;border:1.5px solid var(--border);border-radius:18px;padding:18px;margin-bottom:24px;}
  .profile-row{display:flex;align-items:center;gap:14px;}
  .profile-avatar{width:52px;height:52px;border-radius:16px;background:var(--blue);display:flex;align-items:center;justify-content:center;font-weight:900;font-size:18px;color:var(--navy);flex-shrink:0;overflow:hidden;}
  .profile-avatar img{width:100%;height:100%;object-fit:cover;border-radius:16px;}
  .profile-name{font-size:17px;font-weight:800;color:var(--navy);}
  .profile-rate{font-size:14px;color:var(--gray);font-weight:600;}
  .profile-actions{display:flex;gap:8px;margin-top:14px;}
  .btn-edit{flex:1;padding:10px;font-family:Karla,sans-serif;font-weight:700;font-size:14px;color:var(--navy);background:var(--light);border:none;border-radius:10px;cursor:pointer;}
  .btn-share{flex:1;padding:10px;font-family:Karla,sans-serif;font-weight:700;font-size:14px;color:var(--orange);background:#FFF3E0;border:none;border-radius:10px;cursor:pointer;}
  .btn-deactivate{width:100%;margin-top:10px;padding:10px;font-family:Karla,sans-serif;font-weight:700;font-size:13px;color:#B71C1C;background:#FFF5F5;border:1.5px solid #FFCDD2;border-radius:10px;cursor:pointer;transition:all 0.2s;}
  .btn-deactivate:hover{background:#FFEBEE;}
  .btn-deactivate:disabled{opacity:0.5;cursor:not-allowed;}
  .progress-section{margin-bottom:28px;}
  .progress-label{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;}
  .progress-bar{height:8px;background:var(--light);border-radius:4px;overflow:hidden;}
  .progress-fill{height:100%;background:var(--orange);border-radius:4px;transition:width 0.6s ease;}
  .level-label{font-size:13px;font-weight:700;color:var(--gray);}
  .not-listener{text-align:center;padding:60px 20px;}
  .not-listener p{font-size:16px;color:var(--gray);margin-bottom:20px;}
  .btn-apply{background:var(--orange);color:white;font-family:Karla,sans-serif;font-weight:800;font-size:16px;padding:14px 32px;border-radius:50px;border:none;cursor:pointer;}
  .skeleton{background:linear-gradient(90deg,#e8e8e4 25%,#f2f2ee 50%,#e8e8e4 75%);background-size:200% 100%;animation:shimmer 1.5s infinite;border-radius:12px;}
  @keyframes shimmer{0%{background-position:-200% 0}100%{background-position:200% 0}}
  .modal-overlay{position:fixed;inset:0;background:rgba(23,43,77,0.55);z-index:200;display:flex;align-items:flex-end;justify-content:center;padding:0;animation:fadeIn .2s ease;}
  @keyframes fadeIn{from{opacity:0}to{opacity:1}}
  .modal-card{background:white;border-radius:24px 24px 0 0;padding:28px 24px 40px;width:100%;max-width:480px;max-height:90vh;overflow-y:auto;animation:slideUp .25s ease;}
  @keyframes slideUp{from{opacity:0;transform:translateY(40px)}to{opacity:1;transform:translateY(0)}}
  .modal-title{font-size:20px;font-weight:900;color:var(--navy);margin-bottom:20px;}
  .modal-icon{width:56px;height:56px;border-radius:18px;background:var(--orange);display:flex;align-items:center;justify-content:center;font-size:26px;margin:0 auto 16px;}
  .modal-title2{font-size:20px;font-weight:900;color:var(--navy);text-align:center;margin-bottom:8px;}
  .modal-sub{font-size:15px;color:var(--gray);font-weight:600;text-align:center;margin-bottom:20px;}
  .modal-detail{display:flex;justify-content:space-around;background:var(--light);border-radius:14px;padding:14px;margin-bottom:20px;}
  .modal-detail-item{text-align:center;}
  .modal-detail-label{font-size:11px;font-weight:800;color:var(--gray);text-transform:uppercase;letter-spacing:.05em;margin-bottom:4px;}
  .modal-detail-value{font-size:17px;font-weight:900;color:var(--navy);}
  .btn-join-session{width:100%;background:var(--orange);color:white;font-family:Karla,sans-serif;font-weight:800;font-size:17px;padding:15px;border-radius:14px;border:none;cursor:pointer;margin-bottom:10px;box-shadow:0 4px 16px rgba(230,90,34,.35);transition:all .2s;}
  .btn-join-session:hover{background:#D9531F;}
  .btn-dismiss{width:100%;background:transparent;color:var(--gray);font-family:Karla,sans-serif;font-weight:700;font-size:15px;padding:10px;border-radius:14px;border:1.5px solid var(--border);cursor:pointer;}
  .countdown-bar{height:4px;background:var(--border);border-radius:2px;overflow:hidden;margin-bottom:16px;}
  .countdown-fill{height:100%;background:var(--orange);border-radius:2px;transition:width 1s linear;}
  .field-label{font-size:14px;font-weight:800;color:var(--navy);margin-bottom:6px;}
  .field-group{margin-bottom:18px;}
  .field-input{width:100%;padding:12px 14px;font-family:Karla,sans-serif;font-size:15px;color:var(--navy);border:1.5px solid var(--border);border-radius:12px;outline:none;resize:vertical;}
  .field-input:focus{border-color:var(--navy);}
  .tag-grid{display:flex;flex-wrap:wrap;gap:8px;}
  .tag-chip{padding:7px 14px;border:1.5px solid var(--border);border-radius:50px;font-family:Karla,sans-serif;font-size:13px;font-weight:700;color:var(--gray);background:white;cursor:pointer;transition:all .15s;}
  .tag-chip.sel{background:var(--navy);color:white;border-color:var(--navy);}
  .rate-row{display:flex;align-items:center;gap:12px;}
  .rate-input{width:100px;padding:12px 14px;font-family:Karla,sans-serif;font-size:18px;font-weight:900;color:var(--navy);border:1.5px solid var(--border);border-radius:12px;outline:none;text-align:center;}
  .rate-input:focus{border-color:var(--navy);}
  .btn-save-profile{width:100%;background:var(--orange);color:white;font-family:Karla,sans-serif;font-weight:800;font-size:16px;padding:15px;border-radius:14px;border:none;cursor:pointer;margin-top:8px;}
  .btn-save-profile:disabled{opacity:.5;cursor:not-allowed;}
  .btn-cancel{width:100%;background:transparent;color:var(--gray);font-family:Karla,sans-serif;font-weight:700;font-size:15px;padding:10px;border-radius:14px;border:1.5px solid var(--border);cursor:pointer;margin-top:8px;}
  .avatar-edit{display:flex;flex-direction:column;align-items:center;margin-bottom:20px;}
  .avatar-edit-img{width:72px;height:72px;border-radius:20px;background:var(--blue);display:flex;align-items:center;justify-content:center;font-weight:900;font-size:24px;color:var(--navy);overflow:hidden;margin-bottom:8px;}
  .avatar-edit-img img{width:100%;height:100%;object-fit:cover;border-radius:20px;}
  .avatar-upload-btn{font-size:13px;font-weight:700;color:var(--navy);background:var(--light);border:none;cursor:pointer;padding:7px 16px;border-radius:8px;}
`

function ini(n?: string | null) {
  if (!n) return '?'
  return n.split(' ').map(x => x[0] || '').join('').slice(0, 2).toUpperCase()
}

function fmtDate(iso: string) {
  const d = new Date(iso)
  const now = new Date()
  const diff = now.getTime() - d.getTime()
  const days = Math.floor(diff / 86400000)
  if (days === 0) return `Today, ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: true })}`
  if (days === 1) return `Yesterday, ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: true })}`
  return `${days} days ago`
}

type DashProfile = {
  user_id: string; bio?: string; rate_per_min: number; specialty_tags: string[]
  languages_spoken: string[]; total_sessions: number; rating: number
  is_available: boolean; is_approved?: boolean; avatar_url?: string | null; balance: number
  bank_account?: string; ifsc_code?: string; aadhaar_last4?: string; account_holder_name?: string | null
  name?: string; wallet_balance?: number; custom_service_fee_rate?: number | null
}
type DashUser = { id: string; name?: string; email?: string; wallet_balance?: number }
type DashSession = {
  id: string; listener_id: string; duration_mins: number; amount_held: number
  platform_fee?: number; status: string; started_at: string; ended_at?: string
  seeker_rating?: number; session_type?: string
  listener?: { name?: string } | null
  users?: { name?: string } | null
}
type IncomingSession = {
  id: string; duration_mins: number; session_type: string; amount_held: number; platform_fee?: number | null; seeker_id: string
  service_fee_rate?: number | null
}

// Opens the edit-profile panel when the URL carries ?edit=pricing (the pricing
// notification's link) — also when already on /dashboard, since the bell
// navigates client-side without remounting the page.
function EditPricingParam({ ready, onOpen }: { ready: boolean; onOpen: () => void }) {
  const params = useSearchParams()
  const router = useRouter()
  const wantsEdit = params.get('edit') === 'pricing'
  useEffect(() => {
    if (!ready || !wantsEdit) return
    onOpen()
    router.replace('/dashboard')
  }, [ready, wantsEdit])
  return null
}

export default function DashboardPage() {
  const router = useRouter()
  const [profile, setProfile]     = useState<DashProfile | null>(null)
  const [user, setUser]           = useState<DashUser | null>(null)
  const [sessions, setSessions]   = useState<DashSession[]>([])
  const [avail, setAvail]         = useState(false)
  const [loading, setLoading]     = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [payoutLoading, setPayoutLoading] = useState(false)
  const [incomingSession, setIncomingSession] = useState<IncomingSession | null>(null)
  const [respondingIncoming, setRespondingIncoming] = useState(false)
  const [missedSessions, setMissedSessions] = useState<Array<{ id: string; created_at: string; duration_mins: number; session_type: string }>>([])
  // One-time banner announcing text/voice pricing + the service fee update.
  const [showFeeNotice, setShowFeeNotice] = useState(false)
  // session_id -> authoritative net_amount from listener_earnings, used to
  // render "Recent sessions" correctly now that amount_held - platform_fee
  // no longer equals what the listener actually received (see loadData()).
  const [sessionEarnings, setSessionEarnings] = useState<Map<string, number>>(new Map())
  const [monthEarned, setMonthEarned] = useState<number | null>(null)
  const [unreadMsgCount, setUnreadMsgCount] = useState(0)
  const [loungeHasNew, setLoungeHasNew] = useState(false)
  const [loungeAnnouncementDismissed, setLoungeAnnouncementDismissed] = useState(true)
  const [countdown, setCountdown] = useState(60)
  // How long the listener has to answer, in sync with the seeker's server-side
  // 3-minute auto-cancel window. Previously the dashboard auto-declined after
  // just 60s — so a listener who stepped away for 90s lost the request (and the
  // seeker got refunded) even though the seeker was still waiting for up to 5
  // minutes. countdownMax tracks the window this specific request started with,
  // so the progress bar fills correctly regardless of catch-up remaining time.
  const [countdownMax, setCountdownMax] = useState(RESPONSE_WINDOW_SECS)
  const countdownRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const userIdForAlertsRef = useRef<string | null>(null)
  const channelRef   = useRef<ReturnType<typeof sb.channel> | null>(null)
  // Tracks the id of the request currently shown in the modal, so the live
  // realtime event and the catch-up query never clobber or duplicate each other.
  const incomingIdRef = useRef<string | null>(null)

  // Edit profile state
  const [showEdit, setShowEdit]       = useState(false)
  const [editBio, setEditBio]         = useState('')
  const [editTags, setEditTags]       = useState<string[]>([])
  const [editLangs, setEditLangs]     = useState<string[]>([])
  const [editRate, setEditRate]       = useState('')
  const [editVoiceDraft, setEditVoiceDraft] = useState<string | null>(null)
  const [editTaglines, setEditTaglines] = useState<string[]>([])
  const [editLived, setEditLived] = useState('')
  const [editAvatar, setEditAvatar]   = useState<string | null>(null)
  const [uploadingAv, setUploadingAv] = useState(false)
  const [avatarUploadMsg, setAvatarUploadMsg] = useState<{ type: 'error' | 'info'; text: string } | null>(null)
  const [savingEdit, setSavingEdit]   = useState(false)
  const [deactivating, setDeactivating] = useState(false)
  const [showDeactivateConfirm, setShowDeactivateConfirm] = useState(false)
  const [deleteInput, setDeleteInput] = useState('')

  useEffect(() => { loadData() }, [])

  // Cleanup realtime on unmount
  useEffect(() => {
    return () => {
      if (channelRef.current) sb.removeChannel(channelRef.current)
      if (countdownRef.current) clearInterval(countdownRef.current)
      if (ringTimerRef.current) clearInterval(ringTimerRef.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Bumped at the start and end of every toggle, so a heartbeat that was sent
  // before the listener tapped "Go online" can't report the OLD offline state
  // and flip the button back.
  const toggleSeqRef = useRef(0)
  const alertTagRef = useRef<string | null>(null)
  // null = not known yet; false = permission granted but this device could
  // not get / save a push token, so it is NOT reachable in the background.
  const [pushRegistered, setPushRegistered] = useState<boolean | null>(null)
  const [alertStatus, setAlertStatus] = useState<AlertStatus | null>(null)
  const [testingAlert, setTestingAlert] = useState(false)
  // Opened from the installed How Was Your Day app (Play Store / home screen) rather than
  // a Chrome tab — notification permission is then set in the app's settings.
  const [inInstalledApp, setInInstalledApp] = useState(false)
  useEffect(() => { try { setInInstalledApp(!!howWasYourDayApp() || window.matchMedia('(display-mode: standalone)').matches) } catch { /* ignore */ } }, [])
  // Outcome of the last test alert, shown in the alerts card (toasts vanish too fast for setup steps).
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null)

  // Heartbeat that also re-syncs the button with the database. The sweep
  // (away too long, no phone alerts) or a missed request can set a listener
  // offline while this page still says "online" — the exact "it showed me
  // online but seekers saw me offline" complaint. Heartbeats never set
  // is_available=true; they only report it.
  async function sendHeartbeat() {
    const seq = toggleSeqRef.current
    const res = await fetch('/api/presence', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ heartbeat: true }),
    }).catch(() => null)
    if (!res?.ok) return
    const d = await res.json().catch(() => ({}))
    // Odd seq = a toggle is in flight; a changed seq = the answer is outdated.
    if (d?.is_available === false && seq === toggleSeqRef.current && seq % 2 === 0) {
      setAvail(false)
      showToast("You were set offline — How Was Your Day was in the background too long, or a request went unanswered. Tap Go online when you're ready.", 'info')
    }
  }

  useEffect(() => {
    setAlertStatus(getAlertStatus())
    // Permission already granted on this device → silently (re)register so the
    // push token is current and lives on the single How Was Your Day service worker.
    if (getAlertStatus() === 'granted') registerPushNotifications().then(setPushRegistered, () => setPushRegistered(false))
  }, [])

  async function enableAlerts() {
    ensureAudioUnlocked()
    const ok = await registerPushNotifications().catch(() => false)
    setPushRegistered(ok)
    setAlertStatus(getAlertStatus())
    if (ok) showToast('Phone alerts are on for this device.', 'success')
    else if (getAlertStatus() === 'denied') showToast('Notifications are blocked for How Was Your Day — allow them in your phone settings.', 'error')
    else showToast('Could not turn on alerts on this device.', 'error')
  }

  async function sendTestAlert() {
    setTestingAlert(true)
    setTestResult(null)
    try {
      const ok = await registerPushNotifications().catch(() => false)
      setPushRegistered(ok)
      if (!ok) { showToast('This device could not register for alerts. Tap "Try again" on the alerts card.', 'error'); return }
      // Listen BEFORE sending: public/sw.js posts this message when the test
      // push reaches this browser (even if the OS then hides the banner).
      const arrived = waitForTestPush(20_000)
      const res = await fetch('/api/push/test', { method: 'POST' }).catch(() => null)
      const d = await res?.json().catch(() => ({})) ?? {}
      if (d.ok) {
        showToast('Test alert sent — watch for it now.', 'success')
        const outcome = await arrived
        const desktop = !/Android|iPhone|iPad|Mobi/i.test(navigator.userAgent)
        if (outcome === 'refused') {
          setTestResult({ ok: false, text: desktop
            ? 'The test alert reached this computer, but it wasn\'t allowed to show — notifications are blocked for How Was Your Day.'
            : 'The test alert reached this phone, but it wasn\'t allowed to show — notifications are blocked for How Was Your Day.' })
        } else if (outcome === 'shown') {
          setTestResult({ ok: true, text: desktop
            ? 'The test alert reached this computer. If no pop-up appeared, your computer is hiding How Was Your Day alerts.'
            : 'The test alert reached this phone. If no pop-up appeared, your phone is hiding How Was Your Day alerts.' })
        } else {
          setTestResult({ ok: false, text: desktop
            ? 'The test alert didn\'t reach this computer within 20 seconds.'
            : 'The test alert didn\'t reach this phone within 20 seconds — usually battery saving is holding it back.' })
        }
      }
      else if (d.reason === 'no_device') showToast('This device is not registered for alerts yet — tap "Turn on alerts".', 'error')
      else if (d.reason === 'not_configured') showToast('Alerts are not set up on the server yet. Please tell How Was Your Day support.', 'error')
      else showToast(d.error || `The test alert could not be sent${Array.isArray(d.errors) && d.errors.length ? ` (${d.errors[0]})` : ''}. Please screenshot this and send it to How Was Your Day support.`, 'error')
    } finally { setTestingAlert(false) }
  }

  // Presence heartbeat — immediately on going online, then every 60s. The
  // leading-edge ping closes the window after a page load / returning from a
  // session where the browse query would otherwise treat the listener as stale.
  //
  // IMPORTANT: we deliberately do NOT fire an "offline" beacon on tab-hide or
  // navigation. Doing so knocked listeners offline the instant they switched
  // tabs / backgrounded the app to check /browse — the #1 "I clicked Go Online
  // but I'm not shown online" complaint. Both the browse list and the booking
  // guard already treat a listener as offline once their heartbeat goes stale
  // (>3 min), so an intentional toggle-off or a genuine disconnect is covered
  // by that single mechanism. Staying online is sticky while the dashboard is
  // open; leaving simply lets the heartbeat lapse.
  useEffect(() => {
    if (!avail) return
    sendHeartbeat()
    const iv = setInterval(sendHeartbeat, 60_000)
    return () => clearInterval(iv)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [avail])

  // When the tab returns to the foreground, send an immediate heartbeat so the
  // listener is refreshed right away instead of waiting up to 60s (mobile
  // browsers throttle timers while backgrounded).
  useEffect(() => {
    if (!avail) return
    function handleVis() {
      if (document.visibilityState === 'visible') {
        sendHeartbeat()
        // Mobile browsers suspend the realtime websocket while backgrounded, so
        // a request that arrived meanwhile never fired an INSERT event. Re-query
        // pending requests on foreground to recover it.
        if (user?.id) checkPendingRequest(user.id)
        // A request still on screen may have been cancelled while we were away.
        const shownId = incomingIdRef.current
        if (shownId) {
          sb.from('sessions').select('status').eq('id', shownId).maybeSingle().then(({ data: cur }) => {
            if (cur && (cur as { status: string }).status !== 'pending' && incomingIdRef.current === shownId) dismissIncoming()
          })
        }
      }
    }
    document.addEventListener('visibilitychange', handleVis)
    return () => document.removeEventListener('visibilitychange', handleVis)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [avail, user?.id])

  // Safety-net poll: receiving a paid request is revenue-critical, so we don't
  // rely on the realtime INSERT event alone (websockets drop, subscriptions
  // race the insert). Every 20s while online and idle, re-check for a pending
  // request. Guaranteed to surface it well within the 3-minute accept window.
  useEffect(() => {
    if (!avail || !user?.id) return
    const iv = setInterval(async () => {
      if (!incomingIdRef.current) { checkPendingRequest(user.id); return }
      // A request is on screen: if the seeker cancelled it (or it was handled
      // elsewhere), take the modal down instead of ringing until the countdown ends.
      const shownId = incomingIdRef.current
      const { data: cur } = await sb.from('sessions').select('status').eq('id', shownId).maybeSingle()
      if (cur && (cur as { status: string }).status !== 'pending' && incomingIdRef.current === shownId) {
        dismissIncoming()
      }
    }, 20_000)
    return () => clearInterval(iv)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [avail, user?.id])

  // ── Incoming-request alerting: sound + vibration + browser notification ──
  // Listeners go online, then switch to another tab or app — a silent modal
  // is missed and the request expires. Every surfaced request now rings a
  // Web-Audio chime (no audio asset needed) every 3s until answered, vibrates
  // on mobile, flashes the tab title, and fires a browser Notification when
  // the tab is not visible.
  //
  // Browser autoplay policy: an AudioContext only produces sound after a user
  // gesture. The "Go online" toggle is that gesture — we unlock the context
  // there (and on any later click) so the chime is ready before any request.
  const audioCtxRef  = useRef<AudioContext | null>(null)
  const ringTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const savedTitleRef = useRef<string | null>(null)

  function ensureAudioUnlocked() {
    try {
      type WKWindow = Window & { webkitAudioContext?: typeof AudioContext }
      const Ctx = window.AudioContext ?? (window as WKWindow).webkitAudioContext
      if (!Ctx) return
      if (!audioCtxRef.current) audioCtxRef.current = new Ctx()
      if (audioCtxRef.current.state === 'suspended') audioCtxRef.current.resume().catch(() => {})
    } catch { /* no audio support — alerting degrades to visual only */ }
  }

  function ringOnce() {
    const ctx = audioCtxRef.current
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {})
      try {
        // Three-note ascending chime — distinct from OS sounds, friendly not alarming
        const now = ctx.currentTime
        const notes: Array<[number, number]> = [[660, 0], [880, 0.18], [1100, 0.36]]
        for (const [freq, at] of notes) {
          const osc = ctx.createOscillator()
          const gain = ctx.createGain()
          osc.type = 'sine'
          osc.frequency.value = freq
          gain.gain.setValueAtTime(0.0001, now + at)
          gain.gain.exponentialRampToValueAtTime(0.35, now + at + 0.02)
          gain.gain.exponentialRampToValueAtTime(0.0001, now + at + 0.18)
          osc.connect(gain)
          gain.connect(ctx.destination)
          osc.start(now + at)
          osc.stop(now + at + 0.22)
        }
      } catch { /* ignore — visual alerts still active */ }
    }
    try { navigator.vibrate?.([200, 100, 200]) } catch { /* not supported */ }
  }

  function startRequestAlert(s: IncomingSession) {
    ensureAudioUnlocked()
    ringOnce()
    if (ringTimerRef.current) clearInterval(ringTimerRef.current)
    ringTimerRef.current = setInterval(ringOnce, 3000)
    if (savedTitleRef.current === null) savedTitleRef.current = document.title
    document.title = '🔔 New session request — How Was Your Day'
    // Notification for a backgrounded tab. Goes through the service worker —
    // `new Notification()` throws on Android Chrome, so this never showed on
    // phones before. Same tag as the server push for this request, so the two
    // replace each other rather than stacking.
    alertTagRef.current = `howwasyourday-req-${s.id}`
    if (document.visibilityState !== 'visible') {
      showLocalNotification('🔔 New session request', {
        body: `${s.duration_mins}-min ${s.session_type} session — tap to accept`,
        tag: `howwasyourday-req-${s.id}`, url: '/dashboard', requireInteraction: true,
      })
    }
  }

  function stopRequestAlert() {
    if (alertTagRef.current) { closeLocalNotifications(alertTagRef.current); alertTagRef.current = null }
    if (ringTimerRef.current) { clearInterval(ringTimerRef.current); ringTimerRef.current = null }
    if (savedTitleRef.current !== null) { document.title = savedTitleRef.current; savedTitleRef.current = null }
  }

  function startCountdown(onExpire: () => void, initialSecs = RESPONSE_WINDOW_SECS) {
    // Counts down to a fixed deadline: phones pause timers in the background,
    // and a tick-counting timer showed time left on an already-expired request.
    const deadline = serverNow() + initialSecs * 1000
    setCountdown(initialSecs)
    setCountdownMax(initialSecs)
    if (countdownRef.current) clearInterval(countdownRef.current)
    countdownRef.current = setInterval(() => {
      const left = Math.max(0, Math.ceil((deadline - serverNow()) / 1000))
      setCountdown(left)
      if (left <= 0) {
        clearInterval(countdownRef.current!)
        countdownRef.current = null
        onExpire()
      }
    }, 1000)
  }

  // Surface a pending request in the accept/decline modal and wire its countdown.
  // Shared by the live realtime INSERT path and the catch-up query below, so both
  // behave identically. `secsLeft` is how long the listener has to respond.
  function surfaceIncoming(s: IncomingSession & { status?: string }, secsLeft?: number) {
    // Don't clobber a request already on screen (e.g. realtime + catch-up race)
    if (incomingIdRef.current && incomingIdRef.current !== s.id) return
    incomingIdRef.current = s.id
    setIncomingSession(s)
    startRequestAlert(s)
    // Default to the time remaining in the seeker's 3-minute window, derived
    // from created_at, so a request delivered live gets the FULL window and one
    // recovered by catch-up gets whatever is left — never a hardcoded 60s.
    const remaining = secsLeft ?? (() => {
      const createdAt = (s as { created_at?: string }).created_at
      if (!createdAt) return RESPONSE_WINDOW_SECS
      const ageSecs = Math.floor((serverNow() - new Date(createdAt).getTime()) / 1000)
      return Math.max(10, RESPONSE_WINDOW_SECS - ageSecs)
    })()
    startCountdown(() => {
      const expiredId = s.id
      incomingIdRef.current = null
      setIncomingSession(null)
      stopRequestAlert()
      // Auto-decline so the seeker gets an immediate refund instead of waiting
      // for their own 3-minute timeout to fire.
      fetch(`/api/sessions/${expiredId}/decline`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'timeout' }),
      })
        .then(async r => ({ ok: r.ok, body: await r.json().catch(() => ({})) }))
        .then(({ ok, body }) => {
          // The server says it hasn't expired yet — put it back on screen.
          if (body?.error === 'not_expired') {
            // Use the server's remaining time — recomputing from this device's
            // clock is what declared it expired in the first place.
            surfaceIncoming(s, Math.max(10, Math.ceil((Number(body.retryInMs) || 0) / 1000) + 5))
            return
          }
          if (ok) showToast('Session request expired — seeker has been refunded.', 'info')
        })
        .catch(() => {})
    }, remaining)
  }

  // Catch-up: fetch any pending request that arrived while the realtime channel
  // wasn't subscribed (page just loaded, tab was backgrounded, socket blipped).
  // Without this, a request is only ever delivered by the live INSERT event —
  // so any subscription-timing race drops it silently and the listener never
  // sees it. The 3-minute validity window matches the seeker's auto-cancel.
  async function checkPendingRequest(listenerId: string) {
    if (incomingIdRef.current) return // already showing one
    const pendingQuery = (cols: string) => sb
      .from('sessions')
      .select(cols)
      .eq('listener_id', listenerId)
      .eq('status', 'pending')
      .order('created_at', { ascending: false })
      .limit(1)
    const base = 'id, duration_mins, session_type, amount_held, platform_fee, seeker_id, created_at, status'
    let { data, error } = await pendingQuery(`${base}, service_fee_rate`)
    // service_fee_rate is migration 062 — if the live DB lacks it, the whole read
    // fails and no pending request is ever recovered. Retry without it.
    if (error) ({ data, error } = await pendingQuery(base))
    const row = (data as unknown as Record<string, unknown>[] | null)?.[0]
    if (!row) return
    const ageSecs = Math.floor((serverNow() - new Date(row.created_at as string).getTime()) / 1000)
    const remaining = RESPONSE_WINDOW_SECS - ageSecs // seeker auto-cancels when the window lapses
    if (remaining <= 5) return // about to expire — don't bother surfacing
    // Give the listener the FULL remaining window (was capped at 60s, which
    // auto-declined the seeker far earlier than their own 3-minute timeout).
    surfaceIncoming(row as unknown as IncomingSession & { status?: string }, remaining)
  }

  // Realtime INSERT for new requests + an immediate catch-up query for any that
  // arrived before the channel was live.
  function subscribeIncoming(listenerId: string) {
    if (channelRef.current) sb.removeChannel(channelRef.current)
    channelRef.current = sb.channel(`dashboard-incoming-${listenerId}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'sessions',
        filter: `listener_id=eq.${listenerId}`,
      }, (payload) => {
        const s = payload.new as IncomingSession & { status?: string }
        if (s.status && s.status !== 'pending') return
        surfaceIncoming(s)
      })
      .subscribe()
    // After the clock sync, so a phone with a fast clock doesn't treat a fresh
    // request as already expired.
    syncServerClock().then(() => checkPendingRequest(listenerId))
  }

  function dismissIncoming() {
    incomingIdRef.current = null
    setIncomingSession(null)
    stopRequestAlert()
    if (countdownRef.current) clearInterval(countdownRef.current)
  }

  async function loadData() {
   try {
    const { data: { user: u }, error: authError } = await sb.auth.getUser()
    // Transient failure: stay put. No session at all = genuinely signed out.
    if (authError && authError.name !== 'AuthSessionMissingError') { setLoadError('Connection problem — please retry.'); return }
    if (!u) { router.push('/auth?redirect=/dashboard'); return }
    setUser(u)
    userIdForAlertsRef.current = u.id
    syncServerClock()
    // Request alerts FIRST: a listener who tapped a notification must see the
    // request even if a later dashboard query fails or is slow.
    subscribeIncoming(u.id)

    // Two separate queries instead of users!inner join — an RLS or join failure
    // on users must not silently filter out the profile row and show the
    // misleading "you haven't applied" screen to a real listener.
    const { data: _lp, error: lpErr } = await sb
      .from('listener_profiles')
      .select('*')
      .eq('user_id', u.id)
      .maybeSingle()
    const lp = _lp as Record<string, any> | null

    if (lpErr) {
      setLoadError('Could not load your listener profile. Please retry.')
      return
    }

    if (lp) {
      const [{ data: _usr }, { data: appRow }] = await Promise.all([
        sb.from('users').select('name, wallet_balance, avatar_url').eq('id', u.id).maybeSingle(),
        sb.from('listener_applications').select('account_holder_name').eq('user_id', u.id).maybeSingle(),
      ])
      const usr = _usr as { name: string; wallet_balance: number; avatar_url: string | null } | null
      const avatarUrl = usr?.avatar_url || null
      const holderName = (appRow as Record<string, unknown> | null)?.account_holder_name as string | null | undefined
      setProfile({ ...lp, name: usr?.name || 'Listener', balance: usr?.wallet_balance || 0, avatar_url: avatarUrl, account_holder_name: holderName ?? null } as any)
      setAvail(lp.is_available)
      setEditBio(lp.bio || '')
      setEditTags(lp.specialty_tags || [])
      setEditLangs(lp.languages_spoken || ['english'])
      setEditRate(String(lp.rate_per_min || 10))
      setEditAvatar(avatarUrl)
    }

    const { data: recent } = await sb
      .from('sessions')
      .select('*, users!seeker_id(name)')
      .eq('listener_id', u.id)
      .eq('status', 'completed')
      .order('ended_at', { ascending: false })
      .limit(100)

    if (recent) setSessions(recent as any)

    // One-time pricing/service-fee announcement for every listener. Dismissal
    // is per-device; the in-app notification (written server-side, idempotent)
    // keeps it reachable from the bell on any device.
    if (SHOW_LISTENER_PRICING_UPDATE_NOTICE) {
      let dismissed = false
      try { dismissed = localStorage.getItem(PRICING_NOTICE.storageKey) === '1' } catch { /* ignore */ }
      let sent = false
      try { sent = localStorage.getItem(PRICING_NOTICE.sentKey) === '1' } catch { /* ignore */ }
      if (!dismissed) setShowFeeNotice(true)
      if (!sent) {
        fetch('/api/listener/announcement', { method: 'POST' })
          .then(r => { if (r.ok) { try { localStorage.setItem(PRICING_NOTICE.sentKey, '1') } catch { /* ignore */ } } })
          .catch(() => {})
      }
    }

    // Missed requests — pending sessions that were cancelled (declined/timed out)
    // and never started, in the last 24h. Shown so the listener knows they
    // missed someone who wanted to talk.
    const { data: missed } = await sb
      .from('sessions')
      .select('id, created_at, duration_mins, session_type, started_at')
      .eq('listener_id', u.id)
      .eq('status', 'cancelled')
      .gte('created_at', new Date(Date.now() - 24 * 60 * 60_000).toISOString())
      .order('created_at', { ascending: false })
      .limit(10)
    if (missed) setMissedSessions((missed as any[]).filter(s => !s.started_at))

    // Authoritative earnings come from the listener_earnings ledger (net_amount),
    // which already accounts for pro-rated partial sessions AND (2026-09-14) the
    // listener service fee. Deriving earnings from amount_held - platform_fee
    // overstates them — that's true for partial sessions as before, and now also
    // for every new full session, since sessions.platform_fee only ever holds
    // the seeker's flat £1 and never the service fee. session_id here builds a
    // lookup so the per-session "Recent sessions" list below can show the real
    // net amount instead of recomputing (and overstating) it inline.
    const { data: _earnings } = await sb
      .from('listener_earnings')
      .select('session_id, net_amount, created_at, status')
      .eq('listener_id', u.id)
    const earnings = _earnings as Array<{ session_id: string | null; net_amount: number; created_at: string; status: string }> | null
    const earningsBySession = new Map<string, number>()
    if (earnings) {
      const now = new Date()
      const sum = earnings
        .filter(e => e.status === 'settled')
        .filter(e => { const d = new Date(e.created_at); return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear() })
        .reduce((s, e) => s + (e.net_amount || 0), 0)
      setMonthEarned(sum)
      earnings.forEach(e => { if (e.session_id) earningsBySession.set(e.session_id, e.net_amount || 0) })
    }
    setSessionEarnings(earningsBySession)

    // Unread offline message requests — gracefully skips if migration 048 not run yet
    fetch('/api/listener-messages')
      .then(r => r.ok ? r.json() : { unreadCount: 0 })
      .then(d => setUnreadMsgCount(d.unreadCount ?? 0))
      .catch(() => {})

    // Lounge unread check — only for approved listeners; gracefully skips if table not yet created
    if (lp?.is_approved) {
      try {
        const lastSeen = localStorage.getItem(`lounge_last_seen_${u.id}`)
        // No prior visit → show badge if any messages exist at all (use epoch as baseline)
        const since = lastSeen ?? new Date(0).toISOString()
        fetch(`/api/lounge/messages?since=${encodeURIComponent(since)}&countOnly=true`)
          .then(r => r.ok ? r.json() : null)
          .then(d => { if (d?.hasNew) setLoungeHasNew(true) })
          .catch(() => {})
        // Show one-time launch announcement if not yet dismissed
        const seen = localStorage.getItem(`lounge_launch_v1_seen_${u.id}`)
        if (!seen) setLoungeAnnouncementDismissed(false)
      } catch (_) { /* localStorage blocked */ }
    }

   } catch (err) {
     console.error('Dashboard load error:', err)
     setLoadError('Something went wrong loading your dashboard. Please retry.')
   } finally {
     setLoading(false)   // never hang on the skeleton, even on network error
   }
  }

  async function toggleAvailability() {
    if (!user || toggleSeqRef.current % 2 === 1) return // a toggle is already in flight
    toggleSeqRef.current++
    const prev = avail
    const next = !prev
    if (next) {
      // Going online is the user gesture that arms the alerting stack:
      // unlock the Web-Audio chime (autoplay policy) and register for push
      // notifications (requests browser permission the first time; silently
      // reconfirms the token if already granted). Push reaches the listener
      // even with no How Was Your Day tab open — the in-tab chime alone cannot.
      ensureAudioUnlocked()
      registerPushNotifications().then(ok => setPushRegistered(ok), () => setPushRegistered(false)).finally(() => setAlertStatus(getAlertStatus()))
    }
    setAvail(next) // optimistic
    // Send explicit intent (not a flip) so the server sets exactly what the
    // listener asked for, even if the dashboard view has drifted from the DB.
    const res = await fetch('/api/listener/availability', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ available: next }),
    }).catch(() => null)
    toggleSeqRef.current++
    if (!res?.ok) {
      setAvail(prev) // revert on failure
      const body = await res?.json().catch(() => ({}))
      // write_reverted (W01) means a DB trigger is overriding the write — show
      // the specific error so the owner can run the diagnostic query.
      if (body?.error === 'write_reverted') {
        showToast('DB trigger is blocking availability change (W01). Check the browser console for the diagnostic SQL to run.', 'error')
        console.error('[How Was Your Day W01] Availability write reverted by live DB trigger.\nRun in Supabase SQL Editor:\nSELECT tgname, tgenabled, tgtype, pg_get_triggerdef(oid) FROM pg_trigger WHERE tgrelid = \'public.listener_profiles\'::regclass;')
      } else {
        showToast(body?.error || 'Could not update availability. Please try again.', 'error')
      }
    } else {
      const data = await res.json().catch(() => ({}))
      // Reflect the value the server read back from the DB (source of truth).
      // The route does its own write-then-read verification and returns the
      // actual DB value, so we trust it directly — no second round-trip needed.
      const dbValue = typeof data.is_available === 'boolean' ? data.is_available : next
      setAvail(dbValue)
      showToast(dbValue ? "You're online — seekers can find you now." : "You're offline.", dbValue ? 'success' : 'info')
      // Notify any browse tabs on the same origin so they reflect the new state
      // immediately — without this they wait up to 5 s for their next poll.
      if (user) {
        try {
          const bc = new BroadcastChannel('howwasyourday-availability')
          bc.postMessage({ user_id: user.id, is_available: dbValue })
          bc.close()
        } catch { /* BroadcastChannel unavailable in some environments */ }
      }
    }
  }

  async function requestPayout() {
    if (!user || !profile) return
    setPayoutLoading(true)
    const res = await fetch('/api/payout', { method: 'POST' }).catch(() => null)
    setPayoutLoading(false)
    if (!res) { showToast('Network error. Please try again.', 'error'); return }
    const body = await res.json().catch(() => ({}))
    if (res.status === 409) { showToast('You already have a pending payout request.', 'warning'); return }
    if (!res.ok) { showToast(body.message || body.error || 'Failed to submit payout. Please try again.', 'error'); return }
    showToast(`Payout request submitted! ${formatGBP(body.amount)} will be transferred within 3 business days.`, 'success')
  }

  async function deleteAccount() {
    setDeactivating(true)
    const res = await fetch('/api/account', { method: 'POST' })
    setDeactivating(false)
    if (res.ok) {
      await sb.auth.signOut()
      router.push('/')
    } else {
      const body = await res.json().catch(() => ({}))
      showToast(body.error || 'Something went wrong. Please try again.', 'error')
      setShowDeactivateConfirm(false)
    }
  }

  function openEdit() {
    if (!profile) return
    setEditBio(profile.bio || '')
    setEditTags(profile.specialty_tags || [])
    setEditLangs(profile.languages_spoken || ['english'])
    setEditRate(String(profile.rate_per_min || 10))
    setEditAvatar(profile.avatar_url || null)
    const p = profile as { tagline_phrases?: string[] | null; lived_experience?: string | null }
    setEditTaglines(p.tagline_phrases ?? [])
    setEditLived(p.lived_experience ?? '')
    setShowEdit(true)
  }

  async function uploadAvatar(file: File) {
    if (!user) return
    if (file.size > MAX_INPUT_BYTES) { setAvatarUploadMsg({ type: 'error', text: 'Photo must be under 20 MB.' }); return }
    setAvatarUploadMsg(null)
    setUploadingAv(true)
    try {
      const upload = await compressImage(file, { maxDim: 1024, quality: 0.86 })
      const ext = extForType(upload.type)
      // Unique path per upload: never overwrite the live, approved photo —
      // the new one stays pending until the admin approves it.
      const path = `${user.id}.display-${Date.now()}.${ext}`
      const UPLOAD_TIMEOUT_MS = 30_000
      const uploadTimeout = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('upload_timeout')), UPLOAD_TIMEOUT_MS)
      )
      const { error: upErr } = await Promise.race([
        sb.storage.from('avatars').upload(path, upload, { upsert: true, contentType: upload.type }),
        uploadTimeout,
      ])
      if (upErr) throw upErr
      const { data: { publicUrl } } = sb.storage.from('avatars').getPublicUrl(path)
      const url = `${publicUrl}?t=${Date.now()}`
      const res = await fetch('/api/auth/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ avatar_url: url }),
      })
      if (!res.ok) throw new Error('profile update failed')
      const json = await res.json().catch(() => ({}))
      if (json.pending_review) {
        // Approved listener: new selfie goes to admin review, not live yet.
        setAvatarUploadMsg({ type: 'info', text: 'Your new photo is under review. Until an admin approves it you are set offline and hidden from browse — usually within 24 hours.' })
      } else {
        setEditAvatar(url)
      }
    } catch (err) {
      const msg = err instanceof Error && err.message === 'upload_timeout'
        ? 'Upload timed out. Please check your connection and try again.'
        : 'Photo upload failed. Please try again.'
      setAvatarUploadMsg({ type: 'error', text: msg })
    } finally {
      setUploadingAv(false)
    }
  }

  function toggleTag(id: string) {
    setEditTags(prev => prev.includes(id) ? prev.filter(t => t !== id) : [...prev, id])
  }

  function toggleLang(id: string) {
    setEditLangs(prev => {
      if (prev.includes(id)) {
        if (prev.length <= 1) return prev
        return prev.filter(l => l !== id)
      }
      return [...prev, id]
    })
  }

  async function saveProfile() {
    if (!user) return
    const rate = parseInt(editRate)
    if (isNaN(rate) || rate < MIN_LISTENER_RATE || rate > MAX_LISTENER_RATE) {
      alert(VOICE_PRICING_ENABLED
        ? `Text rate must be ${formatGBP(MIN_LISTENER_RATE)}–${formatRate(MAX_LISTENER_RATE)} (voice ${formatGBP(MIN_LISTENER_RATE + VOICE_RATE_PREMIUM)}–${formatRate(MAX_LISTENER_RATE + VOICE_RATE_PREMIUM)})`
        : `Rate must be between ${formatGBP(MIN_LISTENER_RATE)} and ${formatRate(MAX_LISTENER_RATE)}`)
      return
    }
    // Match the server's bio length validation (30–400) so the user gets a
    // specific message instead of a generic "Failed to save" from the API.
    const bioLen = editBio.trim().length
    if (bioLen < 30 || bioLen > 400) {
      alert(`Your bio must be 30–400 characters (currently ${bioLen}).`)
      return
    }
    if (editLangs.length === 0) {
      alert('Please select at least one language you speak.')
      return
    }
    if (editTaglines.length > 0 && editTaglines.length !== TAGLINE_PICK) {
      alert(`Pick exactly ${TAGLINE_PICK} phrases for "People talk to me about…".`)
      return
    }
    const livedLen = editLived.trim().length
    if (livedLen > 0 && (livedLen < LIVED_MIN_CHARS || livedLen > LIVED_MAX_CHARS)) {
      alert(`"What I've been through" must be ${LIVED_MIN_CHARS}–${LIVED_MAX_CHARS} characters (currently ${livedLen}).`)
      return
    }
    setSavingEdit(true)
    const res = await fetch('/api/listener/profile', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bio: editBio.trim(),
        specialty_tags: editTags,
        languages_spoken: editLangs,
        rate_per_min: rate,
        ...(editTaglines.length > 0 ? { tagline_phrases: editTaglines } : {}),
        ...(livedLen > 0 ? { lived_experience: editLived.trim() } : {}),
      }),
    })
    setSavingEdit(false)
    if (!res.ok) {
      alert('Failed to save profile. Please try again.')
      return
    }
    setProfile((prev) => prev ? {
      ...prev,
      bio: editBio.trim(),
      specialty_tags: editTags,
      languages_spoken: editLangs,
      rate_per_min: rate,
      avatar_url: editAvatar,
      ...(editTaglines.length > 0 ? { tagline_phrases: editTaglines } : {}),
      ...(livedLen > 0 ? { lived_experience: editLived.trim() } : {}),
    } : null)
    setShowEdit(false)
  }

  const thisMonthSessions = sessions.filter(s => {
    if (!s.ended_at) return false
    const d = new Date(s.ended_at)
    const now = new Date()
    return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear()
  })
  // Prefer the authoritative listener_earnings ledger (accounts for pro-ration).
  // Fall back to amount_held - platform_fee only if the ledger hasn't loaded.
  const thisMonthEarned = monthEarned ?? thisMonthSessions
    .filter(s => s.platform_fee != null)
    .reduce((sum, s) => sum + (s.amount_held - s.platform_fee!), 0)
  const totalSessions   = profile?.total_sessions || 0
  const rating          = profile?.rating || 0
  const nextTierAt      = 200
  const progressPct     = Math.min(100, Math.round((totalSessions / nextTierAt) * 100))

  // Rendered on every screen (including loading/error) — a request can arrive
  // before the dashboard finishes loading, and ringing without an Accept
  // button is worse than no alert.
  const incomingModal = incomingSession ? (
    <div className="modal-overlay">
      <div className="modal-card" onClick={e => e.stopPropagation()}>
        <div className="modal-icon">📞</div>
        <div className="modal-title2">New session request!</div>
        <div className="modal-sub">Someone wants to connect with you right now.</div>
        <div className="countdown-bar">
          <div className="countdown-fill" style={{ width: `${(countdown / countdownMax) * 100}%` }} />
        </div>
        <div className="modal-detail">
          <div className="modal-detail-item">
            <div className="modal-detail-label">Duration</div>
            <div className="modal-detail-value">{incomingSession.duration_mins ?? '—'} min</div>
          </div>
          <div className="modal-detail-item">
            <div className="modal-detail-label">Type</div>
            <div className="modal-detail-value" style={{ textTransform: 'capitalize' }}>{incomingSession.session_type ?? '—'}</div>
          </div>
          <div className="modal-detail-item">
            <div className="modal-detail-label">You earn</div>
            <div className="modal-detail-value">
              {incomingSession.amount_held ? `${formatGBP(estimateListenerTakeHome(incomingSession, profile?.rate_per_min, incomingSession.service_fee_rate ?? profile?.custom_service_fee_rate))}` : 'Free trial'}
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10, marginBottom: 10 }}>
          <button
            className="btn-join-session"
            style={{ flex: 2, marginBottom: 0 }}
            disabled={respondingIncoming}
            onClick={async () => {
              if (!incomingSession) return
              // Stop the countdown first: if it hit 0 mid-request it fired an
              // auto-decline that raced (and beat) this accept.
              if (countdownRef.current) { clearInterval(countdownRef.current); countdownRef.current = null }
              setRespondingIncoming(true)
              try {
                const res = await fetch(`/api/sessions/${incomingSession.id}/accept`, { method: 'POST' })
                if (res.ok) {
                  const sess = incomingSession
                  dismissIncoming()
                  router.push(`/session/${sess.id}?name=You&duration=${sess.duration_mins}&type=${sess.session_type ?? 'text'}`)
                } else {
                  const body = await res.json().catch(() => ({}))
                  showToast(body.message || body.error || 'Could not accept — it may have expired.', 'error')
                  dismissIncoming()
                }
              } catch {
                // The countdown was stopped for the accept; don't leave the
                // modal ringing with a frozen timer. Re-show it if still pending.
                showToast('Network error — could not accept session. Try again.', 'error')
                const lid = userIdForAlertsRef.current
                dismissIncoming()
                if (lid) checkPendingRequest(lid)
              } finally {
                setRespondingIncoming(false)
              }
            }}
          >
            {respondingIncoming ? '…' : `✅ Accept (${countdown >= 60 ? `${Math.floor(countdown / 60)}:${String(countdown % 60).padStart(2, '0')}` : `${countdown}s`})`}
          </button>
          <button
            className="btn-dismiss"
            style={{ flex: 1, background: '#FFF5F5', color: '#E53935', border: '1.5px solid #FFCDD2' }}
            disabled={respondingIncoming}
            onClick={async () => {
              if (!incomingSession) return
              const sess = incomingSession
              dismissIncoming()
              try { await fetch(`/api/sessions/${sess.id}/decline`, { method: 'POST' }) } catch { /* ignore */ }
              showToast('Request declined — seeker refunded.', 'info')
            }}
          >
            ✗ Decline
          </button>
        </div>
      </div>
    </div>
  ) : null

  if (loading) return (
    <>
      <style dangerouslySetInnerHTML={{ __html: S }} />
      {incomingModal}
      <div className="page">
        <div className="topbar"><div style={{ display: 'flex', alignItems: 'center', gap: 10 }}><BrandMark /><h1>My Dashboard</h1></div></div>
        <div className="stats-grid">
          {[1,2,3,4].map(i => <div key={i} className="skeleton" style={{height:80}} />)}
        </div>
      </div>
    </>
  )

  if (loadError) return (
    <>
      <style dangerouslySetInnerHTML={{ __html: S }} />
      {incomingModal}
      <div className="page">
        <div className="topbar"><div style={{ display: 'flex', alignItems: 'center', gap: 10 }}><BrandMark /><h1>My Dashboard</h1></div></div>
        <div className="not-listener">
          <div style={{fontSize:48,marginBottom:16}}>⚠️</div>
          <p>{loadError}</p>
          <button className="btn-apply" onClick={() => { setLoadError(null); setLoading(true); loadData() }}>
            Retry
          </button>
        </div>
      </div>
    </>
  )

  if (!profile) return (
    <>
      <style dangerouslySetInnerHTML={{ __html: S }} />
      {incomingModal}
      <div className="page">
        <div className="topbar"><div style={{ display: 'flex', alignItems: 'center', gap: 10 }}><BrandMark /><h1>My Dashboard</h1></div></div>
        <div className="not-listener">
          <div style={{fontSize:48,marginBottom:16}}>🎧</div>
          <p>You haven&apos;t applied to become a listener yet.</p>
          <button className="btn-apply" onClick={() => router.push('/become-listener')}>
            Apply to become a listener →
          </button>
        </div>
      </div>
    </>
  )

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: S }} />

      {/* Incoming session modal */}
      {incomingModal}

      {/* Edit profile bottom sheet */}
      {showEdit && (
        <div className="modal-overlay" onClick={() => setShowEdit(false)}>
          <div className="modal-card" onClick={e => e.stopPropagation()}>
            <div className="modal-title">Edit listener profile</div>

            {/* Avatar */}
            <div className="avatar-edit">
              <div className="avatar-edit-img">
                {editAvatar
                  ? <Avatar src={editAvatar} alt="avatar" size={192} />
                  : ini(profile?.name)}
              </div>
              {(profile as { pending_avatar_url?: string | null }).pending_avatar_url || avatarUploadMsg?.type === 'info' ? (
                <div style={{marginTop:8,fontSize:13,fontWeight:700,color:'#856404',background:'#FFF8E1',border:'1px solid #FFB300',borderRadius:8,padding:'8px 12px',textAlign:'center',lineHeight:1.5}}>
                  Photo under review — you&apos;ll be able to upload again once an admin approves or rejects it.
                </div>
              ) : (
                <label style={{display:'inline-flex',alignItems:'center',gap:8,cursor:uploadingAv ? 'wait' : 'pointer',background:'var(--navy)',color:'white',borderRadius:50,minHeight:44,padding:'0 18px',fontWeight:800,fontSize:14,marginTop:8}}>
                  {uploadingAv ? 'Uploading…' : 'Change display photo'}
                  <input type="file" accept="image/jpeg,image/png,image/webp" style={{display:'none'}} disabled={uploadingAv}
                    onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) uploadAvatar(f) }} />
                </label>
              )}
              <div style={{fontSize:12,color:'var(--gray)',fontWeight:600,marginTop:6,textAlign:'center',lineHeight:1.5}}>
                A real, well-lit photo of just you, face clearly visible. Reviewed before it goes live.
              </div>
              {avatarUploadMsg && (
                <div style={{
                  marginTop: 8, fontSize: 13, fontWeight: 600, lineHeight: 1.5,
                  padding: '8px 12px', borderRadius: 8,
                  background: avatarUploadMsg.type === 'error' ? 'rgba(255,59,48,0.07)' : 'rgba(194,71,26,0.07)',
                  border: `1px solid ${avatarUploadMsg.type === 'error' ? 'rgba(255,59,48,0.25)' : 'rgba(194,71,26,0.25)'}`,
                  color: avatarUploadMsg.type === 'error' ? '#C0392B' : '#172B4D',
                  width: '100%', textAlign: 'center',
                }}>
                  {avatarUploadMsg.text}
                </div>
              )}
            </div>

            {/* Bio */}
            <div className="field-group">
              <div className="field-label">Bio (introduce yourself)</div>
              <textarea
                className="field-input"
                rows={3}
                value={editBio}
                onChange={e => setEditBio(e.target.value)}
                placeholder="Share a little about yourself and how you listen..."
              />
            </div>

            {/* People talk to me about… */}
            <div className="field-group">
              <div className="field-label">People talk to me about… — pick {TAGLINE_PICK} ({editTaglines.length}/{TAGLINE_PICK})</div>
              <div className="tag-grid">
                {TAGLINE_PHRASES.map(p => {
                  const sel = editTaglines.includes(p)
                  const full = !sel && editTaglines.length >= TAGLINE_PICK
                  return (
                    <button key={p} type="button" className={`tag-chip${sel ? ' sel' : ''}`} disabled={full} style={full ? { opacity: 0.45 } : undefined}
                      onClick={() => setEditTaglines(t => sel ? t.filter(x => x !== p) : [...t, p])}>
                      {p}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* What I've been through */}
            <div className="field-group">
              <div className="field-label">What I&apos;ve been through ({LIVED_MIN_CHARS}–{LIVED_MAX_CHARS} characters)</div>
              <textarea
                className="field-input"
                rows={4}
                value={editLived}
                maxLength={LIVED_MAX_CHARS}
                onChange={e => setEditLived(e.target.value)}
                placeholder="Your lived experience — what you've been through and come out the other side of."
              />
            </div>

            {/* Rate */}
            <div className="field-group">
              <div className="field-label">Your rate per minute, in pence ({formatRate(MIN_LISTENER_RATE)}–{formatRate(MAX_LISTENER_RATE)})</div>
              {VOICE_PRICING_ENABLED ? (
                <>
                  <div className="rate-row" style={{flexWrap:'wrap'}}>
                    <span style={{fontSize:14,fontWeight:800,color:'var(--navy)'}}>💬 Text (p/min)</span>
                    <input
                      type="number"
                      className="rate-input"
                      aria-label="Text chat rate per minute"
                      value={editRate}
                      min={MIN_LISTENER_RATE}
                      max={MAX_LISTENER_RATE}
                      onChange={e => { setEditVoiceDraft(null); setEditRate(e.target.value) }}
                    />
                    <span style={{fontSize:14,fontWeight:800,color:'var(--navy)'}}>📞 Voice (p/min)</span>
                    <input
                      type="number"
                      className="rate-input"
                      aria-label="Voice call rate per minute"
                      value={editVoiceDraft ?? (editRate.trim() && Number.isFinite(parseInt(editRate)) ? String(parseInt(editRate) + VOICE_RATE_PREMIUM) : '')}
                      min={MIN_LISTENER_RATE + VOICE_RATE_PREMIUM}
                      max={MAX_LISTENER_RATE + VOICE_RATE_PREMIUM}
                      onChange={e => {
                        const n = parseInt(e.target.value)
                        setEditVoiceDraft(e.target.value)
                        setEditRate(Number.isFinite(n) ? String(n - VOICE_RATE_PREMIUM) : '')
                      }}
                      onBlur={() => setEditVoiceDraft(null)}
                    />
                  </div>
                  <div style={{fontSize:13,color:'var(--gray)',fontWeight:600,marginTop:6}}>
                    Voice is always {formatRate(VOICE_RATE_PREMIUM)} more than text — change either one and the other adjusts.
                  </div>
                </>
              ) : (
              <div className="rate-row">
                                <input
                  type="number"
                  className="rate-input"
                  value={editRate}
                  min={MIN_LISTENER_RATE}
                  max={MAX_LISTENER_RATE}
                  onChange={e => setEditRate(e.target.value)}
                />
                <span style={{fontSize:15,color:'var(--gray)',fontWeight:600}}>p / min</span>
              </div>
              )}
              {/* Earnings preview — updates live as rate changes. Shows net-of-service-fee
                  earnings (matches become-listener/page.tsx's calculator and what
                  listener_earnings.net_amount will actually credit) — never the seeker's
                  flat £1 platform fee, which is irrelevant to listener economics. */}
              {(() => {
                const r = Math.min(Math.max(parseInt(editRate)||MIN_LISTENER_RATE, MIN_LISTENER_RATE), MAX_LISTENER_RATE)
                const effectiveFeeRate = profile?.custom_service_fee_rate ?? LISTENER_SERVICE_FEE_RATE
                const net = (mins: number, perMin = r) => {
                  const gross = perMin * mins
                  return gross - Math.round(gross * effectiveFeeRate)
                }
                const earn = (mins: number) => VOICE_PRICING_ENABLED
                  ? <>💬 <strong style={{color:'var(--navy)'}}>{formatGBP(net(mins))}</strong> · 📞 <strong style={{color:'var(--navy)'}}>{formatGBP(net(mins, r + VOICE_RATE_PREMIUM))}</strong></>
                  : <strong style={{color:'var(--navy)'}}>{formatGBP(net(mins))}</strong>
                return (
                  <div style={{marginTop:10,background:'var(--light)',borderRadius:12,padding:'10px 14px',fontSize:13,color:'var(--gray)',fontWeight:600,lineHeight:1.9}}>
                    📅 Sessions are <strong style={{color:'var(--navy)'}}>8 / 16 / 32 min</strong>
                    <br/>8 min → you earn {earn(8)}
                    <br/>16 min → you earn {earn(16)}
                    <br/>32 min → you earn {earn(32)}
                    <br/><span style={{fontSize:12,opacity:0.85}}>You keep {Math.round((1 - effectiveFeeRate)*100)}% of your rate on every paid session — How Was Your Day&apos;s {Math.round(effectiveFeeRate*100)}% service fee supports bringing seekers to How Was Your Day, payments, safety and support.</span>
                  </div>
                )
              })()}
            </div>

            {/* Specialty tags */}
            <div className="field-group">
              <div className="field-label">I can help with</div>
              <div className="tag-grid">
                {SPECIALTY_TAGS.map(t => (
                  <button
                    key={t.id}
                    className={`tag-chip${editTags.includes(t.id) ? ' sel' : ''}`}
                    onClick={() => toggleTag(t.id)}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Languages */}
            <div className="field-group">
              <div className="field-label">Languages I speak</div>
              <div className="tag-grid">
                {LANGUAGES.map(l => (
                  <button
                    key={l.id}
                    className={`tag-chip${editLangs.includes(l.id) ? ' sel' : ''}`}
                    onClick={() => toggleLang(l.id)}
                  >
                    {l.label}
                  </button>
                ))}
              </div>
            </div>

            <button className="btn-save-profile" onClick={saveProfile} disabled={savingEdit}>
              {savingEdit ? 'Saving...' : 'Save changes'}
            </button>
            <button className="btn-cancel" onClick={() => setShowEdit(false)}>Cancel</button>
          </div>
        </div>
      )}

      <div className="page">
        <div className="topbar">
          <h1>My Dashboard</h1>
          <div style={{display:'flex',flexDirection:'column',alignItems:'flex-end',gap:4}}>
            <button className={`avail-toggle ${avail ? 'on' : 'off'}`} onClick={toggleAvailability}>
              <div className={`avail-dot ${avail ? 'on' : 'off'}`} />
              {avail ? 'Go offline' : 'Go online'}
            </button>
            <span style={{fontSize:11,color:'var(--gray)',fontWeight:500,textAlign:'right',maxWidth:140,lineHeight:1.3}}>
              {avail ? 'Seekers can find and book you now' : 'Go online to receive session requests'}
            </span>
          </div>
        </div>

        {/* Phone alerts — whether session requests can reach THIS device with
            How Was Your Day in the background. Before, a missing/blocked permission failed
            silently and listeners only found out by missing requests. */}
        {profile.is_approved !== false && alertStatus && alertStatus !== 'not_configured' && (
          <div style={{background: alertStatus === 'granted' && pushRegistered !== false ? '#F0FFF4' : '#FFF8EC', border: `1.5px solid ${alertStatus === 'granted' && pushRegistered !== false ? '#B7EBC6' : '#FFD9A0'}`, borderRadius:14, padding:'12px 14px', marginBottom:18, fontSize:13.5, lineHeight:1.55, color:'#172B4D'}}>
            {alertStatus === 'granted' && pushRegistered !== false ? (
              <>
                <div style={{fontWeight:800, color:'#276749', marginBottom:2}}>🔔 Request alerts are on for this device</div>
                <div>Requests ring this device even with your screen locked or another app open, so you stay online for up to {AWAY_WITH_ALERTS_MINS} minutes with How Was Your Day in the background. Answer quickly when it rings: a request left unanswered while you&apos;re away sets you offline. Closing How Was Your Day sets you offline about {LEAVE_GRACE_SECS / 60} minutes later.</div>
                <div style={{display:'flex', gap:8, flexWrap:'wrap', marginTop:10}}>
                  <button onClick={sendTestAlert} disabled={testingAlert} style={{flex:'1 1 140px', background:'white', border:'1.5px solid #38A169', color:'#276749', borderRadius:50, padding:'9px 14px', fontWeight:800, fontSize:14, cursor:'pointer', fontFamily:'inherit'}}>
                    {testingAlert ? 'Checking…' : 'Send a test alert'}
                  </button>
                  <a href="/alerts-setup" style={{flex:'1 1 140px', textAlign:'center', background:'#38A169', color:'white', borderRadius:50, padding:'9px 14px', fontWeight:800, fontSize:14, textDecoration:'none'}}>Step-by-step check</a>
                </div>
                {testResult && (
                  <div style={{marginTop:10, fontSize:13.5, lineHeight:1.5, padding:'10px 12px', borderRadius:10, background: testResult.ok ? '#E6F6EC' : '#FFF1F0', color: testResult.ok ? '#22543D' : '#9B2C2C'}}>
                    {testResult.text}
                    <a href="/alerts-setup" style={{display:'block', marginTop:8, textAlign:'center', background: testResult.ok ? '#38A169' : '#E53E3E', color:'white', borderRadius:50, padding:'9px 14px', fontWeight:800, fontSize:14, textDecoration:'none'}}>Fix it step by step →</a>
                  </div>
                )}
              </>
            ) : (
              <>
                <div style={{fontWeight:800, color:'#9A5B00', marginBottom:2}}>🔕 Request alerts are off on this device</div>
                <div>
                  {alertStatus === 'granted' && <>This device couldn&apos;t connect for request alerts.{getLastPushFailure() && <span style={{display:'block', marginTop:2, fontSize:12, color:'var(--gray)'}}>Error: {getLastPushFailure()}</span>}</>}
                  {alertStatus === 'prompt' && <>Turn them on so requests reach you while you use other apps.</>}
                  {alertStatus === 'denied' && <>Notifications are blocked for How Was Your Day {inInstalledApp ? 'in the How Was Your Day app' : 'in your browser'}. The step-by-step check shows exactly where to allow them.</>}
                  {alertStatus === 'ios_install' && <>On iPhone, alerts only work from the home-screen app.</>}
                  {alertStatus === 'unsupported' && <>This browser can&apos;t show alerts — use Chrome.</>}
                  {' '}Without alerts you only hear requests while How Was Your Day is open, and you go offline about {LEAVE_GRACE_SECS / 60} minutes after closing it ({STALE_HEARTBEAT_MINS} minutes after switching away from it).
                </div>
                <div style={{display:'flex', gap:8, flexWrap:'wrap', marginTop:10}}>
                  {(alertStatus === 'prompt' || alertStatus === 'granted') && (
                    <button onClick={enableAlerts} style={{flex:'1 1 140px', background:'white', border:'1.5px solid #E65A22', color:'#B35C00', borderRadius:50, padding:'9px 14px', fontWeight:800, fontSize:14, cursor:'pointer', fontFamily:'inherit'}}>
                      {alertStatus === 'granted' ? 'Try again' : 'Turn on alerts'}
                    </button>
                  )}
                  <a href="/alerts-setup" style={{flex:'1 1 140px', textAlign:'center', background:'#E65A22', color:'white', borderRadius:50, padding:'9px 14px', fontWeight:800, fontSize:14, textDecoration:'none'}}>Fix it step by step →</a>
                </div>
              </>
            )}
          </div>
        )}

        {profile.is_approved === false && (
          <div style={{background:'#FFFBF0',border:'1.5px solid #FFE0B2',borderRadius:14,padding:'14px 16px',marginBottom:18,fontSize:14,fontWeight:700,color:'#b35c00',lineHeight:1.6}}>
            ⏳ Your listener application is under review. You can edit your profile, but you won&apos;t
            appear in search or receive sessions until you&apos;re approved.{' '}
            <a href="/become-listener/status" style={{color:'#172B4D',textDecoration:'underline'}}>Check status →</a>
          </div>
        )}

        <Suspense fallback={null}><EditPricingParam ready={!!profile} onOpen={openEdit} /></Suspense>

        {/* Skip while a new selfie is awaiting admin review (pending_avatar_url). */}
        {!profile.avatar_url && !(profile as { pending_avatar_url?: string | null }).pending_avatar_url && (
          <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:12,flexWrap:'wrap',background:'var(--light)',border:'1.5px solid var(--border)',borderRadius:14,padding:'12px 16px',marginBottom:16}}>
            <div style={{fontSize:14,fontWeight:700,color:'var(--navy)',lineHeight:1.5,flex:1,minWidth:200}}>
              📷 Add a profile photo — seekers find it easier to choose someone they can see.
            </div>
            <button onClick={openEdit} style={{background:'var(--navy)',color:'white',border:'none',borderRadius:50,minHeight:44,padding:'0 18px',fontFamily:"Karla,sans-serif",fontWeight:800,fontSize:14,cursor:'pointer'}}>
              Add photo →
            </button>
          </div>
        )}

        {showFeeNotice && (() => {
          const text  = Number(profile.rate_per_min) || 0
          const voice = text + VOICE_RATE_PREMIUM
          const effectiveFeeRate = profile?.custom_service_fee_rate ?? LISTENER_SERVICE_FEE_RATE
          const takeHome = (perMin: number, mins: number) => {
            const g = perMin * mins
            return g - Math.round(g * effectiveFeeRate)
          }
          const dismiss = () => {
            setShowFeeNotice(false)
            try { localStorage.setItem(PRICING_NOTICE.storageKey, '1') } catch { /* ignore */ }
          }
          return (
            <div role="region" aria-label="Pricing update" style={{marginBottom:20,background:'linear-gradient(135deg,#FFF6E8,#FFF8EC)',border:'1.5px solid var(--border)',borderRadius:18,padding:'18px 20px',position:'relative'}}>
              <button onClick={dismiss} aria-label="Dismiss"
                style={{position:'absolute',top:12,right:12,background:'transparent',border:'none',color:'var(--gray)',fontSize:20,fontWeight:900,cursor:'pointer',lineHeight:1,padding:4}}>×</button>
              <div style={{fontSize:17,fontWeight:900,color:'var(--navy)',marginBottom:12,paddingRight:24}}>
                📣 {VOICE_PRICING_ENABLED ? 'Two updates' : 'An update'} to how you earn on How Was Your Day
              </div>
              <div style={{fontSize:14,color:'#24395C',lineHeight:1.65,fontWeight:500,display:'grid',gap:10}}>
                {VOICE_PRICING_ENABLED && <div>
                  <strong style={{color:'var(--navy)'}}>📞 Voice calls now earn you more.</strong> Seekers can now pick text chat
                  or a voice call, and voice is always priced {formatRate(VOICE_RATE_PREMIUM)} above your text rate — automatically.
                </div>}
                <div>
                  <strong style={{color:'var(--navy)'}}>🤝 You keep {Math.round((1 - effectiveFeeRate) * 100)}% of your rate on every paid session.</strong> From
                  24 Sep 2026, How Was Your Day&apos;s service fee is {Math.round(effectiveFeeRate * 100)}%. It supports the work around your
                  conversations — bringing seekers to How Was Your Day, secure payments and payouts, verification, safety and support — so you can focus
                  on listening. Sessions you&apos;ve already completed aren&apos;t affected.
                </div>
                <div>
                  <strong style={{color:'var(--navy)'}}>✏️ You set your price.</strong>{' '}
                  {VOICE_PRICING_ENABLED
                    ? <>At your current rate (💬 {formatGBP(text)} · 📞 {formatGBP(voice)} /min), a 16-min voice call takes home <strong style={{color:'var(--navy)'}}>{formatGBP(takeHome(voice, 16))}</strong> and a 16-min text chat <strong style={{color:'var(--navy)'}}>{formatGBP(takeHome(text, 16))}</strong>.</>
                    : <>At your current rate ({formatRate(text)}), a 16-min session takes home <strong style={{color:'var(--navy)'}}>{formatGBP(takeHome(text, 16))}</strong>.</>}
                  {' '}Now is a good time to review your price.
                </div>
              </div>
              <div style={{display:'flex',gap:10,marginTop:14,flexWrap:'wrap'}}>
                <button onClick={() => { dismiss(); openEdit() }}
                  style={{background:'var(--navy)',color:'white',border:'none',borderRadius:50,padding:'10px 18px',fontFamily:"Karla,sans-serif",fontWeight:800,fontSize:14,cursor:'pointer'}}>
                  Review my pricing →
                </button>
                <button onClick={dismiss}
                  style={{background:'white',color:'var(--navy)',border:'1.5px solid var(--border)',borderRadius:50,padding:'10px 18px',fontFamily:"Karla,sans-serif",fontWeight:700,fontSize:14,cursor:'pointer'}}>
                  Got it
                </button>
              </div>
            </div>
          )
        })()}

        <div className="stats-grid">
          <div className="stat-card accent">
            <div className="stat-label">This month</div>
            <div className="stat-value">{formatGBP(thisMonthEarned)}</div>
            <div className="stat-sub">{thisMonthSessions.length} sessions</div>
          </div>
          <div className="stat-card">
            <div className="stat-label">Rating</div>
            <div className="stat-value">{rating > 0 ? `${(+rating).toFixed(1)} ⭐` : '— ⭐'}</div>
            <div className="stat-sub">{totalSessions} reviews</div>
          </div>
          <div className="stat-card">
            <div className="stat-label">Total sessions</div>
            <div className="stat-value">{totalSessions}</div>
            <div className="stat-sub">Since joining</div>
          </div>
          <div className="stat-card">
            <div className="stat-label">Wallet balance</div>
            <div className="stat-value">{formatGBP(profile.balance)}</div>
            <div className="stat-sub">Available</div>
          </div>
        </div>

        <div className="progress-section">
          <div className="progress-label">
            <span className="level-label">Level: {formatRate(profile.rate_per_min)}</span>
            <span className="level-label">Next: {formatRate(profile.rate_per_min + 5)} at {nextTierAt} sessions</span>
          </div>
          <div className="progress-bar">
            <div className="progress-fill" style={{ width: `${progressPct}%` }} />
          </div>
          <div style={{ fontSize: 13, color: 'var(--gray)', fontWeight: 600, marginTop: 6 }}>
            {totalSessions} / {nextTierAt} sessions to unlock higher rate
          </div>
        </div>

        {/* Banner for listeners missing account holder name — shown until they add it */}
        {profile.account_holder_name === null && (
          <div style={{ background: '#FFF8EC', border: '1.5px solid #FFD9A0', borderRadius: 14, padding: '14px 16px', marginBottom: 16, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <div style={{ fontSize: 15, fontWeight: 800, color: '#7A5C00' }}>⚠️ Add your account holder name</div>
              <div style={{ fontSize: 13, color: '#7A5C00', marginTop: 2 }}>Your bank account holder name is missing. We need this to verify payouts match your bank records before processing.</div>
            </div>
            <button
              style={{ background: '#E65A22', color: 'white', border: 'none', borderRadius: 10, padding: '8px 16px', fontFamily: 'inherit', fontWeight: 800, fontSize: 14, cursor: 'pointer', whiteSpace: 'nowrap' }}
              onClick={async () => {
                const n = window.prompt('Enter the name exactly as it appears on your bank account:')
                if (!n?.trim()) return
                const res = await fetch('/api/listener/bank-name', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ account_holder_name: n.trim() }) }).catch(() => null)
                const json = await res?.json().catch(() => ({}))
                if (res?.ok) setProfile(p => p ? { ...p, account_holder_name: n.trim() } : p)
                else window.alert(json?.error || 'Could not save. Please try again.')
              }}
            >Add name →</button>
          </div>
        )}

        <div className="section-title">Pending payout</div>
        <div className="payout-card">
          <div className="payout-row">
            <div>
              <div className="payout-label">Available to withdraw</div>
              <div className="payout-balance">{formatGBP(profile.balance)}</div>
            </div>
            <button className="btn-payout" onClick={requestPayout}
              disabled={payoutLoading || profile.balance <= 0}>
              {payoutLoading ? '...' : 'Request payout →'}
            </button>
          </div>
          <p className="payout-note">Transfers to your registered bank account within 3 business days.</p>
          <a href="/history" style={{display:'block',textAlign:'center',marginTop:10,fontSize:14,fontWeight:700,color:'var(--teal)',textDecoration:'none'}}>
            View full session history →
          </a>
        </div>

        {/* Legacy: bookings made before scheduling was switched off (PROJECT.md §8.4) */}
        <UpcomingSessions title="Your booked sessions" />

        <AddContactCard redirect="/dashboard" mode="listener" />

        <div className="section-title">Your listener profile</div>
        <div className="profile-section">
          <div className="profile-row">
            <div className="profile-avatar">
              {profile?.avatar_url
                ? <Avatar src={profile.avatar_url ?? ''} alt={profile.name ?? ''} size={192} />
                : ini(profile?.name)}
            </div>
            <div>
              <div className="profile-name">{profile.name}</div>
              <div className="profile-rate">
                {VOICE_PRICING_ENABLED
                  ? `💬 ${formatGBP(profile.rate_per_min)} · 📞 ${formatGBP(Number(profile.rate_per_min) + VOICE_RATE_PREMIUM)} /min`
                  : `${formatRate(profile.rate_per_min)}`} · {(profile.specialty_tags || []).slice(0, 2).join(', ')}
              </div>
            </div>
          </div>
          <div className="profile-actions">
            <button className="btn-edit" onClick={openEdit}>✏️ Edit profile</button>
            <button className="btn-share" onClick={() => {
              navigator.clipboard?.writeText(`${window.location.origin}/listener/${user?.id}`)
              showToast('Profile link copied!', 'success')
            }}>🔗 Share profile</button>
          </div>
          <button className="btn-deactivate" onClick={() => { setDeleteInput(''); setShowDeactivateConfirm(true) }} disabled={deactivating}>
            ⚠️ Delete account
          </button>
          {showDeactivateConfirm && (
            <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: 20 }}>
              <div style={{ background: 'white', borderRadius: 20, padding: '28px 24px', maxWidth: 380, width: '100%', textAlign: 'center' }}>
                <div style={{ fontSize: 36, marginBottom: 12 }}>⚠️</div>
                <h3 style={{ fontSize: 18, fontWeight: 800, color: '#B71C1C', marginBottom: 8 }}>Delete your account?</h3>
                <p style={{ fontSize: 14, color: '#4A5A73', fontWeight: 600, lineHeight: 1.6, marginBottom: 16 }}>
                  This is permanent and cannot be undone. Your name, phone number, bank details, profile, and all personal data will be permanently erased. Your listener profile will be removed from How Was Your Day.
                </p>
                <p style={{ fontSize: 14, fontWeight: 700, color: '#172B4D', marginBottom: 10 }}>
                  Type <strong>DELETE</strong> to confirm
                </p>
                <input
                  style={{ width: '100%', padding: '10px 14px', border: '2px solid #EEDFCB', borderRadius: 10, fontSize: 17, fontWeight: 700, textAlign: 'center', fontFamily: 'Karla, sans-serif', letterSpacing: 2 }}
                  value={deleteInput}
                  onChange={e => setDeleteInput(e.target.value.toUpperCase())}
                  placeholder="DELETE"
                  autoFocus
                />
                <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
                  <button
                    style={{ flex: 1, padding: '12px 0', background: deleteInput === 'DELETE' ? '#B71C1C' : '#ccc', color: 'white', border: 'none', borderRadius: 12, fontSize: 15, fontWeight: 800, cursor: deleteInput === 'DELETE' ? 'pointer' : 'not-allowed', fontFamily: 'Karla, sans-serif' }}
                    onClick={deleteAccount}
                    disabled={deactivating || deleteInput !== 'DELETE'}
                  >
                    {deactivating ? 'Deleting...' : 'Permanently delete'}
                  </button>
                  <button
                    style={{ flex: 1, padding: '12px 0', background: 'white', color: '#172B4D', border: '2px solid #EEDFCB', borderRadius: 12, fontSize: 15, fontWeight: 800, cursor: 'pointer', fontFamily: 'Karla, sans-serif' }}
                    onClick={() => setShowDeactivateConfirm(false)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Missed requests — pending sessions that lapsed without a response */}
        {missedSessions.length > 0 && (
          <>
            <div className="section-title" style={{ color: '#E53935' }}>Missed requests · last 24h</div>
            <div className="session-list" style={{ marginBottom: 24 }}>
              {missedSessions.map(s => (
                <div key={s.id} className="session-item" style={{ borderColor: '#FFCDD2', background: '#FFF5F5' }}>
                  <div>
                    <div className="session-user" style={{ color: '#B71C1C' }}>⏰ Missed request</div>
                    <div className="session-meta">{s.duration_mins} min · {s.session_type} · {fmtDate(s.created_at)}</div>
                  </div>
                  <div style={{ fontSize: 13, color: '#B71C1C', fontWeight: 700 }}>No response</div>
                </div>
              ))}
            </div>
            <div style={{ fontSize: 13, color: 'var(--gray)', fontWeight: 600, marginTop: -14, marginBottom: 24 }}>
              💡 Stay online and respond within 3 minutes so you don&apos;t miss seekers who want to talk.
            </div>
          </>
        )}

        {/* Unread offline message requests */}
        {unreadMsgCount > 0 && (
          <button
            onClick={() => router.push('/history')}
            style={{ width:'100%', background:'#F3E8FF', border:'1.5px solid #D8B4FE', borderRadius:18, padding:'16px 20px', marginBottom:16, display:'flex', alignItems:'center', justifyContent:'space-between', cursor:'pointer', textAlign:'left' }}
          >
            <div>
              <div style={{ fontSize:16, fontWeight:800, color:'#6B21A8' }}>
                ✉️ {unreadMsgCount} unread message{unreadMsgCount > 1 ? 's' : ''}
              </div>
              <div style={{ fontSize:14, color:'#7C3AED', fontWeight:600, marginTop:2 }}>
                Seekers left you a message while you were offline
              </div>
            </div>
            <span style={{ fontSize:18 }}>→</span>
          </button>
        )}

        {/* My Chats shortcut */}
        <button
          onClick={() => router.push('/history')}
          style={{ width:'100%', background:'white', border:'1.5px solid var(--border)', borderRadius:18, padding:'16px 20px', marginBottom:12, display:'flex', alignItems:'center', justifyContent:'space-between', cursor:'pointer', textAlign:'left' }}
        >
          <div>
            <div style={{ fontSize:17, fontWeight:800, color:'var(--navy)' }}>My Chats</div>
            <div style={{ fontSize:14, color:'var(--gray)', fontWeight:600, marginTop:2 }}>View all conversations and session history</div>
          </div>
          <span style={{ fontSize:20 }}>💬</span>
        </button>

        {/* Listener Lounge — only shown to approved listeners */}
        {profile?.is_approved && (
          <>
            {/* One-time launch announcement */}
            {!loungeAnnouncementDismissed && (
              <div style={{ background:'linear-gradient(135deg,#FFF6E8,#FFF6E8)', border:'2px solid #C2471A', borderRadius:18, padding:'16px 18px', marginBottom:12, position:'relative' }}>
                <button
                  onClick={() => {
                    setLoungeAnnouncementDismissed(true)
                    try { localStorage.setItem(`lounge_launch_v1_seen_${user?.id}`, '1') } catch (_) {}
                  }}
                  style={{ position:'absolute', top:10, right:12, background:'none', border:'none', fontSize:18, color:'#4A5A73', cursor:'pointer', lineHeight:1 }}
                  aria-label="Dismiss"
                >✕</button>
                <div style={{ fontSize:16, fontWeight:800, color:'#172B4D', marginBottom:4 }}>
                  🛋️ New: Listener Lounge is here!
                </div>
                <div style={{ fontSize:14, color:'#24395C', fontWeight:600, lineHeight:1.6, marginBottom:10 }}>
                  A private space just for listeners — ask questions, share experiences, and support each other. No seeker details, just real talk between peers.
                </div>
                <button
                  onClick={() => {
                    setLoungeAnnouncementDismissed(true)
                    setLoungeHasNew(false)
                    try {
                      localStorage.setItem(`lounge_launch_v1_seen_${user?.id}`, '1')
                      localStorage.setItem(`lounge_last_seen_${user?.id}`, new Date().toISOString())
                    } catch (_) {}
                    router.push('/listener-lounge')
                  }}
                  style={{ background:'#C2471A', color:'white', border:'none', borderRadius:50, padding:'9px 20px', fontFamily:'Karla,sans-serif', fontWeight:800, fontSize:14, cursor:'pointer' }}
                >
                  Open Listener Lounge →
                </button>
              </div>
            )}

            {/* Lounge nav button */}
            <button
              onClick={() => {
                setLoungeHasNew(false)
                try { localStorage.setItem(`lounge_last_seen_${user?.id}`, new Date().toISOString()) } catch (_) {}
                router.push('/listener-lounge')
              }}
              style={{ width:'100%', background:'linear-gradient(135deg,#FFF6E8,#FFF6E8)', border:`1.5px solid ${loungeHasNew ? '#C2471A' : 'var(--border)'}`, borderRadius:18, padding:'16px 20px', marginBottom:20, display:'flex', alignItems:'center', justifyContent:'space-between', cursor:'pointer', textAlign:'left', position:'relative' }}
            >
              <div>
                <div style={{ fontSize:17, fontWeight:800, color:'var(--navy)', display:'flex', alignItems:'center', gap:8 }}>
                  Listener Lounge
                  {loungeHasNew && (
                    <span style={{ display:'inline-block', width:9, height:9, borderRadius:'50%', background:'#FF5252', flexShrink:0 }} />
                  )}
                </div>
                <div style={{ fontSize:14, color: loungeHasNew ? '#C2471A' : 'var(--gray)', fontWeight:600, marginTop:2 }}>
                  {loungeHasNew ? 'New messages from fellow listeners' : 'Chat with other listeners · Ask questions · Share knowledge'}
                </div>
              </div>
              <span style={{ fontSize:20 }}>🛋️</span>
            </button>
          </>
        )}

        {sessions.length > 0 && (
          <>
            <div className="section-title">Recent sessions</div>
            <div className="session-list">
              {sessions.map((s, i) => {
                // Prefer the authoritative listener_earnings.net_amount (accounts
                // for the service fee + pro-ration); fall back to the old
                // approximation only for rows with no ledger entry yet (a very
                // old session predating the ledger, or the write briefly failing).
                const earned = sessionEarnings.has(s.id)
                  ? sessionEarnings.get(s.id)!
                  : s.amount_held - (s.platform_fee ?? 0)
                const seeker = s.users?.name
                const seekerDisplay = seeker
                  ? seeker.split(' ').map((p: string) => p[0] || '').join('.') + '.'
                  : 'User'
                return (
                  <div key={s.id} className="session-item">
                    <div>
                      <div className="session-user">
                        {seekerDisplay} · {s.duration_mins} min {s.session_type}
                      </div>
                      <div className="session-meta">{s.ended_at ? fmtDate(s.ended_at) : ''}</div>
                    </div>
                    <div className="session-earn">+{formatGBP(earned)}</div>
                  </div>
                )
              })}
            </div>
          </>
        )}

        {sessions.length === 0 && (
          <div style={{ textAlign: 'center', padding: '32px 0', color: 'var(--gray)', fontSize: 15, fontWeight: 600 }}>
            No sessions yet — go available to start receiving requests.
          </div>
        )}

        {sessions.length === 0 && SHOW_LISTENER_GROWTH_NOTICE && (
          <div style={{marginTop:8,background:'rgba(230,90,34,0.08)',border:'1.5px solid rgba(230,90,34,0.25)',borderRadius:12,padding:'12px 14px',fontSize:14,color:'#7A5200',lineHeight:1.6,fontWeight:500}}>
            <strong style={{fontWeight:800}}>A heads up:</strong> How Was Your Day is a growing platform with a smaller user base right now. Your first session request might take a few days — session volume depends on how many seekers are active when you&apos;re online. Keep your availability on and we&apos;ll notify you the moment someone books.
          </div>
        )}
      </div>
    </>
  )
}
