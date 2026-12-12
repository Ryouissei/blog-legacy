import { constantTimeEqual, getCommentsContext } from '@/lib/comments'

function extractBearerToken (req) {
  const auth = req.headers.authorization || ''
  if (!auth.startsWith('Bearer ')) return ''
  return auth.slice(7).trim()
}

export default async function handler (req, res) {
  res.setHeader('Cache-Control', 'no-store')

  let cfContext
  try {
    cfContext = await getCommentsContext()
  } catch {
    return res.status(503).json({ error: '评论服务暂不可用' })
  }

  const { env } = cfContext
  const db = env?.COMMENTS_DB
  const adminSecret = env?.COMMENT_ADMIN_SECRET

  if (!db || !adminSecret) {
    return res.status(503).json({ error: '尚未配置评论数据库或 COMMENT_ADMIN_SECRET' })
  }

  const token = extractBearerToken(req)
  const authorized = await constantTimeEqual(token, adminSecret)
  if (!authorized) {
    return res.status(401).json({ error: '管理员密码错误' })
  }

  if (req.method === 'GET') {
    const statusFilter = req.query.status
    let stmt
    if (statusFilter === 'pending' || statusFilter === 'approved') {
      stmt = db
        .prepare(
          `SELECT id, slug, page_title, parent_id, author, email, website, content, status, created_at
           FROM comments
           WHERE status = ?
           ORDER BY created_at DESC
           LIMIT 200`
        )
        .bind(statusFilter)
    } else {
      stmt = db.prepare(
        `SELECT id, slug, page_title, parent_id, author, email, website, content, status, created_at
         FROM comments
         ORDER BY CASE WHEN status = 'pending' THEN 0 ELSE 1 END, created_at DESC
         LIMIT 200`
      )
    }

    const { results } = await stmt.all()
    return res.status(200).json({ comments: results || [] })
  }

  if (req.method === 'POST') {
    const body = typeof req.body === 'string'
      ? (() => { try { return JSON.parse(req.body) } catch { return {} } })()
      : (req.body || {})
    const { id, action } = body

    if (!id || typeof id !== 'string') {
      return res.status(400).json({ error: '缺少评论 ID' })
    }

    if (action === 'approve') {
      await db.prepare("UPDATE comments SET status = 'approved' WHERE id = ?").bind(id).run()
      return res.status(200).json({ ok: true, id, status: 'approved' })
    }
    if (action === 'pending') {
      await db.prepare("UPDATE comments SET status = 'pending' WHERE id = ?").bind(id).run()
      return res.status(200).json({ ok: true, id, status: 'pending' })
    }
    if (action === 'delete') {
      await db.prepare('DELETE FROM comments WHERE id = ? OR parent_id = ?').bind(id, id).run()
      return res.status(200).json({ ok: true, id, deleted: true })
    }

    return res.status(400).json({ error: '不支持的操作' })
  }

  res.setHeader('Allow', 'GET, POST')
  return res.status(405).json({ error: 'Method Not Allowed' })
}
