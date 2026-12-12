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
  const safeContent = escapeHtml(comment.content).replace(/\n/g, '<br/>')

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
    `评论管理后台：${siteOrigin}/admin/comments`
  ].join('\n')

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 600px; margin: 0 auto; color: #1f2937; line-height: 1.6;">
      <h2 style="font-size: 18px; margin-bottom: 12px;">有新评论等待审核</h2>
      <p style="margin: 4px 0;"><strong>文章：</strong><a href="${escapeHtml(pageUrl)}">${safeTitle}</a></p>
      <p style="margin: 4px 0;"><strong>评论者：</strong>${safeAuthor}</p>
      <p style="margin: 4px 0;"><strong>邮箱：</strong>${safeEmail}</p>
      <p style="margin: 4px 0;"><strong>网站：</strong>${safeWebsite}</p>
      <div style="margin: 16px 0; padding: 14px 16px; background: #f9fafb; border-left: 3px solid #111827; border-radius: 4px;">
        ${safeContent}
      </div>
      <div style="margin: 20px 0;">
        <a href="${escapeHtml(approveUrl)}" style="display: inline-block; padding: 10px 18px; background: #111827; color: #ffffff; text-decoration: none; border-radius: 6px; margin-right: 10px;">审核通过</a>
        <a href="${escapeHtml(deleteUrl)}" style="display: inline-block; padding: 10px 18px; background: #dc2626; color: #ffffff; text-decoration: none; border-radius: 6px;">删除评论</a>
      </div>
      <p style="font-size: 12px; color: #6b7280;">也可随时前往 <a href="${escapeHtml(`${siteOrigin}/admin/comments`)}">评论管理页</a> 查看和管理所有评论。</p>
    </div>
  `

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
