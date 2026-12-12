import type { Metadata } from 'next'
import { createCacheableAdminClient } from '@/lib/supabase-server'
import ListenerClient from './ListenerClient'
import { OG_IMAGE } from '@/lib/og'

// ISR: cache the server-rendered SEO shell (name/bio/rating/JSON-LD) and serve
// it from cache for 60s instead of re-rendering — and re-querying the DB twice
// (generateMetadata + the page) — on every crawler and repeat visitor hit.
// This is a public, crawlable page, so those hits were pure Fluid Active CPU.
// SAFE because everything live — availability, the booking bar, "not found"
// after a ban — lives in the client <ListenerClient/>, which always fetches
// fresh. Only the slowly-changing profile text is cached, at most 60s stale.
export const revalidate = 60

type Props = { params: { id: string } }

// SEO enrichment must never 500 the profile page — degrade to defaults on any failure
async function fetchProfile(id: string) {
  try {
    // Cacheable read (matches the route's revalidate) — this is public SEO data,
    // not freshness-critical state, so it must not force per-request rendering.
    const sb = createCacheableAdminClient(60)
    const { data } = await sb
      .from('listener_profiles')
      .select('bio, rating, total_sessions, specialty_tags, is_verified, users!inner(name)')
      .eq('user_id', id)
      .eq('is_approved', true)
      .eq('is_active', true)
      .eq('is_suspended', false)
      .maybeSingle()
    return data
  } catch {
    return null
  }
}

// Real count of ratings this listener has received (sessions the seeker rated).
// NOT total_sessions — most sessions carry no rating, and Google's rating
// rich-result policy requires the count to be genuine and to match the reviews
// actually shown on the page (ListenerClient renders these same rows).

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const data = await fetchProfile(params.id)

  if (!data) {
    return { title: 'Listener — How Was Your Day', description: 'Peer support listener on How Was Your Day.' }
  }

  const usersData = data.users as { name: string } | { name: string }[] | null
  const name = (Array.isArray(usersData) ? usersData[0]?.name : usersData?.name) || 'Listener'
  const tags = ((data.specialty_tags as string[]) || []).slice(0, 3).join(', ')
  const verified = (data as { is_verified?: boolean }).is_verified === true
  const title = verified
    ? `${name} — Verified Peer Listener on How Was Your Day`
    : `${name} — Peer Listener on How Was Your Day`
  const description = data.bio
    ? `Talk to ${name} on How Was Your Day — ${data.bio.slice(0, 130)}… No appointment needed.`
    : `Talk to ${name}, a verified peer listener on How Was Your Day. ${tags ? `Specialises in: ${tags}.` : ''} Affordable peer support. No appointment needed.`

  return {
    title,
    description,
    keywords: [name, 'peer listener UK', 'howwasyourday', tags, 'emotional support UK', 'peer support'].filter(Boolean),
    openGraph: { images: [OG_IMAGE],
      title,
      description,
      url: `https://www.howwasyourday.live/listener/${params.id}`,
      siteName: 'How Was Your Day',
      type: 'profile',
    },
    twitter: {
      card: 'summary',
      title,
      description,
    },
    alternates: { canonical: `https://www.howwasyourday.live/listener/${params.id}` },
  }
}

export default async function ListenerPage({ params }: Props) {
  const data = await fetchProfile(params.id)

  const usersData = data?.users as { name: string } | { name: string }[] | null
  const name = (Array.isArray(usersData) ? usersData[0]?.name : usersData?.name) || 'Listener'
  const tags = ((data?.specialty_tags as string[]) || [])

  // Person schema for the listener entity. aggregateRating is intentionally
  // omitted: Google's Review snippets validator only accepts aggregateRating
  // on Book/Course/Event/HowTo/LocalBusiness/Movie/Product/Recipe/SoftwareApplication
  // — not Person. Including it on a Person type triggers a "Invalid object type
  // for field <parent_node>" GSC error without producing any star snippet.
  // Ratings are displayed on the page itself; no schema markup needed.
  const personSchema = data ? {
    '@context': 'https://schema.org',
    '@type': 'Person',
    name,
    jobTitle: 'Verified Peer Listener',
    worksFor: { '@type': 'Organization', name: 'How Was Your Day', url: 'https://www.howwasyourday.live' },
    knowsAbout: tags,
    url: `https://www.howwasyourday.live/listener/${params.id}`,
    description: data.bio || `Verified peer listener on How Was Your Day. Specialises in: ${tags.join(', ')}.`,
  } : null

  const breadcrumbSchema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://www.howwasyourday.live' },
      { '@type': 'ListItem', position: 2, name: 'Browse Listeners', item: 'https://www.howwasyourday.live/browse' },
      { '@type': 'ListItem', position: 3, name: name, item: `https://www.howwasyourday.live/listener/${params.id}` },
    ],
  }

  return (
    <>
      {personSchema && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(personSchema) }} />
      )}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbSchema) }} />
      <ListenerClient id={params.id} />
    </>
  )
}
