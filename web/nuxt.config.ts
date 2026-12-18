import process from 'node:process'
import tailwindcss from '@tailwindcss/vite'
import { company, seoDefaults } from './app/data/site'

const siteUrl = process.env.NUXT_PUBLIC_SITE_URL ?? 'https://apexdigi.co.uk'

// Origins of the admin console, whose editor frames `/preview/**` (ADR-026).
// These are fixed at build time because route rules are; `CMS_PANEL_ORIGINS`
// (comma separated) adds more at build time, `NUXT_CMS_PANEL_ORIGINS` at run
// time (server/plugins/preview-frame.ts), and a dev build allows the local panel.
const panelOrigins = [
  'https://panel.apexdigi.co.uk',
  'https://146-19-130-11.sslip.io',
  ...(process.env.CMS_PANEL_ORIGINS ?? '').split(',').map(o => o.trim()).filter(Boolean),
  ...(process.env.NODE_ENV === 'production' ? [] : ['http://localhost:3000', 'http://127.0.0.1:3000']),
]

// Every powerful browser feature is switched off: the site uses none of them.
const permissionsPolicy = [
  'accelerometer',
  'autoplay',
  'camera',
  'display-capture',
  'encrypted-media',
  'fullscreen',
  'geolocation',
  'gyroscope',
  'magnetometer',
  'microphone',
  'midi',
  'payment',
  'picture-in-picture',
  'publickey-credentials-get',
  'screen-wake-lock',
  'usb',
  'xr-spatial-tracking',
].map(feature => `${feature}=()`).join(', ')

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2026-10-01',
  devtools: { enabled: true },

  modules: [
    '@nuxtjs/seo', // sitemap, robots, schema.org, canonical + meta helpers
    'nuxt-security', // CSP (nonce / hashes), HSTS, COOP/CORP, method + size limits
    '@nuxt/image', // AVIF/WebP + responsive srcset for real artwork
    '@vueuse/nuxt',
  ],

  css: ['~/assets/css/main.css'],
  vite: {
    plugins: [tailwindcss()],
  },

  typescript: {
    strict: true,
  },

  // ---------------------------------------------------------------------------
  // Runtime configuration (override with NUXT_PUBLIC_* environment variables)
  // ---------------------------------------------------------------------------
  runtimeConfig: {
    /**
     * The platform log (shared/log.ts): one JSON-lines file per day in
     * `dir` (NUXT_LOG_DIR; default .data/logs), at `level` and above
     * (NUXT_LOG_LEVEL; info, debug in development), files older than
     * `retentionDays` deleted daily (NUXT_LOG_RETENTION_DAYS).
     */
    log: {
      dir: '',
      level: '',
      retentionDays: 30,
      slowRequestMs: 1500,
    },
    /**
     * Where contact-form messages go (server-only; NUXT_CONTACT_* variables).
     * Until all three are set, POST /api/contact answers 503 and the form
     * offers the visitor's own email instead of claiming it sent anything.
     */
    contact: {
      resendApiKey: '',
      to: '',
      from: '',
    },
    /**
     * The admin console that publishes this site's content (ADR-026), read
     * server to server only: the browser never calls the panel. `url` is the
     * panel's address from this server (loopback in production,
     * NUXT_CMS_URL); `revalidateSecret` is the bearer the panel sends after a
     * publish (NUXT_CMS_REVALIDATE_SECRET, the same value as the panel's
     * NUXT_WEBSITE_REVALIDATE_SECRET). Empty `url`: the site renders its
     * code baseline, exactly as it did before the console managed it.
     */
    cms: {
      url: '',
      revalidateSecret: '',
      /**
       * Signs each contact message forwarded to the console, and (through a
       * derived key) the visit totals (NUXT_CMS_ENQUIRY_SECRET).
       */
      enquirySecret: '',
      /**
       * Extra console origins allowed to frame `/preview/**`, comma separated,
       * read when the server starts (NUXT_CMS_PANEL_ORIGINS), so moving the
       * console needs a restart, not a rebuild (AUD-09).
       */
      panelOrigins: '',
    },
    public: {
      /** Baked at build so server and browser render the same © year. */
      buildYear: new Date().getFullYear(),
      /**
       * The client panel's public address (NUXT_PUBLIC_PANEL_URL, read at
       * run time), for the header's Log in and Sign up, the footer's panel
       * column and the plans' "Start your order". Empty: those links are
       * left out and the plan buttons open Contact.
       */
      panelUrl: '',
    },
  },

  app: {
    head: {
      htmlAttrs: { lang: 'en-GB' },
      meta: [
        { name: 'theme-color', content: '#fdfdfd' },
        { name: 'color-scheme', content: 'light' },
      ],
      link: [
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
        { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
        // The two display weights used above the fold; everything else loads on demand.
        { rel: 'preload', as: 'font', type: 'font/woff2', href: '/fonts/yellix/Yellix-ExtraBold.woff2', crossorigin: 'anonymous' },
        { rel: 'preload', as: 'font', type: 'font/woff2', href: '/fonts/yellix/Yellix-Bold.woff2', crossorigin: 'anonymous' },
      ],
    },
  },

  // ---------------------------------------------------------------------------
  // Rendering: every page is server-rendered per request, so every visitor
  // gets a fresh CSP nonce. HTML-level swr is deliberately not used: the
  // route cache would replay one nonce.
  // ---------------------------------------------------------------------------
  routeRules: {
    '/**': { headers: { 'permissions-policy': permissionsPolicy } },
    '/api/__sitemap__/**': { security: { rateLimiter: false } },
    // Images: many per page, no per-IP limiter. Media-library files likewise
    // (passed through from the console with their own year-long cache).
    '/media/**': { security: { rateLimiter: false } },
    '/_ipx/**': { security: { rateLimiter: false } },
    // The site's one write. POST is allowed here and nowhere else; the body is
    // small and each IP gets five messages per ten minutes.
    '/api/contact': {
      security: {
        allowedMethodsRestricter: { methods: ['POST'] },
        requestSizeLimiter: { maxRequestSizeInBytes: 16_000 },
        rateLimiter: { tokensPerInterval: 5, interval: 600_000 },
      },
    },
    // Pages counting themselves (ADR-026, phase F): a tiny same-origin
    // beacon per page shown, so a generous per-IP allowance.
    '/api/hit': {
      security: {
        allowedMethodsRestricter: { methods: ['POST'] },
        requestSizeLimiter: { maxRequestSizeInBytes: 2_000 },
        rateLimiter: { tokensPerInterval: 120, interval: 60_000 },
        // The XSS validator parses the body before the route and answered a
        // malformed one with 400; the route reads the body itself, keeps only
        // a path it validates, and always answers 204 (AUD-12).
        xssValidator: false,
      },
    },
    // The panel asks the site to drop its content cache after a publish
    // (ADR-026). Server to server, authenticated by a bearer secret.
    '/api/cms/revalidate': {
      security: {
        allowedMethodsRestricter: { methods: ['POST'] },
        requestSizeLimiter: { maxRequestSizeInBytes: 8_000 },
        rateLimiter: false,
      },
    },
    // A draft preview is for staff only and changes with every save. The
    // console's editor shows it in a frame, so the panel (and only the panel)
    // may embed it; every other page keeps `frame-ancestors 'none'`.
    '/preview/**': {
      headers: { 'x-robots-tag': 'noindex, nofollow', 'cache-control': 'no-store' },
      security: { headers: { contentSecurityPolicy: { 'frame-ancestors': panelOrigins }, xFrameOptions: false } },
    },
    '/fonts/**': { headers: { 'cache-control': 'public, max-age=31536000, immutable' } },
    '/brand/**': { headers: { 'cache-control': 'public, max-age=604800' } },
    '/icons/**': { headers: { 'cache-control': 'public, max-age=604800' } },
    // Requested on every visit (tab icon, home-screen icon, link previews)
    // and served with no cache header until now.
    '/favicon.svg': { headers: { 'cache-control': 'public, max-age=604800' } },
    '/favicon.ico': { headers: { 'cache-control': 'public, max-age=604800' } },
    '/apple-touch-icon.png': { headers: { 'cache-control': 'public, max-age=604800' } },
    '/og-default.png': { headers: { 'cache-control': 'public, max-age=86400' } },
  },

  // RFC 9116 contact file; Nitro does not scan a `.well-known` folder.
  serverHandlers: [
    { route: '/.well-known/security.txt', method: 'get', handler: '~~/server/handlers/security-txt.ts' },
  ],

  nitro: {
    compressPublicAssets: { gzip: true, brotli: true },
    // The last good answer from the panel, per document, so an outage serves
    // the last published words rather than falling back to the code (ADR-026).
    storage: {
      cms: { driver: 'fs', base: './.data/cms' },
    },
    // Visit totals go to the console once a minute (ADR-026, phase F).
    // asyncContext lets the platform log find the request being served
    // (server/plugins/00.logging.ts); old log files are pruned daily.
    experimental: { tasks: true, asyncContext: true },
    scheduledTasks: { '* * * * *': ['visits:flush'], '43 3 * * *': ['logs:prune'] },
  },

  // ---------------------------------------------------------------------------
  // SEO
  // ---------------------------------------------------------------------------
  site: {
    url: siteUrl,
    name: company.name,
    description: seoDefaults.description,
    defaultLocale: 'en-GB',
  },

  // The Organization identity is defined in app.vue from `data/site.ts`.

  // The service-worker based skew protection is for apps with many concurrent
  // deploys; a prerendered marketing site gains nothing from it, and its worker
  // registration logs an error under the strict COEP header.
  skewProtection: { enabled: false },
  // The browser-side XSL stylesheet is an inline resource the strict CSP would block.
  // Every address comes from one server source, not from the router, so the
  // dynamic pages list only the studies and articles that are written.
  sitemap: { xsl: false, sources: ['/api/__sitemap__/urls'], excludeAppSources: true },
  // The APIs are not pages.
  robots: { disallow: ['/api/'] },

  // TODO(seo): turn the link checker on once the remaining pages exist; it
  // would otherwise report every not-yet-built internal link as broken.
  linkChecker: { enabled: false },
  // nuxt-ai-ready (llms.txt, markdown for agents) stays off: it needs the
  // native `@mdream/rust-win32-x64-msvc@2.0.3` binding, which the npm mirror in
  // `.npmrc` has not synced, so a Windows build fails with it on. /llms.txt is
  // written by server/routes/llms.txt.ts instead.
  aiReady: { enabled: false },
  // TODO(seo): per-page OG images (nuxt-og-image) for articles and case
  // studies; until then pages without artwork reference one static image.
  ogImage: { enabled: false },

  image: {
    quality: 80,
    format: ['avif', 'webp'],
  },

  // ---------------------------------------------------------------------------
  // Security
  // ---------------------------------------------------------------------------
  security: {
    // `strict` starts from the OWASP-style preset: default-src 'none', nonce /
    // hash based scripts and styles, COEP require-corp, 1-year preloadable HSTS.
    strict: true,
    // nuxt-security's default in production: 150 requests per 5 minutes per
    // address. A dev server answers the API suites, a site crawl and the
    // browser sweep from one address, which ran into it and failed for that
    // reason alone; it allows far more there. The route limits on
    // /api/contact and /api/hit apply in both.
    rateLimiter: { tokensPerInterval: process.env.NODE_ENV === 'production' ? 150 : 5000, interval: 300_000 },
    headers: {
      contentSecurityPolicy: {
        'frame-ancestors': ['\'none\''],
      },
      xFrameOptions: 'DENY',
      referrerPolicy: 'strict-origin-when-cross-origin',
      // Emitted by hand below: the strict preset includes `web-share`, which
      // browsers log as an unrecognised feature on every page load.
      permissionsPolicy: false,
    },
    // Pages and static files only; /api/contact and /api/hit open POST in their route rules.
    allowedMethodsRestricter: { methods: ['GET', 'HEAD'] },
    // No cross-origin API is exposed, so no CORS headers are emitted.
    corsHandler: false,
  },
})
