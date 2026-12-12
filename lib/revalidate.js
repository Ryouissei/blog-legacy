import BLOG from '@/blog.config'
import { clearBlocksCache, clearPostsCache, getAllPosts } from '@/lib/notion'

export function normalizeNotionId (id = '') {
  return String(id || '').replace(/-/g, '').toLowerCase()
}

export async function revalidateBlog ({
  res,
  pageId = '',
  slug = '',
  revalidateRecent = false,
  onlyIfPublished = false
}) {
  clearPostsCache()
  clearBlocksCache(pageId || undefined)

  const pathSet = new Set(['/', '/search'])

  const normalizedSlug = String(slug || '').replace(/^\/+/, '').trim()
  if (normalizedSlug) {
    pathSet.add(`/${normalizedSlug}`)
  }

  let posts = []
  try {
    posts = (await getAllPosts({ includePages: true })) || []
  } catch (err) {
    console.error('Failed to fetch posts during revalidation:', err)
  }

  if (pageId) {
    const targetId = normalizeNotionId(pageId)
    const matched = posts.find(p => normalizeNotionId(p.id) === targetId)

    if (onlyIfPublished && !matched) {
      return {
        skipped: true,
        reason: 'not_published',
        revalidated: [],
        failed: []
      }
    }

    if (matched?.slug) {
      pathSet.add(`/${String(matched.slug).replace(/^\/+/, '')}`)
    }
    if (Array.isArray(matched?.tags)) {
      for (const tag of matched.tags) {
        if (tag) pathSet.add(`/tag/${encodeURIComponent(tag)}`)
      }
    }
  }

  if (revalidateRecent && posts.length > 0) {
    const articlePosts = posts.filter(p => p?.type?.[0] === 'Post' && p.slug)
    for (const post of articlePosts.slice(0, 5)) {
      pathSet.add(`/${String(post.slug).replace(/^\/+/, '')}`)
    }
    if (articlePosts.length > BLOG.postsPerPage) {
      pathSet.add('/page/2')
    }
  }

  const revalidated = []
  const failed = []

  for (const targetPath of pathSet) {
    try {
      await res.revalidate(targetPath)
      revalidated.push(targetPath)
    } catch (err) {
      console.error(`Failed to revalidate ${targetPath}:`, err)
      failed.push(targetPath)
    }
  }

  return { revalidated, failed }
}
