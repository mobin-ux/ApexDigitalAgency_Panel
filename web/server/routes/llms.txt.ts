import { setResponseHeader } from 'h3'
import { publishedArticles } from '../../app/data/articles'
import { allCaseStudies } from '../../app/data/case-studies'
import { routes } from '../../app/data/routes'
import { services } from '../../app/data/services'
import { company, seoDefaults } from '../../app/data/site'
import { fetchSettings } from '../utils/cms'

/**
 * /llms.txt (llmstxt.org): a plain-text map of the site for AI assistants
 * and answer engines, written from the code catalogue the pages are built
 * on (the services, studies and articles in `app/data`) with the company
 * name and email from Site settings. Only addresses
 * the sitemap lists appear: the fixed pages, the seven services, the case
 * studies with a written story and the published articles.
 *
 * This replaces `nuxt-ai-ready`, which stays off (its native binding is not
 * on the npm mirror; see nuxt.config).
 */
export default defineEventHandler(async (event) => {
  const site = getSiteConfig(event)
  const base = site.url.replace(/\/$/, '')
  const url = (path: string) => `${base}${path}`
  const settings = await fetchSettings()
  const name = settings?.name?.trim() || company.name
  const email = settings?.email?.trim() || company.email

  const lines = [
    `# ${name}`,
    '',
    `> ${seoDefaults.description}`,
    '',
    '## Services',
    '',
    ...services.map(s => `- [${s.name}](${url(routes.service(s.slug))}): ${s.blurb}${s.menuBlurb.includes('£') ? ` ${s.menuBlurb}.` : ''}`),
    '',
    '## Pages',
    '',
    `- [All services](${url(routes.services)}): every service, what it fixes and who it suits`,
    `- [Our work](${url(routes.ourWork)}): case studies with measured results`,
    `- [Insights](${url(routes.insights)}): articles on costs, timelines and choosing an agency`,
    `- [About](${url(routes.about)}): the team and the company`,
    `- [Contact](${url(routes.contact)}): send a message${email ? ` or email ${email}` : ''}`,
  ]

  const studies = allCaseStudies.filter(s => s.story)
  if (studies.length) {
    lines.push('', '## Case studies', '', ...studies.map(s => `- [${s.story!.seo.title}](${url(routes.caseStudy(s.slug))}): ${s.story!.seo.description}`))
  }
  if (publishedArticles.length) {
    lines.push('', '## Articles', '', ...publishedArticles.map(a => `- [${a.title}](${url(routes.article(a.slug))}): ${a.body?.seo.description ?? a.excerpt ?? ''}`))
  }

  setResponseHeader(event, 'content-type', 'text/plain; charset=utf-8')
  setResponseHeader(event, 'cache-control', 'public, max-age=3600')
  return `${lines.join('\n')}\n`
})
