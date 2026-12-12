import { constantTimeEqual, getCommentsContext } from '@/lib/comments'
import { revalidateBlog } from '@/lib/revalidate'

function getBearerToken (req) {
  const auth = req.headers.authorization || ''
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    return auth.slice(7).trim()
  }
  return ''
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

  const adminSecret = env?.COMMENT_ADMIN_SECRET || process.env.COMMENT_ADMIN_SECRET || ''
  if (!adminSecret) {
    return res.status(503).json({ error: '尚未配置 COMMENT_ADMIN_SECRET' })
  }

  const token = getBearerToken(req)
  const authorized = await constantTimeEqual(token, adminSecret)
  if (!authorized) {
    return res.status(401).json({ error: '管理员密钥无效' })
  }

  const slug = typeof req.body?.slug === 'string' ? req.body.slug : ''
  const result = await revalidateBlog({
    res,
    slug,
    revalidateRecent: !slug
  })

  return res.status(200).json({
    ok: true,
    ...result
  })
}
