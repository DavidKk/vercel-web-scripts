import type { MetadataRoute } from 'next'

const BASE_URL = process.env.NEXT_PUBLIC_APP_URL?.trim() || 'https://magky.vercel.app'

/**
 * Generate `/robots.txt` allowing public landing and privacy pages while keeping private workspace routes unindexed.
 * @returns Next.js robots metadata object
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: ['/', '/privacy', '/docs/'],
      disallow: ['/admin/', '/editor', '/settings/', '/logs/', '/setup', '/login', '/api/', '/extension/'],
    },
    sitemap: `${BASE_URL.replace(/\/+$/, '')}/sitemap.xml`,
  }
}
