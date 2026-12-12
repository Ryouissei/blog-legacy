import BLOG from '@/blog.config'
import { constantTimeEqual, escapeHtml, getCommentsContext } from '@/lib/comments'
import { getBlogDataSourceId } from '@/lib/notion'
import { normalizeNotionId, revalidateBlog } from '@/lib/revalidate'

export const config = {
  api: {
    bodyParser: false
  }
}

const MAX_BODY_BYTES = 256 * 1024
const SUPPORTED_EVENTS = new Set([
  'page.created',
  'page.properties_updated',
  'page.content_updated',
  'page.deleted',
  'page.moved',
  'page.undeleted'
])

const encoder = new TextEncoder()

async function readRawBody (req) {
  if (typeof req.body === 'string') return req.body
  if (Buffer.isBuffer(req.body)) return req.body.toString('utf8')

  const chunks = []
  let totalBytes = 0
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    totalBytes += buf.length
    if (totalBytes > MAX_BODY_BYTES) {
      throw new Error('Payload too large')
    }
    chunks.push(buf)
  }
  return Buffer.concat(chunks).toString('utf8')
}

async function verifyNotionSignature (rawBody, signatureHeader, secret) {
  if (typeof signatureHeader !== 'string' || !signatureHeader.startsWith('sha256=') || !secret) {
    return false
  }
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  )
  const mac = await crypto.subtle.sign('HMAC', key, encoder.encode(rawBody))
  const expectedHex = Array.from(new Uint8Array(mac))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('')
  return constantTimeEqual(signatureHeader, `sha256=${expectedHex}`)
}

async function sendVerificationTokenEmail (env, token) {
  if (!env?.EMAIL || typeof env.EMAIL.send !== 'function') return false
  const siteOrigin = BLOG.link.replace(/\/+$/, '')
  const notifyTo = env.COMMENT_NOTIFY_EMAIL || BLOG.email
  const fromEmail = env.COMMENT_FROM_EMAIL || `comments@${new URL(siteOrigin).hostname.replace(/^blog\./, '')}`

  const text = [
    'Notion Webhook 验证密钥（verification_token）：',
    '',
    token,
    '',
    '操作步骤：',
    '1. 将上方 token 粘贴回 Notion Webhook 弹窗并点击 Verify subscription。',
    '2. 在 Cloudflare Worker 环境变量中添加 NOTION_WEBHOOK_SECRET（Secret），值为同一个 token。'
  ].join('\n')

  const html = `
<!DOCTYPE html>
<html lang="zh-CN">
<body style="margin:0;padding:28px 16px;background:#F7F6EE;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#1C1917;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:540px;margin:0 auto;background:#FFFFFF;border:1px solid #E7E5DC;border-radius:16px;overflow:hidden;">
    <tr>
      <td style="padding:18px 24px;background:#FDFDF7;border-bottom:1px solid #F0EEE6;font-size:13px;font-weight:600;">
        ${escapeHtml(BLOG.title)} · Notion Webhook 验证
      </td>
    </tr>
    <tr>
      <td style="padding:24px;">
        <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#44403C;">
          收到 Notion 发来的 Webhook 验证密钥，请复制下方内容：
        </p>
        <div style="margin:0 0 18px;padding:14px 16px;background:#FAF9F3;border:1px solid #ECEAE0;border-radius:10px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;word-break:break-all;color:#1C1917;">
          ${escapeHtml(token)}
        </div>
        <ol style="margin:0;padding-left:18px;font-size:13px;line-height:1.8;color:#57534E;">
          <li>把上面这串 <code>secret_...</code> 贴回 Notion 弹窗并点击 <strong>Verify subscription</strong>。</li>
          <li>在 Cloudflare Worker 环境变量中新增 Secret：<code>NOTION_WEBHOOK_SECRET</code>，值填同一串 token。</li>
        </ol>
      </td>
    </tr>
  </table>
</body>
</html>
  `.trim()

  await env.EMAIL.send({
    from: { email: fromEmail, name: `${BLOG.title} Webhook 通知` },
    to: notifyTo,
    subject: `[Notion Webhook] 验证密钥已收到`,
    html,
    text
  })
  return true
}

export default async function handler (req, res) {
  res.setHeader('Cache-Control', 'no-store')

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return res.status(405).json({ error: 'Method Not Allowed' })
  }

  let env = {}
  try {
    const cfContext = await getCommentsContext()
    env = cfContext?.env || {}
  } catch {
    env = process.env || {}
  }

  let rawBody = ''
  try {
    rawBody = await readRawBody(req)
  } catch {
    return res.status(413).json({ error: 'Payload too large' })
  }

  let payload
  try {
    payload = JSON.parse(rawBody || '{}')
  } catch {
    return res.status(400).json({ error: 'Invalid JSON payload' })
  }

  const webhookSecret = env?.NOTION_WEBHOOK_SECRET || process.env.NOTION_WEBHOOK_SECRET || ''

  // One-time verification handshake from Notion when creating or resending a subscription
  if (typeof payload?.verification_token === 'string' && payload.verification_token.trim()) {
    if (webhookSecret) {
      return res.status(200).json({ ok: true, ignored: true })
    }
    try {
      const emailed = await sendVerificationTokenEmail(env, payload.verification_token.trim())
      console.log('Notion webhook verification token received; emailed:', emailed)
    } catch (err) {
      console.error('Failed to email Notion verification token:', err)
    }
    return res.status(200).json({ ok: true, verificationReceived: true })
  }

  if (!webhookSecret) {
    return res.status(503).json({ error: 'NOTION_WEBHOOK_SECRET is not configured' })
  }

  const signature = req.headers['x-notion-signature']
  const verified = await verifyNotionSignature(rawBody, signature, webhookSecret)
  if (!verified) {
    return res.status(401).json({ error: 'Invalid Notion signature' })
  }

  const eventType = typeof payload?.type === 'string' ? payload.type : ''
  if (!SUPPORTED_EVENTS.has(eventType)) {
    return res.status(200).json({ ok: true, ignored: true, event: eventType })
  }

  // Only process events belonging to the blog's Notion database (NOTION_PAGE_ID)
  const allowedParentIds = new Set(
    [
      env?.NOTION_PAGE_ID,
      process.env.NOTION_PAGE_ID,
      BLOG.notionPageId,
      env?.NOTION_DATA_SOURCE_ID,
      process.env.NOTION_DATA_SOURCE_ID,
      BLOG.notionDataSourceId
    ]
      .filter(Boolean)
      .map(normalizeNotionId)
  )

  const parent = payload?.data?.parent
  if (parent && allowedParentIds.size > 0) {
    const candidateIds = [
      parent.id,
      parent.database_id,
      parent.data_source_id
    ]
      .filter(Boolean)
      .map(normalizeNotionId)

    let belongsToBlogDb = candidateIds.some(id => allowedParentIds.has(id))

    if (!belongsToBlogDb && parent.type === 'data_source' && candidateIds.length > 0) {
      try {
        const resolvedDataSourceId = await getBlogDataSourceId()
        if (resolvedDataSourceId) {
          const normalizedDs = normalizeNotionId(resolvedDataSourceId)
          allowedParentIds.add(normalizedDs)
          belongsToBlogDb = candidateIds.includes(normalizedDs)
        }
      } catch (err) {
        console.error('Failed to resolve blog data_source_id:', err)
      }
    }

    if (!belongsToBlogDb) {
      return res.status(200).json({
        ok: true,
        ignored: true,
        reason: 'other_database',
        event: eventType
      })
    }
  }

  const pageId = payload?.entity?.type === 'page' ? payload?.entity?.id : ''
  // Skip KV writes when editing body text of an unpublished draft (or a page outside the blog DB when parent is omitted)
  const onlyIfPublished = eventType === 'page.content_updated' || !parent
  const result = await revalidateBlog({
    res,
    pageId,
    revalidateRecent: !pageId,
    onlyIfPublished
  })
  return res.status(200).json({
    ok: true,
    event: eventType,
    ...result
  })
}
