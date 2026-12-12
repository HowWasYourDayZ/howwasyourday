'use client'
import { useEffect, useState } from 'react'

// One account, both contacts (PROJECT.md §8.1): nudges a signed-in user to add
// the email or mobile they did not sign in with. Hidden once both are present,
// or while the matching sign-in method is switched off.
const PHONE_ON = Boolean(process.env.NEXT_PUBLIC_MSG91_WIDGET_ID)
const EMAIL_ON = process.env.NEXT_PUBLIC_EMAIL_OTP_ENABLED === 'true'

export default function AddContactCard({ redirect, mode }: { redirect: string; mode?: 'listener' }) {
  const [missing, setMissing] = useState<'phone' | 'email' | null>(null)

  useEffect(() => {
    let alive = true
    fetch('/api/auth/profile').then(r => r.ok ? r.json() : null).then(p => {
      if (!alive || !p || p.name === null && p.role === null) return
      if (!p.phone && PHONE_ON) setMissing('phone')
      else if (!p.email && EMAIL_ON) setMissing('email')
    }).catch(() => {})
    return () => { alive = false }
  }, [])

  if (!missing) return null
  const href = `/auth?link=${missing}${mode ? `&mode=${mode}` : ''}&redirect=${encodeURIComponent(redirect)}`
  return (
    <a href={href} style={{
      display: 'flex', alignItems: 'center', gap: 12, background: '#fff', border: '1.5px solid #EEDFCB',
      borderRadius: 16, padding: '14px 16px', margin: '0 0 16px', color: '#172B4D', textDecoration: 'none',
    }}>
      <span style={{ fontSize: 22 }} aria-hidden="true">{missing === 'email' ? '✉️' : '📱'}</span>
      <span style={{ flex: 1, fontSize: 15, lineHeight: 1.45 }}>
        <strong>{missing === 'email' ? 'Add your email' : 'Add your mobile number'}</strong><br />
        {missing === 'email'
          ? 'So you can sign in with an email code too, and recover your account. Never shown to seekers.'
          : 'So you can sign in with a text code too. Never shown to anyone you talk to.'}
      </span>
      <span style={{ color: '#C2471A', fontWeight: 800 }} aria-hidden="true">→</span>
    </a>
  )
}
