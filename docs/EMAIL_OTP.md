# Sign-in: email code + mobile code, one account (2026-12-12)

Owner decision (PROJECT.md §8.1): How Was Your Day signs people in with a **one-time code**, either
to their **email** or to their **mobile** (any country). There are no passwords. Whichever one a person signs in with,
`/auth` then asks for the other one and adds it to the **same** account, so they can sign in either way later.

| | Email code | Mobile code |
|---|---|---|
| Who sends and checks the code | Supabase Auth (`signInWithOtp` / `verifyOtp type:'email'`), sent through Resend SMTP | MSG91 OTP Widget (see CLAUDE.md) |
| Sign-in route | `POST /api/auth/email-otp` (`action: send / verify`) | `POST /api/auth/phone-widget` |
| Add it to a signed-in account | `POST /api/auth/link-email` (`updateUser({email})` → `verifyOtp type:'email_change'`) | `POST /api/auth/link-phone` (phone read from MSG91's response) |
| Switch | `NEXT_PUBLIC_EMAIL_OTP_ENABLED=true` | `NEXT_PUBLIC_MSG91_WIDGET_ID` + `NEXT_PUBLIC_MSG91_TOKEN_AUTH` + `MSG91_WIDGET_AUTHKEY` |

Rules the routes enforce:
- 18+/Terms and the separate Art. 9 consent are required before a code is even sent, and again at verify.
- Suspended accounts are refused, and so are banned contacts: an admin deletion leaves `DELETE<digits>`
  in `users.phone` and `DELETE:<email>` in `users.email` (`app/api/account` `scrubUserData`).
- An email or number that already belongs to **another** account is refused with 409. Accounts are never
  merged automatically; the person signs in with that contact instead.
- Seekers can skip "add your …". Listeners must add a verified mobile before applying (`/become-listener`
  sends them to `/auth?mode=listener&link=phone`, `/api/listener/apply` refuses `phone_required`).
- `/auth?link=phone|email&redirect=…` opens the add step for a signed-in user (used by `/profile` and the
  dashboard's `AddContactCard`).
- Google sign-in is no longer offered. Until email codes are switched on, `/auth` still shows the old Google
  button if `NEXT_PUBLIC_GOOGLE_AUTH_ENABLED=true`, so nobody is locked out. Once email is on, Google is
  hidden; unset `NEXT_PUBLIC_GOOGLE_AUTH_ENABLED` then.

## Owner setup: switch on email codes (about 20 minutes)

1. **Resend:** add and verify the sending domain `howwasyourday.live` (Resend → Domains; add the DNS
   records it shows in GoDaddy). Create an API key with "Sending access".
2. **Supabase → Authentication → Emails → SMTP Settings:** enable custom SMTP.
   Host `smtp.resend.com`, port `465`, username `resend`, password = the Resend API key,
   sender `no-reply@howwasyourday.live`, sender name `How Was Your Day`.
   (Without custom SMTP, Supabase sends only a couple of emails an hour.)
3. **Supabase → Authentication → Sign In / Providers → Email:** Email provider **on**, "Confirm email"
   **on**, "Enable magic links and email OTP" **on**. **Email OTP length = 6** — the same as the MSG91
   widget, so every code is 6 digits (owner decision 2026-12-12; Supabase's minimum is 6, so 5 is impossible).
   If you ever change it, set `NEXT_PUBLIC_EMAIL_OTP_LENGTH` in Vercel to the same number.
4. **Supabase → Authentication → Emails → Templates** (direct link:
   `https://supabase.com/dashboard/project/<project-ref>/auth/templates`). Three templates must show the
   code, `{{ .Token }}`, and must NOT contain a link:
   - **Confirm signup** (sent the FIRST time an email signs in — a brand-new account). Subject:
     `Your How Was Your Day code: {{ .Token }}`, same body as below.
   - **Magic Link** (sent when an existing account signs in). Subject: `Your How Was Your Day code: {{ .Token }}`. Body, for example:
     `<p>Your sign-in code is <strong style="font-size:22px">{{ .Token }}</strong></p><p>It expires in 1 hour. If you didn't ask for it, ignore this email.</p>`
   - **Change Email Address** (used when someone adds an email to an account). Subject:
     `Confirm your email for How Was Your Day: {{ .Token }}`, with the same kind of body.
   Don't include `{{ .ConfirmationURL }}`: the app only accepts the typed code.
5. **Supabase → Authentication → Rate Limits:** sign-in codes are verified from Vercel's servers, so
   per-IP limits are shared by everyone. Raise "token verifications" and "sign-ups and sign-ins" to at least
   300 per 5 minutes, and "emails sent" to the hourly volume you expect (for example 100).
6. **Vercel → Settings → Environment Variables (Production):** `NEXT_PUBLIC_EMAIL_OTP_ENABLED=true`
   (and `NEXT_PUBLIC_EMAIL_OTP_LENGTH` only if not 6). Redeploy.
7. **Test** on https://www.howwasyourday.live/auth: sign in with an email, enter the code, set a name, then
   add a mobile on the next step (or skip). Sign out and sign in again with the other one: it must be the
   same account (same name, same wallet).

## Phone codes (MSG91)

Phone sign-in is fully built but the HWYD deployment has no MSG91 widget configured yet (2026-12-12:
`/auth` shows no mobile field). To switch it on: create an OTP Widget in MSG91 for UK (+44) numbers,
set `NEXT_PUBLIC_MSG91_WIDGET_ID`, `NEXT_PUBLIC_MSG91_TOKEN_AUTH`, `MSG91_WIDGET_AUTHKEY` (IP Security
**off**) and `SESSION_PASSWORD_SECRET` in Vercel, redeploy, and add MSG91 to the processor table in
`app/privacy/page.tsx` (see the comment there).
