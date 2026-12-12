import BLOG from '@/blog.config'
import { getCloudflareContext } from '@opennextjs/cloudflare'

const encoder = new TextEncoder()

export async function getCommentsContext () {
  return getCloudflareContext({ async: true })
}

export function escapeHtml (str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function sanitizeWebsite (raw) {
  if (!raw || typeof raw !== 'string') return ''
  const trimmed = raw.trim()
  if (!trimmed) return ''
  try {
    const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
    const parsed = new URL(withProtocol)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return ''
    return parsed.href.slice(0, 200)
  } catch {
    return ''
  }
}

export function getClientIp (req) {
  const cfIp = req.headers['cf-connecting-ip']
  if (typeof cfIp === 'string' && cfIp.trim()) return cfIp.trim()
  const xff = req.headers['x-forwarded-for']
  if (typeof xff === 'string' && xff.trim()) return xff.split(',')[0].trim()
  return req.socket?.remoteAddress || 'unknown'
}

function toBase64Url (bytes) {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url (str) {
  const normalized = str.replace(/-/g, '+').replace(/_/g, '/')
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4)
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

async function importHmacKey (secret) {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  )
}

export async function hashIp (ip, salt = '') {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    encoder.encode(`${salt}:${ip}`)
  )
  return Array.from(new Uint8Array(digest))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('')
}

export async function constantTimeEqual (a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false
  const key = await importHmacKey('comment-secret-compare')
  const macA = await crypto.subtle.sign('HMAC', key, encoder.encode(a))
  return crypto.subtle.verify('HMAC', key, macA, encoder.encode(b))
}

export async function signModerationToken ({ id, action, exp }, secret) {
  const key = await importHmacKey(secret)
  const payload = `${id}:${action}:${exp}`
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(payload))
  return toBase64Url(new Uint8Array(sig))
}

export async function verifyModerationToken ({ id, action, exp, sig }, secret) {
  if (!secret || !id || !action || !exp || !sig) return false
  if (action !== 'approve' && action !== 'delete') return false
  const expNum = Number(exp)
  if (!Number.isFinite(expNum) || Date.now() > expNum) return false

  try {
    const key = await importHmacKey(secret)
    const payload = `${id}:${action}:${exp}`
    const sigBytes = fromBase64Url(sig)
    return crypto.subtle.verify('HMAC', key, sigBytes, encoder.encode(payload))
  } catch {
    return false
  }
}

export async function verifyTurnstile ({ token, secret, remoteip, expectedHostnames }) {
  if (typeof token !== 'string' || token.length === 0 || token.length > 2048) {
    return { ok: false, reason: 'missing_token' }
  }
  if (!secret || expectedHostnames.size === 0) {
    return { ok: false, reason: 'misconfigured' }
  }

  try {
    const body = new URLSearchParams({
      secret,
      response: token,
      ...(remoteip && remoteip !== 'unknown' ? { remoteip } : {})
    })
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      signal: AbortSignal.timeout(10000),
      body
    })
    if (!res.ok) return { ok: false, reason: `http_${res.status}` }
    const result = await res.json()
    if (
      result.success !== true ||
      result.action !== 'comment' ||
      !expectedHostnames.has(result.hostname)
    ) {
      return { ok: false, reason: 'invalid_verification' }
    }
    return { ok: true }
  } catch {
    return { ok: false, reason: 'network_error' }
  }
}

export async function sendCommentNotificationEmail ({ env, comment }) {
  if (!env?.EMAIL || typeof env.EMAIL.send !== 'function') return

  const siteOrigin = BLOG.link.replace(/\/+$/, '')
  const notifyTo = env.COMMENT_NOTIFY_EMAIL || BLOG.email
  const fromEmail = env.COMMENT_FROM_EMAIL || `comments@${new URL(siteOrigin).hostname.replace(/^blog\./, '')}`
  const adminSecret = env.COMMENT_ADMIN_SECRET
  const pageUrl = `${siteOrigin}/${comment.slug.replace(/^\/+/, '')}`
  const pageTitle = comment.page_title || comment.slug

  let approveUrl = `${siteOrigin}/admin/comments`
  let deleteUrl = `${siteOrigin}/admin/comments`

  if (adminSecret) {
    const exp = Date.now() + 30 * 24 * 60 * 60 * 1000
    const [approveSig, deleteSig] = await Promise.all([
      signModerationToken({ id: comment.id, action: 'approve', exp }, adminSecret),
      signModerationToken({ id: comment.id, action: 'delete', exp }, adminSecret)
    ])
    approveUrl = `${siteOrigin}/api/comments/moderate?id=${encodeURIComponent(comment.id)}&action=approve&exp=${exp}&sig=${encodeURIComponent(approveSig)}`
    deleteUrl = `${siteOrigin}/api/comments/moderate?id=${encodeURIComponent(comment.id)}&action=delete&exp=${exp}&sig=${encodeURIComponent(deleteSig)}`
  }

  const safeTitle = escapeHtml(pageTitle)
  const safeAuthor = escapeHtml(comment.author)
  const safeEmail = escapeHtml(comment.email || '未填写')
  const safeWebsite = escapeHtml(comment.website || '未填写')
  const safeWebsiteUrl = comment.website ? escapeHtml(comment.website) : ''
  const safeContent = escapeHtml(comment.content).replace(/\n/g, '<br/>')
  const adminUrl = `${siteOrigin}/admin/comments`

  const subject = `[新评论待审核] ${pageTitle}`
  const text = [
    `文章：${pageTitle}`,
    `链接：${pageUrl}`,
    `评论者：${comment.author}`,
    `邮箱：${comment.email || '未填写'}`,
    `网站：${comment.website || '未填写'}`,
    '',
    '评论内容：',
    comment.content,
    '',
    `审核通过：${approveUrl}`,
    `删除评论：${deleteUrl}`,
    `评论管理后台：${adminUrl}`
  ].join('\n')

  const html = `
<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
</head>
<body style="margin: 0; padding: 0; background-color: #F7F6EE; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', sans-serif; color: #1C1917;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #F7F6EE; padding: 32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width: 560px; background-color: #FFFFFF; border: 1px solid #E7E5DC; border-radius: 16px; overflow: hidden;">
          <!-- Header -->
          <tr>
            <td style="padding: 18px 26px; background-color: #FDFDF7; border-bottom: 1px solid #F0EEE6;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td align="left" valign="middle">
                    <span style="display: inline-block; width: 10px; height: 10px; border-radius: 3px; background-color: #DDDD33; border: 1px solid #C8C423; vertical-align: middle; margin-right: 8px;"></span>
                    <span style="font-size: 13px; font-weight: 600; color: #1C1917; vertical-align: middle;">${escapeHtml(BLOG.title)}</span>
                  </td>
                  <td align="right" valign="middle">
                    <span style="display: inline-block; padding: 3px 10px; border-radius: 999px; background-color: #FEF3C7; color: #92400E; font-size: 12px; font-weight: 600;">待审核</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="padding: 24px 26px 26px;">
              <p style="margin: 0 0 6px; font-size: 12px; color: #78716C; letter-spacing: 0.02em;">收到一条新留言</p>
              <h1 style="margin: 0 0 18px; font-size: 18px; line-height: 1.4; font-weight: 600; color: #1C1917;">
                <a href="${escapeHtml(pageUrl)}" style="color: #1C1917; text-decoration: none;">${safeTitle}</a>
              </h1>

              <!-- Meta Table -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom: 18px; font-size: 13px; line-height: 1.6;">
                <tr>
                  <td width="64" valign="top" style="padding: 3px 0; color: #78716C;">评论者</td>
                  <td valign="top" style="padding: 3px 0; color: #1C1917; font-weight: 600;">${safeAuthor}</td>
                </tr>
                <tr>
                  <td width="64" valign="top" style="padding: 3px 0; color: #78716C;">邮箱</td>
                  <td valign="top" style="padding: 3px 0; color: #44403C;">${safeEmail}</td>
                </tr>
                <tr>
                  <td width="64" valign="top" style="padding: 3px 0; color: #78716C;">网站</td>
                  <td valign="top" style="padding: 3px 0; color: #44403C;">${safeWebsiteUrl ? `<a href="${safeWebsiteUrl}" style="color: #44403C; text-decoration: underline;">${safeWebsite}</a>` : safeWebsite}</td>
                </tr>
              </table>

              <!-- Comment Quote -->
              <div style="margin: 0 0 24px; padding: 16px 18px; background-color: #FAF9F3; border: 1px solid #ECEAE0; border-radius: 10px; font-size: 15px; line-height: 1.7; color: #292524; word-break: break-word;">
                ${safeContent}
              </div>

              <!-- Action Buttons -->
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td style="padding-right: 10px;">
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                      <tr>
                        <td align="center" bgcolor="#1C1917" style="border-radius: 10px;">
                          <a href="${escapeHtml(approveUrl)}" target="_blank" style="display: inline-block; padding: 11px 22px; font-size: 14px; font-weight: 600; color: #FDFDF3; text-decoration: none; border-radius: 10px;">&#10003;&nbsp; 审核通过</a>
                        </td>
                      </tr>
                    </table>
                  </td>
                  <td style="padding-right: 12px;">
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                      <tr>
                        <td align="center" bgcolor="#FEF2F2" style="border-radius: 10px; border: 1px solid #FECACA;">
                          <a href="${escapeHtml(deleteUrl)}" target="_blank" style="display: inline-block; padding: 10px 18px; font-size: 14px; font-weight: 500; color: #B91C1C; text-decoration: none; border-radius: 10px;">删除评论</a>
                        </td>
                      </tr>
                    </table>
                  </td>
                  <td valign="middle">
                    <a href="${escapeHtml(adminUrl)}" target="_blank" style="font-size: 13px; color: #57534E; text-decoration: underline;">打开后台 &#8599;</a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding: 15px 26px; background-color: #FAF9F3; border-top: 1px solid #F0EEE6; font-size: 12px; line-height: 1.6; color: #78716C;">
              点击按钮后会进入二次确认页，防止邮件客户端自动预加载触发操作；链接 30 天内有效。
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
  `.trim()

  try {
    await env.EMAIL.send({
      from: { email: fromEmail, name: `${BLOG.title} 评论通知` },
      to: notifyTo,
      subject,
      html,
      text
    })
  } catch (err) {
    console.error('Failed to send comment notification email:', err)
  }
}
