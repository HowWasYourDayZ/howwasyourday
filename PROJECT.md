# How Was Your Day (HWYD) — Project Bible (Source of Truth)

> This file is the durable contract for how How Was Your Day works. It changes rarely.
> Roadmap, build status, account credentials, and cost estimates belong in a
> SEPARATE file (STATUS.md). Do NOT put volatile information here.
>
> **Claude: read this file in full before writing or modifying any feature.
> If a request contradicts anything here, stop and flag it — do not silently
> reinterpret. If a detail you need is not specified here, ask rather than invent.**
>
> HWYD started from an earlier codebase built for another market. Where the code still
> behaves like that legacy app and this file says otherwise, **this file wins** — §16 lists
> the decisions the code does not implement yet.

---

## 0. How to Use This File

- This is the authority on **mission, positioning, workflows, data contracts, and invariants.**
- The tech stack listed in §6 is fixed. Do not substitute libraries or services without an explicit decision being recorded here first.
- When in doubt about *why* a rule exists, see §2 and §4 — the reasoning is intentionally preserved so judgment calls stay aligned.
- Engineering rules learned from production bugs live in `CLAUDE.md`.

---

## 1. Mission (One Line)

**Connect lonely, overwhelmed people in the UK with real humans who have lived through the same thing — now or at a time that suits them, affordably, and safely.**

---

## 1a. Brand (decided 2026-10-26)

**Name:** How Was Your Day (short form **HWYD** internally only; on the site always write it in full).
**Tagline:** *Talk it through. 8 minutes is enough.* — the 8-minute session is the hero of the brand:
a short, affordable, low-commitment conversation with a real person.

**Colours — cream, orange and navy** (brand board, 2026-11-15; replaced "orange and white"). Warm cream
backgrounds, navy for text, orange for the mark and actions. Calm and grown-up, never loud or neon.

**Brand board (2026-11-15, from Rangana):** cream, orange, navy — tagline *"Making room for connection."*

| Token | Hex | Use |
|---|---|---|
| Orange (brand) | `#E65A22` | The ear mark, icons, accents, decorative fills |
| Ember (action) | `#C2471A` | Buttons with white text, links, focus rings — 5.0:1 with white (WCAG AA) |
| Ember dark (hover) | `#A33B14` | Hover/pressed state of Ember |
| Cream (background) | `#FFF6E8` | Page and section backgrounds |
| Apricot (tint / border) | `#FBE0CC` / `#EEDFCB` | Badges, dividers, card borders |
| White | `#FFFFFF` | Cards on cream |
| Navy (text) | `#172B4D` | Headings, body text and the wordmark (13:1 on cream) |
| Muted text | `#4A5A73` | Secondary text (6.5:1 on cream) |

Rules: white text only on Ember (or darker), never on the brand orange at body sizes (3.6:1 — large/bold only).
Crisis callouts keep a red tint; nothing else introduces new hues.

**Logo (2026-11-15):** a line-drawn **ear** (we listen) whose inner fold is a **question mark** ("How was your
day?"), in orange, next to the wordmark *How Was / Your Day?* in navy Lora Bold, outlined to vector paths. App icon:
orange ear on cream. Master files live in **`logo/`** (see `logo/README.md`): SVGs in `logo/svg/`, transparent high-res PNGs
and app icons in `logo/png/`. Regenerate with `logo/generate-svg.cjs` + `logo/export.mjs`, which also update
`public/` (logo.png, icons, favicon) and the Android app icons/splash screens. Never redraw it by hand per page —
use `/brand/logo.png` or `/brand/*.svg` (bump the `?v=` on `/brand/logo.png` when it changes).
**Type (2026-11-15, matching the reference design prompt.overskill.app):** **Lora** 600 for headings (h1–h3, and the logo wordmark), **Karla** 400–500 for body text, buttons and UI (700 for emphasis). Both self-hosted via `@fontsource` (never Google Fonts). Nunito was dropped as too playful.

**Voice:** warm, plain British English, short sentences, no clinical language, no hype. Prices in £
(`lib/money.ts`). Nothing about India, NRIs or any other country on the site, and the legacy product's name
never appears in anything a user can see.

---

## 2. The Core Insight (never forget this)

People often pay for a conversation that is nominally about something else (a reading, a "consultation", a coaching call) when what they actually want is to be heard. Reporting on the astrology-app boom quotes an astrologer saying *"When I am doing night sessions, most people just wanna talk."*

How Was Your Day removes the wrapper and offers the real thing: **human connection and lived-experience peer support.**

- Many adults have nobody they can be completely honest with, or do not want to burden friends and family.
- Professional help is often a long wait or more than they can pay, and many people do not want a diagnosis — they want to be heard.
- Text matters: people who cannot speak freely at home or at work still need to talk.
- People will pay when they are hurting, including late at night — they want someone *now*, not an appointment next week.

Do not invent statistics about UK loneliness or mental health in copy; cite only sourced facts. Never disparage other services or their users, and never name a competitor by brand in comparisons.

---

## 3. What How Was Your Day Is NOT (critical positioning)

How Was Your Day is a **PEER SUPPORT** platform. It is not a mental health, clinical, or therapy platform.

- ❌ Not therapy, counselling, or treatment
- ❌ Not clinical or psychiatric care
- ❌ Not a substitute for professional help (NHS, GP, or private practitioners)
- ✅ Real people with lived experience
- ✅ Pay-per-session peer conversations
- ✅ Emotional support from someone who has been there

**Language rules (enforce in all UI, copy, and data models):**
- NEVER use the words *therapy, counselling, counsellor, treatment, patient, clinician, diagnosis* to describe what HWYD or its listeners provide, anywhere user-facing or in schema names. (Saying what HWYD is *not* — "not therapy" — is fine.)
- Use *listener, seeker, session, lived experience, peer support.*

**Why it matters:** in the UK, "counselling" and "psychotherapy" carry professional expectations (accredited registers such as the BACP/UKCP; regulated titles such as "clinical psychologist" under the HCPC). Peer support does not, and must not be presented as if it did. This is both the legal shield and the ethical line — HWYD is to therapy what a support group is to clinical care: legitimate, needed, and deliberately different.

**Do not build:** diagnostic tools, assessment forms, symptom trackers, or medical intake logs.

---

## 4. Who Uses How Was Your Day

**Launch market: the United Kingdom only** (decided 2026-10-25). Seekers are UK-based adults (18+); listeners may live in the UK, Ireland or elsewhere in Europe (owner decision 2026-12-12). See §14.

### Seekers (book sessions)
- UK adults, ~22–45 at launch.
- Lonely, stressed or going through something: breakups, family pressure, work stress, career confusion, grief, loneliness, student pressure, or simply a hard day.
- Want someone to listen right now, without an appointment, a waiting list or a diagnosis.

### Listeners (earn)
- Everyday UK-based adults with **lived experience** of a specific situation — NOT professionals. (An earlier product built on professionals failed on supply — see §11.)
- Examples: someone who rebuilt after a breakup or divorce, survived burnout, lost a parent, changed career, got through exams.
- Work from their phone: they go online whenever they choose and take instant sessions. There are no booked hours (§8.4).

---

## 5. Business & Wallet Model

All money is **GBP**, stored and computed as **integer pence** (see `CLAUDE.md`, `lib/money.ts`).

| Element | Specification |
|---|---|
| Listener rate | Each listener sets their own **text** rate per minute: **10p–£5/min**, standard starting rate **40p/min** (`MIN_/MAX_/DEFAULT_LISTENER_RATE`). |
| Text vs voice | **Voice = text + 10p/min** (`VOICE_RATE_PREMIUM`), always. Only the text rate is stored. The chosen mode's rate is saved on the session (`listener_rate_per_min`) and settlement uses it. Kill switch: `NEXT_PUBLIC_VOICE_PRICING=false`. |
| Session lengths (2026-10-25) | Fixed only: **8 min**, **16 min**, or **32 min**. **8 minutes is the minimum.** No open-ended metered calls. Every session is instant (no booking ahead — §8.4). |
| Free sessions (2026-10-25) | **None. Every session is paid.** There is no free trial or free intro. The 8-minute session is the low-cost way to try a listener. |
| Platform fee (seeker) | **Flat £1 per session**, paid by the seeker on top of the listener's rate, shown as a separate line before booking. The payment processor's fee is borne by the seeker at top-up. |
| Example prices (standard 40p/min) | Text: 8 min **£4.20** · 16 min **£7.40** · 32 min **£13.80**. Voice (50p/min): **£5** · **£9** · **£17**. |
| Service fee (listener) | **40% of listener earnings** (`LISTENER_SERVICE_FEE_RATE`), deducted at settlement (`lib/session-billing.ts`); the rate is locked at session start from the dated `SERVICE_FEE_SCHEDULE`. Listeners keep **60%**. Listener-facing copy leads with what they keep and what the fee covers, but always states the 40% plainly. Never call it a "commission" — "service fee" only. Entirely separate from the seeker's £1. |
| Wallet | Top up **£5 / £10 / £20 / £50** or a custom £5–£200. **Unused balance refundable anytime.** |
| Payments | **Whop** (decided 2026-10-25; replaces Razorpay). Card top-ups, refunds, and listener payouts. |

**Wallet integrity:** balance must be validated **server-side** before any session is requested. See §9 race-condition rules.

**Open owner decision:** at 8 minutes the £1 fee is ~24% of a standard-rate session. Confirm £1 flat, or set a lower fee for 8-minute sessions.

---

## 6. Tech Stack (FIXED — do not substitute)

| Layer | Tool |
|---|---|
| Frontend + Backend | Next.js 14 (App Router, TypeScript, Tailwind CSS) |
| Database + Auth + Realtime | Supabase (PostgreSQL, Auth, Realtime) — project in the **London (eu-west-2)** region |
| Sign-in | **Two one-time-code (OTP) methods, no passwords** (owner decision 2026-12-12): **email code** (Supabase Auth email OTP, sent through Resend SMTP) **or mobile code, any country** (MSG91 OTP Widget; the server mints the Supabase session — see CLAUDE.md). Whichever one a person signs in with, we ask for and verify the other later, on the same account. Google sign-in is not offered. See §8.1. |
| User notifications | **In-app** (realtime bell) + push where the user allowed it + **service email** (Resend) for sign-in codes and account/service messages. **No SMS** to users except the sign-in code. |
| Scheduling | **None — instant sessions only** (owner decision 2026-12-12, reverses 2026-10-25). See §8.4. |
| Voice calls | Agora.io Web SDK (RTC tokens generated server-side, never client-side) |
| Payments | **Whop** (server-created checkouts; webhook-validated). Replaces Razorpay. |
| Moderation | **Rule-based checks + human review** (`lib/contact-guard.ts`, crisis-word alerts, reports). **No AI** processes conversation content (GDPR — see CLAUDE.md). |
| Email | Resend |
| Admin panel | Internal secure Next.js API routes + admin UI |
| Hosting | Vercel |
| Identity checks (listeners) | Live camera selfie + manual review; optional UK photo ID (passport / driving licence / BRP). No national ID numbers. |

> If any service above needs to change, record the decision in this file **before** building against the new service.

---

## 7. Screens & Routing Map

| Path | Access scope | Notes |
|---|---|---|
| `/` | Public | Landing / conversion |
| `/auth` | Public | Email **or** mobile (any country) → one-time code; then a step to add the other one |
| `/talk` | Public → authenticated | Instant: matches an online listener now |
| `/browse` | Public → authenticated seekers | Listener cards; request a session with anyone online now |
| `/listener/[id]` | Public → authenticated seekers | Single profile: instant request **and** next available slots |
| `/sessions` | Authenticated | Session history |
| `/wallet` | Authenticated seekers | Top-up, balance, refunds |
| `/session/[id]` | Validated seeker + assigned listener only | Live session |
| `/dashboard` | Verified listeners only | Online toggle, incoming requests, earnings |
| `/become-listener` | Authenticated users | Onboarding form |
| `/privacy`, `/terms`, `/cookies` | Public | Legal (UK GDPR) |
| Admin | Admin role only | Verification, finance, moderation |

---

## 8. Core Workflows

### 8.1 Sign-in (owner decision 2026-12-12 — replaces the 2026-10-25 Google + phone plan)
1. **Two sign-in methods, both one-time codes, no passwords:**
   - **Email** → 6-digit code by email (Supabase Auth email OTP: `signInWithOtp` / `verifyOtp type:'email'`, sent through Resend SMTP). Setup: `docs/EMAIL_OTP.md`.
   - **Mobile (any country, UK first)** → code by SMS (MSG91 OTP Widget; the server verifies the widget token and mints the Supabase session — CLAUDE.md).
2. Before signing in, the user confirms they are **18+**, accepts the Terms, and gives the separate **explicit consent** for sensitive information (UK GDPR Art. 9). The server refuses sign-in without both (`sensitiveDataConsent`) — for email and phone alike.
3. **One account, both contacts.** After signing in with email we ask for a mobile number (and verify it with a code); after signing in with a mobile number we ask for an email (verified with a code). It is attached to the SAME account — never a second account. Both seekers and listeners get this step (after the name step, and again on the next sign-in while it is missing); seekers may skip it and add it later on `/profile`.
   - Adding a phone: MSG91 code → `/api/auth/link-phone` (phone read from MSG91's response, never the request body).
   - Adding an email: Supabase email-change code (`updateUser({email})` → `verifyOtp type:'email_change'`) via `/api/auth/link-email`.
   - If that email or number already belongs to another account, we refuse (no automatic merging); the person can sign in with it instead.
4. **The listener/seeker sees only the first name the user chooses** — never the email or phone number. Email is used for sign-in, account recovery and service messages only; phone for sign-in, payouts and safety contact.
5. Listeners need **both**: a **verified mobile number (any country)** before they can apply/go live (payout and safety contact), and are asked for an email the same way (strongly encouraged, needed for account recovery).
6. Google sign-in is **not offered**. The old Google code (`/auth/callback`, `NEXT_PUBLIC_GOOGLE_AUTH_ENABLED`) stays dormant and must stay off.

### 8.2 Seeker workflow
1. **Discovery:** browse listeners; filter by topic, language and gender. Profiles show bio + lived experience. **No prominent profile photos** (§10).
2. **Top-up:** user initiates → backend creates a Whop checkout → **webhook** validates → wallet credited atomically.
3. **Instant session:**
   a. Server checks `balance >= (rate × minutes) + platform_fee`.
   b. One RPC reserves funds, creates the session as `requested`, and notifies the listener in real time (+ push).
   c. Listener accepts within `REQUEST_RESPONSE_WINDOW_SECS` → `active`. Otherwise `timed_out` and full refund.
4. **No booking ahead:** sessions are instant only (§8.4).
5. **Billing:** pay pro-rata for minutes used (8-minute minimum does not apply to an early end — the seeker who ends after 3 minutes pays for 3); nothing if under a minute or if the listener never connects.

### 8.3 Listener workflow
1. **Onboarding & vetting:** sign up → profile details → live selfie (+ optional photo ID) → screening quiz → payout setup via Whop → admin review.
2. **Profile status lifecycle:** `unverified` → `pending_review` (on submission) → `verified` (on admin approval).
3. **Instant availability:** persistent Online/Offline toggle.
   - *Heartbeat guard:* going online sets `is_available = true` and stamps `last_heartbeat_at`; the client re-stamps it every **60 seconds**; a background sweep removes a listener from discovery once that timestamp is older than **15 minutes**.
   - **Why 15 minutes, not 3:** mobile browsers throttle and suspend background timers. At 3 minutes, genuinely-online listeners who switched apps were repeatedly swept offline — the most-reported listener bug. **Treat 15 as load-bearing: do not lower it without proving heartbeats survive mobile backgrounding.**
   - `is_available` is written ONLY by the authenticated toggle. Heartbeats refresh the timestamp and may never set availability back to `true`.
   - **Presence:** no heartbeat for 15 min → offline, unless push can reach the listener (then up to 60 min "away mode"). Closing the last tab sets the listener offline ~3 min later. A missed request sets an away listener offline at once, and an active one on the second miss in a row. Full design: `docs/NOTIFICATIONS.md`.
4. **Incoming instant request:** accept/decline with a **3-minute countdown** (`REQUEST_RESPONSE_WINDOW_SECS`), plus push to every registered device. If ignored → `timed_out`, seeker refunded.
5. **No weekly hours / bookings:** availability is the Online toggle only (§8.4).
6. **Earnings ledger:** on completion, `payout = (rate × minutes used) × 60%`. The seeker's £1 platform fee is separate and never deducted from the listener's share. Recorded in `listener_earnings`.

### 8.4 Scheduled sessions — NOT offered (owner decision 2026-12-12)

**How Was Your Day is instant only.** A seeker talks to someone who is online now (Talk now or `/browse`); nobody books a time in advance, and listeners do not publish weekly hours. This reverses the 2026-10-25 decision to build in-house scheduling.

What happened to the code that was built for it (migration 077):
- **Switched off, not deleted:** `SCHEDULING_ENABLED = false` in `lib/scheduling.ts`. New bookings (`POST /api/sessions/schedule`), weekly-hours edits (`PUT /api/listener/schedule`) and slot lists (`/api/listener/[id]/slots`) return **410 `scheduling_disabled`**. The booking UI (`BookATime`, `WeeklyHours`) was removed.
- **Kept so no money is stranded:** any booking made before the switch-off can still be joined, cancelled and refunded (`cancelScheduled()`, `/api/sessions/[id]/join|cancel|ics`, `/api/sessions/scheduled-tick`). `UpcomingSessions` shows only if such a booking exists. The `scheduled` status and the instant-path guard `listenerHasBookingSoon` stay (harmless with no bookings).
- Don't re-enable, and don't write "book a time", "book for later", "weekly hours" or "appointment" in copy, without a new owner decision.

---

### 8.5 Admin workflow
1. **Verification desk:** profiles in `pending_review`; Approve / Reject.
2. **Financial exceptions:** wallet transactions; manual refunds to the original Whop payment for failed sessions.
3. **Moderation:** flagged conversations and reports. Read only when reported or flagged, for safety or disputes.

---

## 9. Critical State & Data Contracts

### 9.1 Session status enum (authoritative)
- `scheduled` — legacy (migration 077): booked for a future time. **No new rows since 2026-12-12** (instant only, §8.4); kept for bookings made before then.
- `requested` — instant request; funds reserved; awaiting listener response.
- `active` — live; timer running; sockets open.
- `completed` — ended by timer expiry or clean exit; funds settled.
- `cancelled` — declined, withdrawn, cancelled before start, or a (legacy) scheduled no-show (`cancel_reason` says which).
- `timed_out` — instant request not answered within the response window.

No other session states may exist. Any new state requires updating this file first.

### 9.2 Race-condition protection (non-negotiable)
- Wallet balance checks and fund allocation must **never** run on the client or as two separate client queries.
- They execute inside a **single Supabase RPC** using row locking (`SELECT ... FOR UPDATE`) to prevent multi-click wallet-drain exploits.
- Fund reservation and session creation happen in the same transaction.

### 9.3 Token & secret rules
- Agora RTC tokens: server-generated only.
- Whop checkout creation and webhook verification: server-side only.
- SMTP (Resend) credentials for email codes live in Supabase Auth settings only, never in the repo or client code.
- No API keys or secrets in client code or in this repo's committed files.

---

## 10. Non-Negotiable Product Principles

1. **Low-friction sign-in.** A one-time code to your email or mobile — no passwords. Mobile-first. (2026-12-12; replaces Google + phone.)
2. **Session-based, not open-ended.** 8, 16 or 32-minute blocks. No meter anxiety.
3. **Every session is paid; nothing is charged for time not used.** No free sessions. Pro-rata for early ends; full refund if nobody connects.
4. **Wallet refundable anytime.** Trust driver.
5. **Flat £1 seeker fee, shown transparently** as a separate line before a session is requested. Don't over-advertise it in marketing copy. The listener service fee (§5) is separate; never call it a "commission".
6. **No photo prominence.** Lived experience first; prevents attractiveness-based selection.
7. **No parasocial hooks.** No tipping, gifting, public comments, profile-photo enlargement, or login streaks. No booking ahead or "standing date" with the same listener (instant only, §8.4).
8. **Text-first.** Voice is secondary; many people cannot speak freely where they are.
9. **Pseudonymous by default.** Listeners and seekers see only a chosen first name — never email or phone number.
10. **Mobile-width layout.** Centered mobile container (`max-w-md` / ~480px).

---

## 11. Key Risks (keep front of mind)

1. **Supply side.** Professionals didn't onboard in the earlier product. HWYD recruits UK peer listeners; recruitment and vetting must stay lightweight. Listeners go online whenever suits them — no fixed hours.
2. **No free trial.** Removing it raises the first-session barrier. Watch first-session conversion; the 8-minute session must feel low-risk (clear price, pay only for minutes used).
3. **Platform drift.** Monetising attention risks parasocial/romantic dynamics (§10.6–10.7).
4. **AI companions.** General AI keeps improving at emotional support. The moat is **human lived experience**.
5. **Professional backlash / regulation.** Strict "peer support" positioning (§3) is the shield.
6. **Moderation.** Sexual content, manipulation, fake identities, off-platform contact. Rule-based checks are the first line; human review at scale.
7. **Nobody online.** With instant-only sessions, the seeker's main failure is finding no one free. Watch Talk now success rate and listener coverage by hour.

---

## 12. Crisis Safety Rail (mandatory)

Every screen showing an active, pending or upcoming conversation must render a fixed, **un-dismissible** footer with **only** these official resources — no others permitted anywhere on the platform:

- **Samaritans:** 116 123 (free, 24/7)
- **Shout:** text SHOUT to 85258 (free, 24/7)
- **Emergency:** 999 (or 112)

If a user appears to be in crisis, surface these and do not attempt to handle the crisis through the peer-support flow.

---

## 13. Engineering Rule: No Regressions

**Every fix must preserve existing working functionality.** Before shipping any change, trace the full user flows that touch the modified code — sign-in (email + phone, linking the other), seeker browse, instant request, session, listener dashboard, admin panel, wallet — and confirm none are broken. When a column or behaviour did not previously exist in production, the code must degrade gracefully for rows that predate the migration.

---

## 14. Geographic Strategy (decided 2026-10-25)

**Launch: seekers in the United Kingdom; listeners from the UK, Ireland or elsewhere in Europe** (listener side widened 2026-12-12).

- Sign-in accepts a mobile number from **any country** (owner decision 2026-12-12; MSG91 delivers worldwide) or any email address, but the service, prices and Terms are for people in the UK. **Listeners** need a verified mobile from any country (2026-12-12).
- One price list in GBP; no country-based pricing.
- Listeners may live in the UK, Ireland or elsewhere in Europe (owner decision 2026-12-12). They are independent, self-employed peer supporters responsible for their own tax; earnings are paid in GBP to a UK account (sort code) or an IBAN + BIC (`lib/payout-details.ts`). Crisis signposting in sessions stays UK (seekers are in the UK). Open item: UK/EU platform reporting rules (HMRC digital platform reporting / EU DAC7) may require collecting each listener's tax ID, date of birth and address and reporting earnings yearly — owner to confirm with an accountant before payouts scale.
- Crisis resources are UK ones (§12).
- **EU later:** the code already has groundwork from the first UK/EU pass (EU phone codes, EU GDPR wording, findahelpline.com). Expanding to the EU needs: an EU representative (GDPR Art. 27), EU payment/VAT handling, local crisis lines per country, and a decision on listener supply. Do not market to EU users until then.
- Pages and copy for other markets are out of scope for HWYD and have been removed.

---

## 15. Product-Market Fit Learnings (inherited from the legacy app, Sept 2026)

These come from the legacy app's live usage in another market. Treat them as hypotheses to re-test in the UK, not as UK facts.

### The core mechanism that drove paid repeat usage
A single legacy-app listener ("Listener A") earned a large share of one seeker's spend over two days. The seeker ("Seeker B") had tried other listeners and rejected them; he paid specifically for one person who genuinely engaged. His stated reason: "no one else actually listens."

**What this means for the product:** people do not pay for access to listeners. They pay for a specific human who makes them feel genuinely heard. The loop is *discover the right listener → feel heard → return and pay repeatedly*. This is a relationship marketplace, not a commodity chat marketplace. (Scheduling was switched off on 2026-12-12 — §8.4. Returning to the same listener now happens through Talk now / browse when they are online.)

### The supply-side fraud problem (highest priority risk)
Some listeners accepted calls and then said nothing, to earn per-minute fees. A seeker who meets a silent listener blames the platform. It is detectable (very short or silent sessions). **Monitor and act on it before scaling acquisition.** With no free trial, a silent first paid session is even more damaging.

### Concentration risk
Very high spend with one listener is a revenue signal AND a platform-drift warning (§10.7). Flag it so the seeker's wellbeing stays the goal — don't block it.

### What to measure (priority order)
1. **Repeat paid sessions per listener** (3+ paid sessions from the same seeker).
2. **First-session conversion** — signed-up seekers who book a first paid session (replaces "free-to-paid" now that there is no free trial).
3. **Silent session rate** — sessions under 2 minutes after acceptance. >10% for a listener → review.
4. **Talk now success rate** — searches that end in an accepted session, by hour of day.
5. **Seeker concentration** — >70% of paid sessions with one listener. Monitor, don't block.
6. **Session completion rate** — sessions ending much earlier than booked.

### What NOT to build based on this signal
- ❌ A "favourite listener" / follow feature (§10.7).
- ❌ Public ratings or reviews on listener profiles — use quality metrics internally only.
- ❌ Tipping or gifting.
- ❌ Any individual seeker's spend as a marketing angle — it is private data.

### The listener playbook
What made the best listeners work: genuine, active listening (asking, engaging, remembering); consistency (being online at similar times, so seekers find them again); and treating the seeker's stories as worth hearing, not as a job. Screen for **empathy and active listening** above credentials. The admin review should probe this, not just check documents.

---

## 16. Decided but not yet built (code still behaves like the legacy app)

Implementation status belongs in STATUS.md; this list exists only so nobody mistakes current code for the decision. Remove an item when it ships.

| Decision (2026-10-25) | Code today |
|---|---|
| Email + phone OTP sign-in, linking the other contact (2026-12-12) | Built; email sign-in is off until Supabase email OTP + Resend SMTP are configured (`NEXT_PUBLIC_EMAIL_OTP_ENABLED=true`, docs/EMAIL_OTP.md). Google sign-in dropped (dormant code, keep off) |
| Instant only — no scheduling (2026-12-12) | Done: booking and weekly hours switched off (410), UI removed; legacy bookings still joinable/refundable |
| Whop payments and payouts | Razorpay / RazorpayX still wired (`TODO(whop)`); listener application still asks for Indian bank details (IFSC/UPI) |
| Rule-based moderation only | Matches code; the legacy "Claude moderation" plan is dropped |
| India / NRI content removed | Done 2026-10-26: India/NRI/other-country pages, blog and support hubs deleted; home page rebuilt for the UK. Remaining gaps: listener payout details (IFSC/UPI) until Whop |
