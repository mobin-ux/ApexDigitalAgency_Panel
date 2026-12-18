/**
 * Technical audit of the public site, page by page (run on demand):
 *
 *   node scripts/site-audit.mjs http://localhost:3100 .demo/.data/site-audit.json
 *
 * Point it at a production build (`node web/.output/server/index.mjs` with
 * PORT=3100): a dev server's timings mean nothing. Every address in the
 * sitemap, plus a summary case study and an unknown address, at 1440px and
 * 390px in Edge (`channel: 'msedge'`, the e2e suite's browser): status,
 * headers, timings (TTFB, largest paint, layout shift and its causes, long
 * tasks), bytes by kind, the head (title, description, canonical, robots,
 * social tags, structured data types), headings, images (alt, dimensions,
 * lazy below the fold, broken), duplicate ids, unnamed controls, sideways
 * scroll, small touch targets, console errors and CSP violations; then every
 * internal link it saw. The production build allows 150 requests per five
 * minutes per address, so restart the server before running other suites.
 */
import { Buffer } from 'node:buffer'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import process from 'node:process'

const require = createRequire(new URL('../package.json', import.meta.url))
const { chromium } = require('@playwright/test')

const BASE = process.argv[2] ?? 'http://localhost:3100'
const OUT = process.argv[3] ?? '.demo/.data/site-audit.json'

const sitemap = await (await fetch(`${BASE}/sitemap.xml`)).text()
const fromSitemap = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => new URL(m[1]).pathname)
const urls = [...new Set([...fromSitemap, '/our-work/northgate-accountants', '/this-does-not-exist'])]

const report = { base: BASE, sitemapCount: fromSitemap.length, pages: [], links: {}, extra: {} }

for (const p of ['/robots.txt', '/sitemap.xml', '/favicon.svg', '/og-default.png', '/apple-touch-icon.png', '/favicon.ico', '/manifest.webmanifest', '/site.webmanifest', '/.well-known/security.txt', '/humans.txt', '/llms.txt']) {
  const r = await fetch(`${BASE}${p}`, { redirect: 'manual' })
  report.extra[p] = { status: r.status, type: r.headers.get('content-type'), cache: r.headers.get('cache-control'), body: p.endsWith('.txt') && r.status === 200 ? (await r.text()).slice(0, 600) : undefined }
}

const browser = await chromium.launch({ channel: 'msedge' })
const allLinks = new Set()

for (const path of urls) {
  const raw = await fetch(`${BASE}${path}`, { headers: { 'accept-encoding': 'br, gzip', 'accept': 'text/html' }, redirect: 'manual' })
  const buf = Buffer.from(await raw.arrayBuffer())
  const headers = Object.fromEntries(raw.headers)
  const entry = { path, status: raw.status, htmlBytesOnWire: buf.length, encoding: headers['content-encoding'] ?? null, headers: { 'cache-control': headers['cache-control'], 'x-robots-tag': headers['x-robots-tag'], 'content-security-policy': headers['content-security-policy'] ? 'yes' : 'no', 'strict-transport-security': headers['strict-transport-security'], 'link': headers.link, 'vary': headers.vary } }

  for (const view of [{ name: 'desktop', width: 1440, height: 900 }, { name: 'phone', width: 390, height: 844 }]) {
    const context = await browser.newContext({ viewport: { width: view.width, height: view.height }, deviceScaleFactor: view.name === 'phone' ? 2 : 1 })
    await context.addInitScript(() => {
      const w = window
      w.__a = { lcp: 0, lcpEl: '', cls: 0, shifts: [], longTasks: 0, longTaskMs: 0, csp: [] }
      document.addEventListener('securitypolicyviolation', e => w.__a.csp.push(`${e.violatedDirective} ${e.blockedURI}`))
      try {
        new PerformanceObserver(l => l.getEntries().forEach((e) => {
          w.__a.lcp = e.startTime
          w.__a.lcpEl = e.element ? `${e.element.tagName.toLowerCase()}.${String(e.element.className).slice(0, 60)}` : e.url
        })).observe({ type: 'largest-contentful-paint', buffered: true })
        new PerformanceObserver(l => l.getEntries().forEach((e) => {
          if (!e.hadRecentInput) {
            w.__a.cls += e.value
            w.__a.shifts.push({ v: e.value, at: e.startTime, nodes: (e.sources || []).map(s => s.node ? `${s.node.nodeName}.${String(s.node.className || '').slice(0, 50)}` : '?') })
          }
        })).observe({ type: 'layout-shift', buffered: true })
        new PerformanceObserver(l => l.getEntries().forEach((e) => {
          w.__a.longTasks += 1
          w.__a.longTaskMs += e.duration
        })).observe({ type: 'longtask', buffered: true })
      }
      catch {}
    })
    const page = await context.newPage()
    const consoleMsgs = []
    page.on('console', (m) => {
      if (['error', 'warning'].includes(m.type()))
        consoleMsgs.push(`${m.type()}: ${m.text().slice(0, 300)}`)
    })
    page.on('pageerror', e => consoleMsgs.push(`pageerror: ${e.message.slice(0, 300)}`))
    const failed = []
    page.on('response', (r) => {
      if (r.status() >= 400)
        failed.push(`${r.status()} ${r.url()}`)
    })
    await page.goto(`${BASE}${path}`, { waitUntil: 'load' })
    await page.waitForTimeout(1500)
    // scroll to the bottom to load lazy things, then back
    await page.evaluate(async () => {
      for (let y = 0; y < document.body.scrollHeight; y += 600) {
        window.scrollTo(0, y)
        await new Promise(r => setTimeout(r, 60))
      }
      window.scrollTo(0, 0)
    })
    await page.waitForTimeout(500)
    const data = await page.evaluate((isPhone) => {
      const nav = performance.getEntriesByType('navigation')[0]
      const res = performance.getEntriesByType('resource')
      const kinds = {}
      for (const r of res) {
        const u = new URL(r.name)
        const k = r.initiatorType === 'link' && u.pathname.endsWith('.css') ? 'css' : /\.m?js$/.test(u.pathname) ? 'js' : /\.(?:woff2?|ttf)$/.test(u.pathname) ? 'font' : /\.(?:png|jpe?g|webp|avif|svg|gif)$|_ipx/.test(u.pathname) ? 'img' : u.pathname.startsWith('/api/') ? 'api' : r.initiatorType
        kinds[k] ??= { count: 0, bytes: 0, decoded: 0, files: [] }
        kinds[k].count++
        kinds[k].bytes += r.transferSize
        kinds[k].decoded += r.decodedBodySize
        if (k === 'font' || k === 'img' || k === 'api')
          kinds[k].files.push(u.pathname + u.search)
      }
      const meta = n => document.querySelector(`meta[name="${n}"],meta[property="${n}"]`)?.getAttribute('content') ?? null
      const ld = [...document.querySelectorAll('script[type="application/ld+json"]')].map((s) => {
        try {
          const j = JSON.parse(s.textContent)
          const graph = j['@graph'] ?? [j]
          return graph.map(g => g['@type']).flat()
        }
        catch (e) { return [`INVALID ${e.message}`] }
      }).flat()
      const headings = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].map(h => Number(h.tagName[1]))
      const skips = []
      for (let i = 1; i < headings.length; i++) {
        if (headings[i] > headings[i - 1] + 1)
          skips.push(`h${headings[i - 1]}->h${headings[i]}`)
      }
      const imgs = [...document.querySelectorAll('img')]
      const vh = innerHeight
      const ids = [...document.querySelectorAll('[id]')].map(e => e.id)
      const dupIds = ids.filter((id, i) => ids.indexOf(id) !== i)
      const nameless = [...document.querySelectorAll('a[href],button,[role=button]')].filter((el) => {
        if (el.closest('[aria-hidden=true],[hidden]') || el.getClientRects().length === 0)
          return false
        const name = (el.getAttribute('aria-label') || el.textContent || el.querySelector('img[alt]')?.alt || el.getAttribute('title') || '').trim()
        const lb = el.getAttribute('aria-labelledby')
        return !name && !lb
      }).map(el => el.outerHTML.slice(0, 120))
      const overflow = document.documentElement.scrollWidth - innerWidth
      const small = isPhone
        ? [...document.querySelectorAll('a[href],button,input,select,textarea,summary')].filter((el) => {
            const r = el.getBoundingClientRect()
            if (!r.width || (el.closest('p,li,td,dd') && el.tagName === 'A'))
              return false
            return r.height < 24 || r.width < 24
          }).map(el => `${el.tagName} ${Math.round(el.getBoundingClientRect().width)}x${Math.round(el.getBoundingClientRect().height)} ${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30)}`)
        : []
      return {
        ttfb: Math.round(nav.responseStart),
        domReady: Math.round(nav.domContentLoadedEventEnd),
        load: Math.round(nav.loadEventEnd),
        lcp: Math.round(window.__a.lcp),
        lcpEl: window.__a.lcpEl,
        cls: Number(window.__a.cls.toFixed(4)),
        shifts: window.__a.shifts.slice(0, 5),
        longTasks: window.__a.longTasks,
        longTaskMs: Math.round(window.__a.longTaskMs),
        csp: window.__a.csp,
        kinds,
        domNodes: document.getElementsByTagName('*').length,
        title: document.title,
        titleLen: document.title.length,
        description: meta('description'),
        descLen: meta('description')?.length ?? 0,
        canonical: document.querySelector('link[rel=canonical]')?.href ?? null,
        canonicalCount: document.querySelectorAll('link[rel=canonical]').length,
        robots: meta('robots'),
        ogImage: meta('og:image'),
        ogTitle: meta('og:title'),
        ogUrl: meta('og:url'),
        twitterCard: meta('twitter:card'),
        lang: document.documentElement.lang,
        h1: document.querySelectorAll('h1').length,
        headingSkips: [...new Set(skips)],
        ld,
        imgNoAlt: imgs.filter(i => !i.hasAttribute('alt')).map(i => i.src),
        imgNoDims: imgs.filter(i => !i.getAttribute('width') || !i.getAttribute('height')).map(i => i.src),
        imgEagerBelowFold: imgs.filter(i => i.getBoundingClientRect().top > vh * 1.2 && i.loading !== 'lazy').map(i => i.src),
        imgBroken: imgs.filter(i => i.complete && i.naturalWidth === 0).map(i => i.src),
        imgOversized: imgs.filter(i => i.naturalWidth > i.clientWidth * (isPhone ? 2 : 1) * 2 && i.clientWidth > 0).map(i => `${i.src} natural ${i.naturalWidth} shown ${i.clientWidth}`),
        dupIds: [...new Set(dupIds)],
        nameless,
        overflow,
        smallTargets: small.slice(0, 15),
        links: [...document.querySelectorAll('a[href]')].map(a => a.getAttribute('href')),
        extLinksNoRel: [...document.querySelectorAll('a[target=_blank]')].filter(a => !/noopener|noreferrer/.test(a.rel)).map(a => a.href),
      }
    }, view.name === 'phone')
    for (const l of data.links)
      allLinks.add(l)
    delete data.links
    entry[view.name] = { ...data, console: consoleMsgs, failed }
    await context.close()
  }
  report.pages.push(entry)
  console.log(path, entry.status, 'lcp', entry.desktop.lcp, entry.phone.lcp, 'cls', entry.desktop.cls, entry.phone.cls)
}
await browser.close()

for (const href of allLinks) {
  if (!href.startsWith('/') || href.startsWith('//'))
    continue
  const r = await fetch(`${BASE}${href.split('#')[0]}`, { redirect: 'manual', headers: { accept: 'text/html' } })
  if (r.status !== 200)
    report.links[href] = r.status
}
report.external = [...allLinks].filter(h => /^https?:/.test(h))
fs.writeFileSync(OUT, JSON.stringify(report, null, 2))
console.log('done', Object.keys(report.links).length, 'non-200 internal links')
