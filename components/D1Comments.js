import { useEffect, useMemo, useRef, useState } from 'react'
import BLOG from '@/blog.config'
import formatDate from '@/lib/formatDate'

const TURNSTILE_SCRIPT_ID = 'cf-turnstile-script'
const TURNSTILE_SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'

function loadTurnstileScript () {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined') {
      resolve()
      return
    }
    if (window.turnstile) {
      resolve()
      return
    }

    const existing = document.getElementById(TURNSTILE_SCRIPT_ID)
    if (existing) {
      existing.addEventListener('load', resolve, { once: true })
      existing.addEventListener('error', reject, { once: true })
      return
    }

    const script = document.createElement('script')
    script.id = TURNSTILE_SCRIPT_ID
    script.src = TURNSTILE_SCRIPT_SRC
    script.async = true
    script.defer = true
    script.addEventListener('load', resolve, { once: true })
    script.addEventListener('error', () => reject(new Error('Failed to load Turnstile')), { once: true })
    document.head.appendChild(script)
  })
}

export default function D1Comments ({ slug, pageTitle }) {
  const sectionRef = useRef(null)
  const turnstileContainerRef = useRef(null)
  const turnstileWidgetIdRef = useRef(null)
  const formLoadedAtRef = useRef(0)

  const [shouldLoad, setShouldLoad] = useState(
    () => typeof window !== 'undefined' && !('IntersectionObserver' in window)
  )
  const [comments, setComments] = useState([])
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [turnstileSiteKey, setTurnstileSiteKey] = useState('')
  const [turnstileToken, setTurnstileToken] = useState('')

  const [author, setAuthor] = useState('')
  const [email, setEmail] = useState('')
  const [website, setWebsite] = useState('')
  const [content, setContent] = useState('')
  const [honeypot, setHoneypot] = useState('')
  const [replyTo, setReplyTo] = useState(null)

  const [submitting, setSubmitting] = useState(false)
  const [submitMessage, setSubmitMessage] = useState('')
  const [submitError, setSubmitError] = useState('')

  useEffect(() => {
    formLoadedAtRef.current = Date.now()
  }, [slug])

  useEffect(() => {
    if (shouldLoad || typeof window === 'undefined' || !sectionRef.current) return

    const observer = new window.IntersectionObserver(
      entries => {
        if (entries.some(entry => entry.isIntersecting)) {
          setShouldLoad(true)
          observer.disconnect()
        }
      },
      { rootMargin: '250px' }
    )
    observer.observe(sectionRef.current)
    return () => observer.disconnect()
  }, [shouldLoad])

  useEffect(() => {
    if (!shouldLoad || !slug) return
    let cancelled = false

    fetch(`/api/comments?slug=${encodeURIComponent(slug)}`)
      .then(async res => {
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || '加载评论失败')
        return data
      })
      .then(data => {
        if (cancelled) return
        setComments(Array.isArray(data.comments) ? data.comments : [])
        setTurnstileSiteKey(data.turnstileSiteKey || '')
        setLoadError('')
      })
      .catch(err => {
        if (!cancelled) setLoadError(err.message || '加载评论失败')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [shouldLoad, slug])

  useEffect(() => {
    if (!shouldLoad || !turnstileSiteKey || !turnstileContainerRef.current) return

    let cancelled = false
    loadTurnstileScript()
      .then(() => {
        if (cancelled || !window.turnstile || !turnstileContainerRef.current) return
        if (turnstileWidgetIdRef.current !== null) {
          try {
            window.turnstile.remove(turnstileWidgetIdRef.current)
          } catch {}
          turnstileWidgetIdRef.current = null
        }

        const theme = BLOG.appearance === 'auto' ? 'auto' : BLOG.appearance
        turnstileWidgetIdRef.current = window.turnstile.render(
          turnstileContainerRef.current,
          {
            sitekey: turnstileSiteKey,
            action: 'comment',
            theme,
            callback: token => setTurnstileToken(token),
            'expired-callback': () => setTurnstileToken(''),
            'error-callback': () => setTurnstileToken('')
          }
        )
      })
      .catch(err => {
        console.error('Turnstile load error:', err)
      })

    return () => {
      cancelled = true
      if (turnstileWidgetIdRef.current !== null && window.turnstile) {
        try {
          window.turnstile.remove(turnstileWidgetIdRef.current)
        } catch {}
        turnstileWidgetIdRef.current = null
      }
    }
  }, [shouldLoad, turnstileSiteKey])

  const { topLevel, repliesByParent } = useMemo(() => {
    const top = []
    const byParent = new Map()
    const idSet = new Set(comments.map(c => c.id))
    for (const item of comments) {
      if (item.parent_id && idSet.has(item.parent_id)) {
        const list = byParent.get(item.parent_id) || []
        list.push(item)
        byParent.set(item.parent_id, list)
      } else {
        top.push(item)
      }
    }
    return { topLevel: top, repliesByParent: byParent }
  }, [comments])

  const resetTurnstile = () => {
    setTurnstileToken('')
    if (turnstileWidgetIdRef.current !== null && window.turnstile) {
      try {
        window.turnstile.reset(turnstileWidgetIdRef.current)
      } catch {}
    }
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setSubmitMessage('')
    setSubmitError('')

    if (!author.trim()) {
      setSubmitError('请填写昵称')
      return
    }
    if (content.trim().length < 2) {
      setSubmitError('评论内容至少需要 2 个字')
      return
    }
    if (turnstileSiteKey && !turnstileToken) {
      setSubmitError('请先完成人机验证')
      return
    }

    setSubmitting(true)
    try {
      const res = await fetch('/api/comments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug,
          pageTitle,
          parentId: replyTo?.id || null,
          author: author.trim(),
          email: email.trim(),
          website: website.trim(),
          content: content.trim(),
          hp_field: honeypot,
          formLoadedAt: formLoadedAtRef.current,
          'cf-turnstile-response': turnstileToken
        })
      })
      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.error || '提交失败，请稍后重试')
      }

      setContent('')
      setReplyTo(null)
      setSubmitMessage(data.message || '评论已提交，审核通过后会显示在页面上。')
      formLoadedAtRef.current = Date.now()
    } catch (err) {
      setSubmitError(err.message || '提交失败，请稍后重试')
    } finally {
      setSubmitting(false)
      resetTurnstile()
    }
  }

  const renderCommentItem = (item, isReply = false) => {
    const replies = repliesByParent.get(item.id) || []
    return (
      <div
        key={item.id}
        className={
          isReply
            ? 'mt-3 pl-4 border-l-2 border-gray-200 dark:border-gray-700'
            : 'py-4 border-b border-gray-200/80 dark:border-gray-800'
        }
      >
        <div className="flex items-baseline justify-between gap-2 text-sm">
          <div className="font-medium text-black dark:text-gray-100">
            {item.website
              ? (
              <a
                href={item.website}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="underline decoration-gray-400 underline-offset-2 hover:decoration-black dark:hover:decoration-white"
              >
                {item.author}
              </a>
                )
              : item.author}
          </div>
          <div className="flex items-center gap-3 text-xs text-gray-500 dark:text-gray-400">
            <time>{formatDate(item.created_at, BLOG.lang)}</time>
            {!isReply && (
              <button
                type="button"
                onClick={() => setReplyTo({ id: item.id, author: item.author })}
                className="cursor-pointer hover:text-black dark:hover:text-gray-100"
              >
                回复
              </button>
            )}
          </div>
        </div>
        <p className="mt-2 text-sm leading-6 text-gray-700 dark:text-gray-300 whitespace-pre-wrap break-words">
          {item.content}
        </p>
        {replies.length > 0 && (
          <div className="mt-2">
            {replies.map(reply => renderCommentItem(reply, true))}
          </div>
        )}
      </div>
    )
  }

  return (
    <section ref={sectionRef} className="comments-wrapper pt-6 border-t border-gray-200 dark:border-gray-800">
      <div className="flex items-baseline justify-between mb-4">
        <h2 className="text-lg font-medium text-black dark:text-gray-100">
          评论
          {comments.length > 0 && (
            <span className="ml-2 text-sm font-normal text-gray-500 dark:text-gray-400">
              （{comments.length}）
            </span>
          )}
        </h2>
        <span className="text-xs text-gray-500 dark:text-gray-400">
          评论经审核后公开显示
        </span>
      </div>

      {loading && (
        <p className="text-sm text-gray-500 dark:text-gray-400 py-3">加载评论中…</p>
      )}
      {loadError && (
        <p className="text-sm text-red-600 dark:text-red-400 py-3">{loadError}</p>
      )}
      {!loading && !loadError && topLevel.length === 0 && (
        <p className="text-sm text-gray-500 dark:text-gray-400 py-2">
          还没有评论，欢迎留下你的想法。
        </p>
      )}
      {topLevel.length > 0 && (
        <div className="mb-6">
          {topLevel.map(item => renderCommentItem(item))}
        </div>
      )}

      <form onSubmit={handleSubmit} className="mt-4 space-y-3">
        {replyTo && (
          <div className="flex items-center justify-between text-xs px-3 py-2 rounded bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300">
            <span>正在回复 @{replyTo.author}</span>
            <button
              type="button"
              onClick={() => setReplyTo(null)}
              className="cursor-pointer underline hover:text-black dark:hover:text-white"
            >
              取消
            </button>
          </div>
        )}

        {/* Hidden honeypot field */}
        <input
          type="text"
          name="hp_field"
          value={honeypot}
          onChange={e => setHoneypot(e.target.value)}
          tabIndex={-1}
          autoComplete="off"
          aria-hidden="true"
          style={{ position: 'absolute', left: '-9999px', width: '1px', height: '1px', opacity: 0 }}
        />

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="text"
            required
            maxLength={40}
            value={author}
            onChange={e => setAuthor(e.target.value)}
            placeholder="昵称 *"
            className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-gray-700 rounded bg-white/80 dark:bg-black/20 text-black dark:text-gray-100 focus:outline-none focus:border-black dark:focus:border-gray-400"
          />
          <input
            type="email"
            maxLength={120}
            value={email}
            onChange={e => setEmail(e.target.value)}
            placeholder="邮箱（选填，不公开）"
            className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-gray-700 rounded bg-white/80 dark:bg-black/20 text-black dark:text-gray-100 focus:outline-none focus:border-black dark:focus:border-gray-400"
          />
          <input
            type="url"
            maxLength={200}
            value={website}
            onChange={e => setWebsite(e.target.value)}
            placeholder="个人网站（选填）"
            className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-gray-700 rounded bg-white/80 dark:bg-black/20 text-black dark:text-gray-100 focus:outline-none focus:border-black dark:focus:border-gray-400"
          />
        </div>

        <textarea
          required
          rows={4}
          maxLength={2000}
          value={content}
          onChange={e => setContent(e.target.value)}
          placeholder="写下你的评论…"
          className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-gray-700 rounded bg-white/80 dark:bg-black/20 text-black dark:text-gray-100 focus:outline-none focus:border-black dark:focus:border-gray-400 resize-y"
        />

        {turnstileSiteKey && (
          <div ref={turnstileContainerRef} className="min-h-[65px]" />
        )}

        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="text-xs">
            {submitMessage && (
              <span className="text-green-700 dark:text-green-400">{submitMessage}</span>
            )}
            {submitError && (
              <span className="text-red-600 dark:text-red-400">{submitError}</span>
            )}
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="px-4 py-2 text-sm font-medium rounded bg-black text-white dark:bg-gray-100 dark:text-black hover:opacity-85 disabled:opacity-50 cursor-pointer transition-opacity"
          >
            {submitting ? '提交中…' : '发表评论'}
          </button>
        </div>
      </form>
    </section>
  )
}
