import Header from '@/components/Header'
import Footer from '@/components/Footer'
import BLOG from '@/blog.config'
import Head from 'next/head'
import PropTypes from 'prop-types'

function toIsoDate (value) {
  if (!value) return undefined
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString()
}

const Container = ({ children, layout, fullWidth, noindex = false, ...customMeta }) => {
  const origin = BLOG.link.replace(/\/+$/, '')
  const basePath = BLOG.path ? `/${BLOG.path.replace(/^\/+|\/+$/g, '')}` : ''
  const baseUrl = `${origin}${basePath}`

  const meta = {
    title: BLOG.title,
    description: BLOG.description,
    type: 'website',
    ...customMeta
  }

  const normalizedSlug = meta.slug ? meta.slug.replace(/^\/+/, '') : ''
  const canonicalUrl = normalizedSlug ? `${baseUrl}/${normalizedSlug}` : `${baseUrl}/`
  const description = meta.description || BLOG.description
  const ogTitle = meta.headline || meta.title
  const ogBase = (BLOG.ogImageGenerateURL || '').replace(/\/+$/, '')
  const ogImage = ogBase
    ? `${ogBase}/${encodeURIComponent(ogTitle)}.png?theme=dark&md=1&fontSize=125px&images=https%3A%2F%2Fnobelium.vercel.app%2Flogo-for-dark-bg.svg`
    : undefined
  const publishedIso = toIsoDate(meta.date || meta.createdTime)
  const keywords = Array.from(
    new Set([
      ...(Array.isArray(meta.tags) ? meta.tags : []),
      ...(Array.isArray(BLOG.seo?.keywords) ? BLOG.seo.keywords : [])
    ])
  )

  const jsonLd = meta.type === 'article'
    ? [
        {
          '@context': 'https://schema.org',
          '@type': 'BlogPosting',
          headline: ogTitle,
          description,
          url: canonicalUrl,
          mainEntityOfPage: {
            '@type': 'WebPage',
            '@id': canonicalUrl
          },
          ...(ogImage && { image: ogImage }),
          ...(publishedIso && { datePublished: publishedIso }),
          inLanguage: BLOG.lang,
          ...(Array.isArray(meta.tags) && meta.tags.length > 0 && {
            keywords: meta.tags.join(', ')
          }),
          author: {
            '@type': 'Person',
            name: BLOG.author,
            url: BLOG.socialLink || `${baseUrl}/`
          },
          publisher: {
            '@type': 'Person',
            name: BLOG.author,
            url: `${baseUrl}/`
          }
        },
        {
          '@context': 'https://schema.org',
          '@type': 'BreadcrumbList',
          itemListElement: [
            {
              '@type': 'ListItem',
              position: 1,
              name: BLOG.title,
              item: `${baseUrl}/`
            },
            {
              '@type': 'ListItem',
              position: 2,
              name: ogTitle,
              item: canonicalUrl
            }
          ]
        }
      ]
    : [
        {
          '@context': 'https://schema.org',
          '@type': 'WebSite',
          name: BLOG.title,
          description: BLOG.description,
          url: `${baseUrl}/`,
          inLanguage: BLOG.lang,
          author: {
            '@type': 'Person',
            name: BLOG.author,
            url: BLOG.socialLink || `${baseUrl}/`
          },
          potentialAction: {
            '@type': 'SearchAction',
            target: `${baseUrl}/search`,
            'query-input': 'required name=search_term_string'
          }
        }
      ]

  return (
    <div>
      <Head>
        <title>{meta.title}</title>
        <link rel="canonical" href={canonicalUrl} />
        <meta
          name="robots"
          content={noindex ? 'noindex, follow' : 'index, follow, max-image-preview:large'}
        />
        <meta charSet="UTF-8" />
        {BLOG.seo.googleSiteVerification && (
          <meta
            name="google-site-verification"
            content={BLOG.seo.googleSiteVerification}
          />
        )}
        {keywords.length > 0 && (
          <meta name="keywords" content={keywords.join(', ')} />
        )}
        <meta name="description" content={description} />
        <meta property="og:site_name" content={BLOG.title} />
        <meta property="og:locale" content={BLOG.lang} />
        <meta property="og:title" content={ogTitle} />
        <meta property="og:description" content={description} />
        <meta property="og:url" content={canonicalUrl} />
        {ogImage && <meta property="og:image" content={ogImage} />}
        <meta property="og:type" content={meta.type} />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:description" content={description} />
        <meta name="twitter:title" content={ogTitle} />
        {ogImage && <meta name="twitter:image" content={ogImage} />}
        {meta.type === 'article' && (
          <>
            {publishedIso && (
              <meta
                property="article:published_time"
                content={publishedIso}
              />
            )}
            <meta property="article:author" content={BLOG.author} />
            {Array.isArray(meta.tags) &&
              meta.tags.map(tag => (
                <meta key={tag} property="article:tag" content={tag} />
              ))}
          </>
        )}
        {jsonLd.map((schema, idx) => (
          <script
            key={idx}
            type="application/ld+json"
            dangerouslySetInnerHTML={{ __html: JSON.stringify(schema) }}
          />
        ))}
      </Head>
      <div
        className={`wrapper ${
          BLOG.font === 'serif' ? 'font-serif' : 'font-sans'
        }`}
      >
        <Header fullWidth={fullWidth} />
        <main
          className={`m-auto flex-grow w-full transition-all ${
            !fullWidth ? 'max-w-2xl px-4' : 'px-4 md:px-24'
          }`}
        >
          {children}
        </main>
        <Footer fullWidth={fullWidth} />
      </div>
    </div>
  )
}

Container.propTypes = {
  children: PropTypes.node,
  noindex: PropTypes.bool
}

export default Container
