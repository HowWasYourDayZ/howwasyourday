// Share image for pages that set their own `openGraph` metadata: Next.js drops the
// root app/opengraph-image when a page overrides openGraph, so those pages had no
// preview image when shared (found by the 2026-12-12 SEO crawl). Pass it explicitly.
export const OG_IMAGE = {
  url: 'https://www.howwasyourday.live/opengraph-image',
  width: 1200,
  height: 630,
  alt: 'How Was Your Day — talk it through with a real person. 8 minutes is enough.',
}
