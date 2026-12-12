import BLOG from '@/blog.config'
import {
  escapeHtml,
  getCommentsContext,
  verifyModerationToken
} from '@/lib/comments'

function renderHtmlPage ({ title, badge = '评论审核', badgeTone = 'neutral', body }) {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex, nofollow" />
  <title>${escapeHtml(title)} - ${escapeHtml(BLOG.title)}</title>
  <style>
    :root {
      color-scheme: light dark;
      --bg: #FDFDF3;
      --card: #FFFFFF;
      --card-header: #FDFDF7;
      --border: #E7E5DC;
      --quote-bg: #FAF9F3;
      --ink: #1C1917;
      --muted: #78716C;
      --btn-primary-bg: #1C1917;
      --btn-primary-ink: #FDFDF3;
      --btn-primary-hover: #292524;
      --btn-secondary-bg: #F5F4EC;
      --btn-secondary-ink: #44403C;
      --btn-secondary-border: #E7E5DC;
      --btn-secondary-hover: #ECEAE0;
      --shadow: 0 12px 36px rgba(18, 14, 3, 0.06);
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #120E03;
        --card: #1C1914;
        --card-header: #221E18;
        --border: #322C24;
        --quote-bg: #26211A;
        --ink: #F5F5F4;
        --muted: #A8A29E;
        --btn-primary-bg: #F5F5F4;
        --btn-primary-ink: #120E03;
        --btn-primary-hover: #FFFFFF;
        --btn-secondary-bg: #29251E;
        --btn-secondary-ink: #D6D3D1;
        --btn-secondary-border: #3D362C;
        --btn-secondary-hover: #352F26;
        --shadow: none;
      }
    }
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif;
      background: var(--bg);
      color: var(--ink);
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 28px 16px;
    }
    .card {
      width: 100%;
      max-width: 520px;
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 18px;
      overflow: hidden;
      box-shadow: var(--shadow);
    }
    .card-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 16px 24px;
      background: var(--card-header);
      border-bottom: 1px solid var(--border);
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 13px;
      font-weight: 600;
      color: var(--ink);
      text-decoration: none;
    }
    .brand-dot {
      width: 10px;
      height: 10px;
      border-radius: 3px;
      background: #DDDD33;
      border: 1px solid #C8C423;
      flex-shrink: 0;
    }
    .badge {
      display: inline-flex;
      align-items: center;
      padding: 3px 10px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
    }
    .badge.neutral { background: #F5F4EC; color: #57534E; }
    .badge.amber { background: #FEF3C7; color: #92400E; }
    .badge.green { background: #DCFCE7; color: #166534; }
    .badge.red { background: #FEE2E2; color: #991B1B; }
    .card-body { padding: 24px; }
    h1 {
      font-size: 19px;
      line-height: 1.35;
      font-weight: 600;
      margin: 0 0 12px;
      letter-spacing: -0.01em;
    }
    .meta {
      font-size: 13px;
      line-height: 1.6;
      color: var(--muted);
      margin: 4px 0;
    }
    .meta a {
      color: var(--ink);
      text-decoration: underline;
      text-underline-offset: 2px;
    }
    .content {
      margin: 18px 0 22px;
      padding: 15px 17px;
      background: var(--quote-bg);
      border: 1px solid var(--border);
      border-radius: 10px;
      white-space: pre-wrap;
      word-break: break-word;
      font-size: 15px;
      line-height: 1.7;
    }
    .actions {
      display: flex;
      gap: 10px;
      margin-top: 20px;
      flex-wrap: wrap;
      align-items: center;
    }
    button, a.btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 42px;
      padding: 0 20px;
      border-radius: 10px;
      font-size: 14px;
      font-weight: 500;
      cursor: pointer;
      text-decoration: none;
      border: 1px solid transparent;
      transition: background-color 0.15s ease, transform 0.1s ease, opacity 0.15s ease;
    }
    button:active, a.btn:active { transform: scale(0.985); }
    .approve {
      background: var(--btn-primary-bg);
      color: var(--btn-primary-ink);
    }
    .approve:hover { background: var(--btn-primary-hover); }
    .delete {
      background: #DC2626;
      color: #FFFFFF;
    }
    .delete:hover { background: #B91C1C; }
    .secondary {
      background: var(--btn-secondary-bg);
      color: var(--btn-secondary-ink);
      border-color: var(--btn-secondary-border);
    }
    .secondary:hover { background: var(--btn-secondary-hover); }
    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 12px;
      padding: 2px 6px;
      border-radius: 6px;
      background: var(--quote-bg);
      border: 1px solid var(--border);
    }
  </style>
</head>
<body>
  <main class="card">
    <div class="card-header">
      <a class="brand" href="${escapeHtml(BLOG.link)}">
        <span class="brand-dot" aria-hidden="true"></span>
        <span>${escapeHtml(BLOG.title)}</span>
      </a>
      <span class="badge ${escapeHtml(badgeTone)}">${escapeHtml(badge)}</span>
    </div>
    <div class="card-body">${body}</div>
  </main>
</body>
</html>`
}

export default async function handler (req, res) {
  let cfContext
  try {
    cfContext = await getCommentsContext()
  } catch {
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    return res.status(503).send(
      renderHtmlPage({
        title: '服务不可用',
        badge: '暂不可用',
        badgeTone: 'red',
        body: '<h1>评论服务暂不可用</h1><p class="meta">请稍后刷新重试，或前往后台查看。</p>'
      })
    )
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
        badge: '未配置',
        badgeTone: 'red',
        body: '<h1>尚未配置 COMMENT_ADMIN_SECRET</h1><p class="meta">请先在 Cloudflare Worker 环境变量中设置 <code>COMMENT_ADMIN_SECRET</code>。</p>'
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
        badge: '链接失效',
        badgeTone: 'red',
        body: '<h1>审核链接无效或已过期</h1><p class="meta">请前往评论管理后台验证密码后手动处理。</p><div class="actions"><a class="btn approve" href="/admin/comments">前往管理后台</a></div>'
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
        badge: '已移除',
        badgeTone: 'neutral',
        body: '<h1>该评论不存在或已被删除</h1><p class="meta">可能已在管理后台或其他设备中处理完成。</p><div class="actions"><a class="btn secondary" href="/admin/comments">前往评论管理页</a></div>'
      })
    )
  }

  const siteOrigin = BLOG.link.replace(/\/+$/, '')
  const articleUrl = `${siteOrigin}/${comment.slug.replace(/^\/+/, '')}`

  // GET renders a confirmation card so email link scanners (e.g. Outlook Safe Links) cannot auto-execute actions
  if (req.method === 'GET') {
    const isApprove = action === 'approve'
    const actionLabel = isApprove ? '确认审核通过' : '确认永久删除'
    const btnClass = isApprove ? 'approve' : 'delete'
    return res.status(200).send(
      renderHtmlPage({
        title: actionLabel,
        badge: isApprove ? '待确认通过' : '待确认删除',
        badgeTone: isApprove ? 'amber' : 'red',
        body: `
          <h1>${actionLabel}这条评论？</h1>
          <p class="meta">文章：<a href="${escapeHtml(articleUrl)}" target="_blank" rel="noreferrer">${escapeHtml(comment.page_title || comment.slug)}</a></p>
          <p class="meta">评论者：${escapeHtml(comment.author)} · 当前状态：${comment.status === 'approved' ? '已公开' : '待审核'}</p>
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
          badge: '已公开',
          badgeTone: 'green',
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
        badge: '已删除',
        badgeTone: 'neutral',
        body: `
          <h1>评论已永久删除</h1>
          <p class="meta">原评论者：${escapeHtml(comment.author)}</p>
          <div class="actions">
            <a class="btn approve" href="${escapeHtml(articleUrl)}">返回文章</a>
            <a class="btn secondary" href="/admin/comments">前往管理后台</a>
          </div>
        `
      })
    )
  }

  res.setHeader('Allow', 'GET, POST')
  return res.status(405).send(
    renderHtmlPage({
      title: 'Method Not Allowed',
      badge: '405',
      badgeTone: 'red',
      body: '<h1>Method Not Allowed</h1>'
    })
  )
}
