import BLOG from '@/blog.config'
import {
  escapeHtml,
  getCommentsContext,
  verifyModerationToken
} from '@/lib/comments'

function renderHtmlPage ({ title, body }) {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex, nofollow" />
  <title>${escapeHtml(title)} - ${escapeHtml(BLOG.title)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #FDFDF3; color: #111827; margin: 0; padding: 32px 16px; }
    .card { max-width: 560px; margin: 0 auto; background: #ffffff; border: 1px solid #e5e7eb; border-radius: 12px; padding: 24px; box-shadow: 0 2px 8px rgba(0,0,0,0.04); }
    h1 { font-size: 20px; margin: 0 0 12px; }
    .meta { font-size: 13px; color: #6b7280; margin: 4px 0; }
    .content { margin: 16px 0; padding: 14px 16px; background: #f9fafb; border-left: 3px solid #111827; border-radius: 4px; white-space: pre-wrap; word-break: break-word; line-height: 1.6; }
    .actions { display: flex; gap: 10px; margin-top: 20px; flex-wrap: wrap; }
    button, a.btn { display: inline-block; padding: 10px 18px; border-radius: 6px; font-size: 14px; font-weight: 500; cursor: pointer; text-decoration: none; border: 0; }
    .approve { background: #111827; color: #ffffff; }
    .delete { background: #dc2626; color: #ffffff; }
    .secondary { background: #f3f4f6; color: #111827; }
  </style>
</head>
<body>
  <div class="card">${body}</div>
</body>
</html>`
}

export default async function handler (req, res) {
  let cfContext
  try {
    cfContext = await getCommentsContext()
  } catch {
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    return res.status(503).send(renderHtmlPage({ title: '服务不可用', body: '<h1>评论服务暂不可用</h1>' }))
  }

  const { env } = cfContext
  const db = env?.COMMENTS_DB
  const adminSecret = env?.COMMENT_ADMIN_SECRET
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')

  if (!db || !adminSecret) {
    return res.status(503).send(
      renderHtmlPage({
        title: '未配置密钥',
        body: '<h1>尚未配置 COMMENT_ADMIN_SECRET</h1><p>请先在 Cloudflare Worker 环境变量中设置 <code>COMMENT_ADMIN_SECRET</code>。</p>'
      })
    )
  }

  const source = req.method === 'POST' ? (req.body || {}) : req.query
  const id = typeof source.id === 'string' ? source.id : ''
  const action = typeof source.action === 'string' ? source.action : ''
  const exp = typeof source.exp === 'string' ? source.exp : String(source.exp || '')
  const sig = typeof source.sig === 'string' ? source.sig : ''

  const valid = await verifyModerationToken({ id, action, exp, sig }, adminSecret)
  if (!valid) {
    return res.status(403).send(
      renderHtmlPage({
        title: '链接无效或已过期',
        body: '<h1>审核链接无效或已过期</h1><p>请前往 <a href="/admin/comments">评论管理页</a> 手动处理。</p>'
      })
    )
  }

  const comment = await db
    .prepare('SELECT id, slug, page_title, author, email, website, content, status, created_at FROM comments WHERE id = ?')
    .bind(id)
    .first()

  if (!comment) {
    return res.status(404).send(
      renderHtmlPage({
        title: '评论不存在',
        body: '<h1>该评论不存在或已被删除</h1><p><a class="btn secondary" href="/admin/comments">前往评论管理页</a></p>'
      })
    )
  }

  const siteOrigin = BLOG.link.replace(/\/+$/, '')
  const articleUrl = `${siteOrigin}/${comment.slug.replace(/^\/+/, '')}`

  // GET renders a confirmation card so email link scanners (e.g. Outlook Safe Links) cannot auto-execute actions
  if (req.method === 'GET') {
    const actionLabel = action === 'approve' ? '确认审核通过' : '确认永久删除'
    const btnClass = action === 'approve' ? 'approve' : 'delete'
    return res.status(200).send(
      renderHtmlPage({
        title: actionLabel,
        body: `
          <h1>${actionLabel}这条评论？</h1>
          <p class="meta">文章：<a href="${escapeHtml(articleUrl)}" target="_blank" rel="noreferrer">${escapeHtml(comment.page_title || comment.slug)}</a></p>
          <p class="meta">评论者：${escapeHtml(comment.author)}（当前状态：${comment.status === 'approved' ? '已通过' : '待审核'}）</p>
          <div class="content">${escapeHtml(comment.content)}</div>
          <form method="POST" action="/api/comments/moderate" class="actions">
            <input type="hidden" name="id" value="${escapeHtml(id)}" />
            <input type="hidden" name="action" value="${escapeHtml(action)}" />
            <input type="hidden" name="exp" value="${escapeHtml(exp)}" />
            <input type="hidden" name="sig" value="${escapeHtml(sig)}" />
            <button type="submit" class="${btnClass}">${actionLabel}</button>
            <a class="btn secondary" href="/admin/comments">前往管理后台</a>
          </form>
        `
      })
    )
  }

  if (req.method === 'POST') {
    if (action === 'approve') {
      await db.prepare("UPDATE comments SET status = 'approved' WHERE id = ?").bind(id).run()
      return res.status(200).send(
        renderHtmlPage({
          title: '已审核通过',
          body: `
            <h1>评论已通过并公开展示</h1>
            <p class="meta">评论者：${escapeHtml(comment.author)}</p>
            <div class="content">${escapeHtml(comment.content)}</div>
            <div class="actions">
              <a class="btn approve" href="${escapeHtml(articleUrl)}">查看文章</a>
              <a class="btn secondary" href="/admin/comments">前往管理后台</a>
            </div>
          `
        })
      )
    }

    await db.prepare('DELETE FROM comments WHERE id = ? OR parent_id = ?').bind(id, id).run()
    return res.status(200).send(
      renderHtmlPage({
        title: '已删除评论',
        body: `
          <h1>评论已永久删除</h1>
          <p class="meta">原评论者：${escapeHtml(comment.author)}</p>
          <div class="actions">
            <a class="btn secondary" href="${escapeHtml(articleUrl)}">返回文章</a>
            <a class="btn secondary" href="/admin/comments">前往管理后台</a>
          </div>
        `
      })
    )
  }

  res.setHeader('Allow', 'GET, POST')
  return res.status(405).send(renderHtmlPage({ title: 'Method Not Allowed', body: '<h1>Method Not Allowed</h1>' }))
}
