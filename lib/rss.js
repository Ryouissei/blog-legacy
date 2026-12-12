import { Feed } from 'feed'
import BLOG from '@/blog.config'

export function generateRss (posts) {
  const year = new Date().getFullYear()
  const baseUrl = `${BLOG.link.replace(/\/+$/, '')}${BLOG.path ? `/${BLOG.path.replace(/^\/+|\/+$/g, '')}` : ''}`
  const feed = new Feed({
    title: BLOG.title,
    description: BLOG.description,
    id: `${baseUrl}/`,
    link: `${baseUrl}/`,
    language: BLOG.lang,
    favicon: `${baseUrl}/favicon.ico`,
    copyright: `All rights reserved ${year}, ${BLOG.author}`,
    author: {
      name: BLOG.author,
      email: BLOG.email,
      link: `${baseUrl}/`
    }
  })
  posts.forEach(post => {
    feed.addItem({
      title: post.title,
      id: `${baseUrl}/${post.slug}`,
      link: `${baseUrl}/${post.slug}`,
      description: post.summary || '',
      date: new Date(post?.date?.start_date || post.createdTime)
    })
  })
  return feed.rss2()
}
