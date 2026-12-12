import { useEffect, useMemo, useRef, useState } from 'react'
import BLOG from '@/blog.config'
import formatDate from '@/lib/formatDate'

const TURNSTILE_SCRIPT_ID = 'cf-turnstile-script'
const TURNSTILE_SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'

const AVATAR_TONES = [
  'bg-stone-100 text-stone-700 border-stone-200/80 dark:bg-stone-800 dark:text-stone-200 dark:border-stone-700',
  'bg-amber-50 text-amber-800 border-amber-200/70 dark:bg-amber-950/50 dark:text-amber-200 dark:border-amber-900/60',
  'bg-lime-50 text-lime-800 border-lime-200/70 dark:bg-lime-950/40 dark:text-lime-200 dark:border-lime-900/60',
  'bg-orange-50 text-orange-800 border-orange-200/70 dark:bg-orange-950/40 dark:text-orange-200 dark:border-orange-900/60'
]

function getAvatarTone (name = '') {
  let hash = 0
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) % AVATAR_TONES.length
  }
  return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length]
}

function getInitial (name = '') {
  const trimmed = name.trim()
  return trimmed ? trimmed.slice(0, 1).toUpperCase() : '?'
}

function ReplyIcon ({ className = 'w-3.5 h-3.5' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="9 14 4 9 9 4" />
      <path d="M20 20v-7a4 4 0 0 0-4-4H4" />
    </svg>
  )
}

function SendIcon ({ className = 'w-4 h-4' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M22 2 11 13" />
      <path d="M22 2 15 22l-4-9-9-4Z" />
    </svg>
  )
}

function CheckCircleIcon ({ className = 'w-4 h-4' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9" />
      <polyline points="9 12.5 11.2 14.7 15.5 9.8" />
    </svg>
  )
}

function ChatBubbleIcon ({ className = 'w-5 h-5' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5Z" />
    </svg>
  )
}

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
  const formRef = useRef(null)
  const contentInputRef = useRef(null)
  const turnstileContainerRef = useRef(null)
  const turnstileWidgetIdRef = useRef(null)
  const formLoadedAtRef = useRef(0)

  const [shouldLoad, setShouldLoad] = useState(
    () => typeof window !== 'undefined' && !('IntersectionObserver' in window)
  )
  const [comments, setComments] = useState([])
  const [hasLoaded, setHasLoaded] = useState(false)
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
        if (!cancelled) setHasLoaded(true)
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

  const handleReplyClick = (item) => {
    setReplyTo({ id: item.id, author: item.author })
    setSubmitMessage('')
    setSubmitError('')
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    window.setTimeout(() => contentInputRef.current?.focus(), 200)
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
      setSubmitMessage(data.message || '评论已提交，审核通过后会公开显示。')
      formLoadedAtRef.current = Date.now()
    } catch (err) {
      setSubmitError(err.message || '提交失败，请稍后重试')
    } finally {
      setSubmitting(false)
      resetTurnstile()
    }
  }

  const isLoading = shouldLoad && !hasLoaded

  const renderCommentItem = (item, isReply = false) => {
    const replies = repliesByParent.get(item.id) || []
    const avatarTone = getAvatarTone(item.author)

    if (isReply) {
      return (
        <article
          key={item.id}
          className="rounded-xl bg-stone-100/60 dark:bg-stone-900/55 border border-stone-200/60 dark:border-stone-800/80 px-3.5 py-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className={`w-6 h-6 rounded-full border shrink-0 flex items-center justify-center text-[11px] font-semibold ${avatarTone}`}>
                {getInitial(item.author)}
              </div>
              <div className="text-xs font-semibold text-stone-900 dark:text-stone-100 truncate">
                {item.website
                  ? (
                  <a
                    href={item.website}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="inline-flex items-center gap-0.5 hover:underline underline-offset-2 decoration-stone-400"
                  >
                    <span>{item.author}</span>
                    <span className="text-[10px] text-stone-400" aria-hidden="true">↗</span>
                  </a>
                    )
                  : item.author}
              </div>
            </div>
            <time className="text-[11px] tabular-nums text-stone-400 dark:text-stone-500 shrink-0">
              {formatDate(item.created_at, BLOG.lang)}
            </time>
          </div>
          <p className="mt-2 pl-8 text-sm leading-6 text-stone-700 dark:text-stone-300 whitespace-pre-wrap break-words">
            {item.content}
          </p>
        </article>
      )
    }

    return (
      <article
        key={item.id}
        className="py-5 border-b border-stone-200/80 dark:border-stone-800/80 last:border-b-0"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className={`w-9 h-9 rounded-full border shrink-0 flex items-center justify-center text-xs font-semibold ${avatarTone}`}>
              {getInitial(item.author)}
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-stone-900 dark:text-stone-100 truncate">
                {item.website
                  ? (
                  <a
                    href={item.website}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="inline-flex items-center gap-1 hover:underline underline-offset-2 decoration-stone-400"
                  >
                    <span>{item.author}</span>
                    <span className="text-xs font-normal text-stone-400" aria-hidden="true">↗</span>
                  </a>
                    )
                  : item.author}
              </div>
              <time className="block text-xs tabular-nums text-stone-400 dark:text-stone-500 mt-0.5">
                {formatDate(item.created_at, BLOG.lang)}
              </time>
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleReplyClick(item)}
            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-xs font-medium text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 hover:bg-stone-100 dark:hover:bg-stone-800/80 cursor-pointer transition-colors shrink-0"
          >
            <ReplyIcon />
            <span>回复</span>
          </button>
        </div>

        <p className="mt-3 sm:pl-12 text-[15px] leading-7 text-stone-700 dark:text-stone-300 whitespace-pre-wrap break-words">
          {item.content}
        </p>

        {replies.length > 0 && (
          <div className="mt-3.5 ml-6 sm:ml-12 space-y-2.5">
            {replies.map(reply => renderCommentItem(reply, true))}
          </div>
        )}
      </article>
    )
  }

  return (
    <section
      ref={sectionRef}
      className="comments-wrapper pt-8 mt-4 border-t border-stone-200/90 dark:border-stone-800"
    >
      {/* Section Header */}
      <div className="flex items-center justify-between gap-3 flex-wrap mb-5">
        <div className="flex items-center gap-2.5">
          <h2 className="text-lg font-semibold tracking-tight text-stone-900 dark:text-stone-100">
            评论
          </h2>
          {comments.length > 0 && (
            <span className="inline-flex items-center justify-center min-w-[22px] h-5 px-1.5 rounded-full text-xs font-medium tabular-nums bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300">
              {comments.length}
            </span>
          )}
        </div>
        <span className="text-xs text-stone-400 dark:text-stone-500">
          评论经审核后公开显示
        </span>
      </div>

      {/* Loading Skeleton */}
      {isLoading && (
        <div className="space-y-4 mb-6" aria-busy="true" aria-label="加载评论中">
          {[0, 1].map(idx => (
            <div key={idx} className="py-4 border-b border-stone-200/60 dark:border-stone-800/60 animate-pulse">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-stone-200/80 dark:bg-stone-800" />
                <div className="space-y-1.5">
                  <div className="w-24 h-3.5 rounded bg-stone-200/80 dark:bg-stone-800" />
                  <div className="w-16 h-2.5 rounded bg-stone-200/60 dark:bg-stone-800/70" />
                </div>
              </div>
              <div className="mt-3 sm:pl-12 space-y-2">
                <div className="w-full h-3.5 rounded bg-stone-200/70 dark:bg-stone-800/80" />
                <div className="w-2/3 h-3.5 rounded bg-stone-200/60 dark:bg-stone-800/70" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Load Error */}
      {loadError && (
        <div
          role="alert"
          className="mb-6 px-4 py-3 rounded-xl text-xs bg-red-50 dark:bg-red-950/40 border border-red-200/80 dark:border-red-900/60 text-red-700 dark:text-red-300"
        >
          {loadError}
        </div>
      )}

      {/* Empty State */}
      {!isLoading && !loadError && topLevel.length === 0 && (
        <div className="mb-6 rounded-2xl border border-dashed border-stone-200/90 dark:border-stone-800 bg-white/45 dark:bg-stone-900/20 py-8 px-5 text-center">
          <div className="w-10 h-10 mx-auto mb-2.5 rounded-xl bg-stone-100 dark:bg-stone-800/80 flex items-center justify-center text-stone-400 dark:text-stone-500">
            <ChatBubbleIcon />
          </div>
          <p className="text-sm font-medium text-stone-700 dark:text-stone-300">
            还没有评论
          </p>
          <p className="text-xs text-stone-400 dark:text-stone-500 mt-1">
            欢迎在下方留下你的想法，审核通过后会显示在这里
          </p>
        </div>
      )}

      {/* Comment List */}
      {topLevel.length > 0 && (
        <div className="mb-7">
          {topLevel.map(item => renderCommentItem(item))}
        </div>
      )}

      {/* Comment Form Card */}
      <form
        ref={formRef}
        onSubmit={handleSubmit}
        className="rounded-2xl border border-stone-200/90 dark:border-stone-800 bg-white/85 dark:bg-stone-900/45 p-5 sm:p-6 shadow-[0_6px_24px_rgba(18,14,3,0.03)] dark:shadow-none space-y-4"
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
            写一条评论
          </h3>
          <span className="text-xs text-stone-400 dark:text-stone-500">
            邮箱仅用于必要联系，不会公开展示
          </span>
        </div>

        {replyTo && (
          <div className="flex items-center justify-between gap-2 text-xs px-3.5 py-2 rounded-xl bg-stone-100/90 dark:bg-stone-800/80 border border-stone-200/80 dark:border-stone-700/70 text-stone-700 dark:text-stone-200">
            <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
              <ReplyIcon className="w-3.5 h-3.5 text-stone-500 shrink-0" />
              <span className="truncate">
                正在回复 <strong className="font-semibold text-stone-900 dark:text-stone-100">@{replyTo.author}</strong>
              </span>
            </span>
            <button
              type="button"
              onClick={() => setReplyTo(null)}
              className="px-2 py-0.5 rounded-md text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100 hover:bg-stone-200/70 dark:hover:bg-stone-700 cursor-pointer transition-colors shrink-0"
            >
              取消回复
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
          <div>
            <label
              htmlFor="comment-author"
              className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1.5"
            >
              昵称 <span className="text-amber-600 dark:text-amber-400">*</span>
            </label>
            <input
              id="comment-author"
              type="text"
              required
              maxLength={40}
              value={author}
              onChange={e => setAuthor(e.target.value)}
              placeholder="怎么称呼你"
              className="w-full h-10 px-3.5 text-sm rounded-xl border border-stone-200/95 dark:border-stone-700/90 bg-white dark:bg-stone-950/60 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none focus:border-stone-900 dark:focus:border-stone-300 focus:ring-2 focus:ring-stone-900/10 dark:focus:ring-stone-100/15 transition-all"
            />
          </div>
          <div>
            <label
              htmlFor="comment-email"
              className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1.5"
            >
              邮箱 <span className="font-normal text-stone-400">（选填）</span>
            </label>
            <input
              id="comment-email"
              type="email"
              maxLength={120}
              value={email}
              onChange={e => setEmail(e.target.value)}
              placeholder="name@example.com"
              className="w-full h-10 px-3.5 text-sm rounded-xl border border-stone-200/95 dark:border-stone-700/90 bg-white dark:bg-stone-950/60 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none focus:border-stone-900 dark:focus:border-stone-300 focus:ring-2 focus:ring-stone-900/10 dark:focus:ring-stone-100/15 transition-all"
            />
          </div>
          <div>
            <label
              htmlFor="comment-website"
              className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1.5"
            >
              个人网站 <span className="font-normal text-stone-400">（选填）</span>
            </label>
            <input
              id="comment-website"
              type="url"
              maxLength={200}
              value={website}
              onChange={e => setWebsite(e.target.value)}
              placeholder="https://"
              className="w-full h-10 px-3.5 text-sm rounded-xl border border-stone-200/95 dark:border-stone-700/90 bg-white dark:bg-stone-950/60 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none focus:border-stone-900 dark:focus:border-stone-300 focus:ring-2 focus:ring-stone-900/10 dark:focus:ring-stone-100/15 transition-all"
            />
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label
              htmlFor="comment-content"
              className="text-xs font-medium text-stone-600 dark:text-stone-400"
            >
              评论内容 <span className="text-amber-600 dark:text-amber-400">*</span>
            </label>
            <span className="text-[11px] tabular-nums text-stone-400 dark:text-stone-500">
              {content.length} / 2000
            </span>
          </div>
          <textarea
            ref={contentInputRef}
            id="comment-content"
            required
            rows={4}
            maxLength={2000}
            value={content}
            onChange={e => setContent(e.target.value)}
            placeholder={replyTo ? `写下对 @${replyTo.author} 的回复…` : '写下你的想法、补充或问题…'}
            className="w-full px-3.5 py-3 text-sm leading-6 rounded-xl border border-stone-200/95 dark:border-stone-700/90 bg-white dark:bg-stone-950/60 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none focus:border-stone-900 dark:focus:border-stone-300 focus:ring-2 focus:ring-stone-900/10 dark:focus:ring-stone-100/15 resize-y transition-all"
          />
        </div>

        {submitMessage && (
          <div
            role="status"
            className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-900/60 text-emerald-800 dark:text-emerald-300"
          >
            <CheckCircleIcon className="w-4 h-4 shrink-0" />
            <span>{submitMessage}</span>
          </div>
        )}

        {submitError && (
          <div
            role="alert"
            className="px-3.5 py-2.5 rounded-xl text-xs bg-red-50 dark:bg-red-950/40 border border-red-200/80 dark:border-red-900/60 text-red-700 dark:text-red-300"
          >
            {submitError}
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
          {turnstileSiteKey
            ? <div ref={turnstileContainerRef} className="min-h-[65px]" />
            : <span className="text-xs text-stone-400 dark:text-stone-500">支持换行输入，提交后将进入审核队列</span>}

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-xl text-sm font-medium bg-stone-900 text-[#FDFDF3] dark:bg-stone-100 dark:text-stone-950 hover:bg-stone-800 dark:hover:bg-white active:scale-[0.99] disabled:opacity-45 cursor-pointer transition-all self-end sm:self-auto shrink-0"
          >
            <SendIcon className="w-3.5 h-3.5" />
            <span>{submitting ? '提交中…' : '发表评论'}</span>
          </button>
        </div>
      </form>
    </section>
  )
}
