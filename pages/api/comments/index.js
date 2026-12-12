import BLOG from '@/blog.config'
import {
  getClientIp,
  getCommentsContext,
  hashIp,
  sanitizeWebsite,
  sendCommentNotificationEmail,
  verifyTurnstile
} from '@/lib/comments'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000
const RATE_LIMIT_MAX = 3

function getExpectedTurnstileHostnames (env) {
  const configured = (env?.TURNSTILE_HOSTNAMES || '')
    .split(',')
    .map(h => h.trim())
    .filter(Boolean)
  if (configured.length > 0) return new Set(configured)
  try {
    return new Set([new URL(BLOG.link).hostname])
  } catch {
    return new Set()
  }
}

export default async function handler (req, res) {
  let cfContext
  try {
    cfContext = await getCommentsContext()
  } catch {
    return res.status(503).json({ error: '评论服务暂不可用' })
  }

  const { env, ctx } = cfContext
  const db = env?.COMMENTS_DB
  if (!db) {
    return res.status(503).json({ error: '评论数据库未配置' })
  }

  if (req.method === 'GET') {
    const slug = typeof req.query.slug === 'string' ? req.query.slug.trim() : ''
    if (!slug || slug.length > 200) {
      return res.status(400).json({ error: '缺少有效的文章标识' })
    }

    try {
      const { results } = await db
        .prepare(
          `SELECT id, slug, parent_id, author, website, content, created_at
           FROM comments
           WHERE slug = ? AND status = 'approved'
           ORDER BY created_at ASC`
        )
        .bind(slug)
        .all()

      res.setHeader('Cache-Control', 'public, max-age=15, s-maxage=30')
      return res.status(200).json({
        comments: results || [],
        turnstileSiteKey: env.TURNSTILE_SITE_KEY || ''
      })
    } catch (err) {
      console.error('Failed to load comments:', err)
      return res.status(500).json({ error: '读取评论失败' })
    }
  }

  if (req.method === 'POST') {
    const body = typeof req.body === 'string'
      ? (() => { try { return JSON.parse(req.body) } catch { return {} } })()
      : (req.body || {})

    // Layer 1: Honeypot field (hidden from real users)
    if (body.hp_field) {
      return res.status(400).json({ error: '无效提交' })
    }

    // Layer 2: Minimum form interaction time (2 seconds)
    const loadedAt = Number(body.formLoadedAt)
    if (!Number.isFinite(loadedAt) || Date.now() - loadedAt < 2000) {
      return res.status(400).json({ error: '提交过快，请稍后再试' })
    }

    const slug = typeof body.slug === 'string' ? body.slug.trim() : ''
    const pageTitle = typeof body.pageTitle === 'string' ? body.pageTitle.trim().slice(0, 200) : ''
    const author = typeof body.author === 'string' ? body.author.trim() : ''
    const email = typeof body.email === 'string' ? body.email.trim() : ''
    const website = sanitizeWebsite(body.website)
    const content = typeof body.content === 'string' ? body.content.trim() : ''
    let parentId = typeof body.parentId === 'string' && body.parentId.trim()
      ? body.parentId.trim().slice(0, 64)
      : null

    if (!slug || slug.length > 200) {
      return res.status(400).json({ error: '缺少文章标识' })
    }
    if (!author || author.length > 40) {
      return res.status(400).json({ error: '请填写 1~40 字的昵称' })
    }
    if (!content || content.length < 2 || content.length > 2000) {
      return res.status(400).json({ error: '评论内容需为 2~2000 字' })
    }
    if (email && (email.length > 120 || !EMAIL_RE.test(email))) {
      return res.status(400).json({ error: '邮箱格式不正确' })
    }

    const clientIp = getClientIp(req)

    // Layer 3: Cloudflare Turnstile server-side verification
    if (env.TURNSTILE_SECRET || env.TURNSTILE_SITE_KEY) {
      const token = body['cf-turnstile-response'] || body.turnstileToken
      const verification = await verifyTurnstile({
        token,
        secret: env.TURNSTILE_SECRET,
        remoteip: clientIp,
        expectedHostnames: getExpectedTurnstileHostnames(env)
      })
      if (!verification.ok) {
        return res.status(403).json({ error: '人机验证未通过，请刷新验证后重试' })
      }
    }

    try {
      // Layer 4: Per-IP sliding window rate limit in D1
      const ipHash = await hashIp(clientIp, env.COMMENT_ADMIN_SECRET || 'blog-comments')
      const windowStart = Date.now() - RATE_LIMIT_WINDOW_MS
      const rateRow = await db
        .prepare('SELECT COUNT(*) AS cnt FROM comments WHERE ip_hash = ? AND created_at > ?')
        .bind(ipHash, windowStart)
        .first()

      if ((rateRow?.cnt || 0) >= RATE_LIMIT_MAX) {
        return res.status(429).json({ error: '评论过于频繁，请 10 分钟后再试' })
      }

      if (parentId) {
        const parentRow = await db
          .prepare("SELECT id FROM comments WHERE id = ? AND slug = ? AND status = 'approved'")
          .bind(parentId, slug)
          .first()
        if (!parentRow) {
          parentId = null
        }
      }

      const comment = {
        id: crypto.randomUUID(),
        slug,
        page_title: pageTitle,
        parent_id: parentId,
        author,
        email: email || null,
        website: website || null,
        content,
        status: 'pending',
        ip_hash: ipHash,
        created_at: Date.now()
      }

      await db
        .prepare(
          `INSERT INTO comments
            (id, slug, page_title, parent_id, author, email, website, content, status, ip_hash, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          comment.id,
          comment.slug,
          comment.page_title,
          comment.parent_id,
          comment.author,
          comment.email,
          comment.website,
          comment.content,
          comment.status,
          comment.ip_hash,
          comment.created_at
        )
        .run()

      if (ctx?.waitUntil) {
        ctx.waitUntil(sendCommentNotificationEmail({ env, comment }))
      } else {
        await sendCommentNotificationEmail({ env, comment })
      }

      return res.status(201).json({
        ok: true,
        id: comment.id,
        status: 'pending',
        message: '评论已提交，审核通过后会显示在页面上。'
      })
    } catch (err) {
      console.error('Failed to save comment:', err)
      return res.status(500).json({ error: '保存评论失败，请稍后重试' })
    }
  }

  res.setHeader('Allow', 'GET, POST')
  return res.status(405).json({ error: 'Method Not Allowed' })
}
