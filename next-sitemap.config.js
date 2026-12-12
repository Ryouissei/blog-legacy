const BLOG = require('./blog.config')

module.exports = {
  siteUrl: BLOG.link.replace(/\/+$/, ''),
  generateRobotsTxt: true,
  exclude: ['/feed', '/search', '/admin', '/admin/*'],
  sitemapSize: 7000,
  robotsTxtOptions: {
    policies: [
      {
        userAgent: '*',
        allow: '/',
        disallow: ['/search', '/admin']
      }
    ]
  }
}
