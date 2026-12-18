import { createError, setResponseHeader } from 'h3'
import { company } from '../../app/data/site'
import { fetchSettings } from '../utils/cms'

/**
 * /.well-known/security.txt (RFC 9116): where to report a security problem
 * with the site. The contact is the company email the site already
 * publishes (Site settings over `data/site.ts`); with none there is no file.
 * `Expires` is required and must be under a year ahead, so it is written
 * per request, 180 days out. Registered in nuxt.config `serverHandlers`
 * because Nitro does not scan a `.well-known` folder under server/routes.
 */
export default defineEventHandler(async (event) => {
  const settings = await fetchSettings()
  const email = settings?.email?.trim() || company.email
  if (!email) {
    throw createError({ statusCode: 404, message: 'Not found' })
  }
  const base = getSiteConfig(event).url.replace(/\/$/, '')
  const expires = new Date(Date.now() + 180 * 24 * 60 * 60 * 1000)
  expires.setUTCHours(0, 0, 0, 0)
  setResponseHeader(event, 'content-type', 'text/plain; charset=utf-8')
  setResponseHeader(event, 'cache-control', 'public, max-age=86400')
  return [
    `Contact: mailto:${email}`,
    `Expires: ${expires.toISOString()}`,
    'Preferred-Languages: en',
    `Canonical: ${base}/.well-known/security.txt`,
    '',
  ].join('\n')
})
