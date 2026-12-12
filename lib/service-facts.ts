import { SESSION_DURATIONS, PLATFORM_FEE, VOICE_RATE_PREMIUM, VOICE_PRICING_ENABLED } from '@/lib/constants'
import { formatGBP, formatRate } from '@/lib/money'
import { PRICE_RANGE_LINE } from '@/lib/price-snapshot'

// One public description of what How Was Your Day is, for pages, structured data and
// AI-readable files (2026-10-24 audit: older pages contradicted each other on
// privacy, free trials, availability and what users receive). Prices are NOT
// here — they come from lib/constants.ts / lib/geo-pricing.ts.
// Keep every line literally true; see CLAUDE.md before changing any of it.

export const PUBLIC_SERVICE_FACTS = {
  minAge: 18,
  sessionLengthsMins: SESSION_DURATIONS,
  freeSessions: false,
  listenerType: 'screened human peer listener',
  supportType: 'non-clinical peer support',
  instantConnectionGuaranteed: false,
  availability:
    'You request a conversation now, without an appointment; there are no bookings in advance. A session begins only when an available listener accepts your request; listeners are in the UK and choose their own hours.',
  privacy:
    'Listeners see the name you choose, never your phone number. Voice calls are not recorded. Text messages are stored securely and may be reviewed by authorised How Was Your Day administrators if a session is reported or flagged for safety.',
  notFor:
    'How Was Your Day is not therapy, counselling, diagnosis, crisis care or domestic-abuse assistance.',
} as const

export const SERVICE_DESCRIPTION =
  `How Was Your Day offers one-to-one text or voice conversations with screened human peer listeners in the UK, for adults aged ${PUBLIC_SERVICE_FACTS.minAge} and over. ` +
  `It is everyday emotional support — not therapy, clinical care or crisis assistance. ` +
  `Sessions are paid and last ${SESSION_DURATIONS.join(', ').replace(/, (\d+)$/, ' or $1')} minutes, and every session is instant (no bookings in advance). ` +
  `An instant conversation starts only when an available listener accepts your request. ` +
  `Listeners do not see your phone number; How Was Your Day keeps account and session information as explained in its Privacy Policy.`

// The checklist people (and AI assistants comparing listening apps) use — shown on
// /pricing ("Comparing listening services? The facts"). Every line must
// stay literally true (CLAUDE.md).
export const LISTENING_FACTS: [string, string][] = [
  ['Price', `In pounds sterling (GBP). Each listener sets their own rate. You pay rate × minutes + ${formatGBP(PLATFORM_FEE)} per paid session. ${PRICE_RANGE_LINE} The exact price is shown before you start.`],
  ['Session lengths', `${SESSION_DURATIONS.join(', ').replace(/, (\d+)$/, ' or $1')} minutes, text or voice, instant (no bookings in advance). There are no free sessions; the ${SESSION_DURATIONS[0]}-minute session is the low-cost way to try someone.`],
  ['When you are charged', 'Only if a listener accepts your request. Sessions under a minute are free, and unused minutes return to your wallet if you end early.'],
  ['Refunds', 'Unused wallet balance is refundable on request. No subscription, no expiry.'],
  ['Choosing who you talk to', 'You choose: every listener shows a real first name, photo, languages and topics, so you can pick by experience, language — or choose a woman listener. Or let Talk now ask whoever is online.'],
  ['Who the listeners are', 'Screened adults in the UK — written application, screening quiz, live camera selfie and a manual review. Peer listeners, not therapists.'],
  ['Recording and privacy', 'Voice calls are never recorded. Listeners never see your phone number. Text messages are stored securely and only opened by authorised How Was Your Day staff if a session is reported or flagged.'],
  ['Text or voice', `Both. Text works if you cannot speak freely${VOICE_PRICING_ENABLED ? `; voice is ${formatRate(VOICE_RATE_PREMIUM)} more` : ''}.`],
  ['When listeners are online', 'Listeners choose their own hours, so availability varies by time of day. A session starts when a listener accepts.'],
  ['Who it is for', 'Adults 18 and over. Peer support — not therapy, counselling or crisis care.'],
]
