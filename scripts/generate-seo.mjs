import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const root = join(__dirname, '..')
const publicDir = join(root, 'public')

const siteUrl = (process.env.VITE_SITE_URL ?? 'https://lofi-wfh.vercel.app').replace(/\/$/, '')
const lastmod = new Date().toISOString().slice(0, 10)

writeFileSync(
  join(publicDir, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${siteUrl}/</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>daily</changefreq>
    <priority>1.0</priority>
  </url>
</urlset>
`,
)

writeFileSync(
  join(publicDir, 'robots.txt'),
  `# https://www.robotstxt.org/robotstxt.html
User-agent: *
Allow: /

Sitemap: ${siteUrl}/sitemap.xml
`,
)

console.log(`SEO: wrote sitemap.xml and robots.txt for ${siteUrl}`)
