import { useCallback, useEffect, useMemo, useState } from 'react'
import Container from '@/components/Container'
import BLOG from '@/blog.config'
import formatDate from '@/lib/formatDate'

const STORAGE_KEY = 'blog_comment_admin_token'

function LockIcon ({ className = 'w-5 h-5' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <rect x="4" y="11" width="16" height="10" rx="2.5" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  )
}

function EyeIcon ({ open, className = 'w-4 h-4' }) {
  if (open) {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
        <circle cx="12" cy="12" r="3" />
      </svg>
    )
  }
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
      <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c6.5 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
      <path d="M6.61 6.61A13.53 13.53 0 0 0 2 12s3.5 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
      <line x1="2" y1="2" x2="22" y2="22" />
    </svg>
  )
}

function RefreshIcon ({ spinning, className = 'w-4 h-4' }) {
  return (
    <svg className={`${className} ${spinning ? 'animate-spin' : ''}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 12a9 9 0 1 1-2.64-6.36" />
      <polyline points="21 3 21 9 15 9" />
    </svg>
  )
}

function CheckIcon ({ className = 'w-3.5 h-3.5' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="20 6 9 17 4 12" />
    </svg>
  )
}

function TrashIcon ({ className = 'w-3.5 h-3.5' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
      <path d="M10 11v6" />
      <path d="M14 11v6" />
      <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
    </svg>
  )
}

function getInitial (name = '') {
  const trimmed = name.trim()
  return trimmed ? trimmed.slice(0, 1).toUpperCase() : '?'
}

export default function AdminCommentsPage () {
  const [token, setToken] = useState('')
  const [inputToken, setInputToken] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [comments, setComments] = useState([])
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(false)
  const [revalidating, setRevalidating] = useState(false)
  const [busyId, setBusyId] = useState('')
  const [confirmDeleteId, setConfirmDeleteId] = useState('')
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')

  const showToast = useCallback((message) => {
    setToast(message)
  }, [])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(''), 2600)
    return () => window.clearTimeout(timer)
  }, [toast])

  const loadComments = useCallback(async (authToken) => {
    if (!authToken) return false
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/api/comments/admin', {
        headers: { Authorization: `Bearer ${authToken}` }
      })
      const data = await res.json()
      if (!res.ok) {
        if (res.status === 401) {
          window.sessionStorage.removeItem(STORAGE_KEY)
          setToken('')
        }
        throw new Error(data.error || '加载失败')
      }
      setComments(Array.isArray(data.comments) ? data.comments : [])
      return true
    } catch (err) {
      setError(err.message || '加载失败')
      return false
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    const saved = window.sessionStorage.getItem(STORAGE_KEY)
    if (!saved) return
    let cancelled = false

    fetch('/api/comments/admin', {
      headers: { Authorization: `Bearer ${saved}` }
    })
      .then(async res => {
        const data = await res.json()
        if (!res.ok) {
          if (res.status === 401) {
            window.sessionStorage.removeItem(STORAGE_KEY)
          }
          throw new Error(data.error || '加载失败')
        }
        return data
      })
      .then(data => {
        if (cancelled) return
        setToken(saved)
        setComments(Array.isArray(data.comments) ? data.comments : [])
        setError('')
      })
      .catch(err => {
        if (!cancelled) setError(err.message || '加载失败')
      })

    return () => {
      cancelled = true
    }
  }, [])

  const handleLogin = async (e) => {
    e.preventDefault()
    const trimmed = inputToken.trim()
    if (!trimmed) return
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/api/comments/admin', {
        headers: { Authorization: `Bearer ${trimmed}` }
      })
      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.error || '密钥验证失败')
      }
      window.sessionStorage.setItem(STORAGE_KEY, trimmed)
      setToken(trimmed)
      setInputToken('')
      setComments(Array.isArray(data.comments) ? data.comments : [])
    } catch (err) {
      setError(err.message || '密钥验证失败')
    } finally {
      setLoading(false)
    }
  }

  const handleLogout = () => {
    window.sessionStorage.removeItem(STORAGE_KEY)
    setToken('')
    setComments([])
    setQuery('')
    setConfirmDeleteId('')
    setError('')
  }

  const handleRevalidateBlog = async () => {
    if (!token || revalidating) return
    setRevalidating(true)
    setError('')
    try {
      const res = await fetch('/api/revalidate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({})
      })
      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.error || '刷新缓存失败')
      }
      const count = Array.isArray(data.revalidated) ? data.revalidated.length : 0
      showToast(`已刷新 ${count} 个博客页面缓存`)
    } catch (err) {
      setError(err.message || '刷新缓存失败')
    } finally {
      setRevalidating(false)
    }
  }

  const handleAction = async (id, action) => {
    setBusyId(id)
    setError('')
    try {
      const res = await fetch('/api/comments/admin', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ id, action })
      })
      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.error || '操作失败')
      }
      setConfirmDeleteId('')
      if (action === 'approve') showToast('已审核通过并公开展示')
      else if (action === 'pending') showToast('已撤回为待审核状态')
      else if (action === 'delete') showToast('评论已永久删除')
      await loadComments(token)
    } catch (err) {
      setError(err.message || '操作失败')
    } finally {
      setBusyId('')
    }
  }

  const pendingCount = useMemo(
    () => comments.filter(c => c.status === 'pending').length,
    [comments]
  )
  const approvedCount = useMemo(
    () => comments.filter(c => c.status === 'approved').length,
    [comments]
  )

  const visibleComments = useMemo(() => {
    const q = query.trim().toLowerCase()
    return comments.filter(item => {
      if (filter !== 'all' && item.status !== filter) return false
      if (!q) return true
      const haystack = `${item.author} ${item.page_title || ''} ${item.slug} ${item.content} ${item.email || ''}`.toLowerCase()
      return haystack.includes(q)
    })
  }, [comments, filter, query])

  if (!token) {
    return (
      <Container
        title={`评论管理 - ${BLOG.title}`}
        description="评论审核与管理"
        slug="admin/comments"
        noindex
      >
        <div className="my-10 sm:my-16 max-w-md mx-auto">
          <div className="rounded-2xl border border-stone-200/90 dark:border-stone-800 bg-white/90 dark:bg-stone-900/60 p-7 sm:p-8 shadow-[0_10px_35px_rgba(18,14,3,0.05)] dark:shadow-none">
            <div className="flex items-center gap-3.5 mb-6">
              <div className="w-11 h-11 rounded-xl bg-stone-100 dark:bg-stone-800 border border-stone-200/70 dark:border-stone-700/70 flex items-center justify-center text-stone-800 dark:text-stone-100">
                <LockIcon className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-lg font-semibold tracking-tight text-stone-900 dark:text-stone-100">
                  评论审核后台
                </h1>
                <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                  仅限站长验证后管理留言
                </p>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="mb-4 px-3.5 py-2.5 rounded-xl text-xs leading-5 bg-red-50 dark:bg-red-950/40 border border-red-200/80 dark:border-red-900/60 text-red-700 dark:text-red-300"
              >
                {error}
              </div>
            )}

            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label
                  htmlFor="admin-secret"
                  className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1.5"
                >
                  管理员密钥
                </label>
                <div className="relative">
                  <input
                    id="admin-secret"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoFocus
                    autoComplete="current-password"
                    value={inputToken}
                    onChange={e => {
                      setInputToken(e.target.value)
                      if (error) setError('')
                    }}
                    placeholder="输入管理员密码"
                    className="w-full h-11 pl-3.5 pr-11 text-sm rounded-xl border border-stone-300/90 dark:border-stone-700 bg-white dark:bg-stone-950/60 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none focus:border-stone-900 dark:focus:border-stone-300 focus:ring-2 focus:ring-stone-900/10 dark:focus:ring-stone-100/15 transition-all"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(v => !v)}
                    aria-label={showPassword ? '隐藏密钥' : '显示密钥'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer transition-colors"
                  >
                    <EyeIcon open={showPassword} />
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading || !inputToken.trim()}
                className="w-full h-11 rounded-xl text-sm font-medium bg-stone-900 text-[#FDFDF3] dark:bg-stone-100 dark:text-stone-950 hover:bg-stone-800 dark:hover:bg-white active:scale-[0.99] disabled:opacity-45 cursor-pointer transition-all"
              >
                {loading ? '验证中…' : '进入管理后台'}
              </button>
            </form>
          </div>
        </div>
      </Container>
    )
  }

  return (
    <Container
      title={`评论管理 - ${BLOG.title}`}
      description="评论审核与管理"
      slug="admin/comments"
      noindex
    >
      <div className="py-4 sm:py-6">
        {/* Header Bar */}
        <div className="flex items-start sm:items-center justify-between gap-4 flex-wrap pb-5 mb-5 border-b border-stone-200/90 dark:border-stone-800">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-2xl font-semibold tracking-tight text-stone-900 dark:text-stone-100">
                评论管理
              </h1>
              {pendingCount > 0
                ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-100/90 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                  {pendingCount} 条待审核
                </span>
                  )
                : (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  全部已处理
                </span>
                  )}
            </div>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
              共 {comments.length} 条记录，其中 {approvedCount} 条已公开展示
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              disabled={revalidating}
              onClick={handleRevalidateBlog}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl text-xs font-medium border border-stone-200 dark:border-stone-700 bg-white/80 dark:bg-stone-900/70 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 disabled:opacity-50 cursor-pointer transition-colors"
            >
              <RefreshIcon spinning={revalidating} className="w-3.5 h-3.5" />
              {revalidating ? '同步文章中…' : '同步新文章'}
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => loadComments(token)}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl text-xs font-medium border border-stone-200 dark:border-stone-700 bg-white/80 dark:bg-stone-900/70 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 disabled:opacity-50 cursor-pointer transition-colors"
            >
              <RefreshIcon spinning={loading} className="w-3.5 h-3.5" />
              刷新评论
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center h-9 px-3.5 rounded-xl text-xs font-medium text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 hover:bg-stone-100 dark:hover:bg-stone-800/70 cursor-pointer transition-colors"
            >
              退出
            </button>
          </div>
        </div>

        {/* Feedback Banners */}
        {toast && (
          <div className="mb-4 px-4 py-2.5 rounded-xl text-xs font-medium bg-stone-900 text-[#FDFDF3] dark:bg-stone-100 dark:text-stone-950 flex items-center gap-2">
            <CheckIcon className="w-3.5 h-3.5" />
            <span>{toast}</span>
          </div>
        )}
        {error && (
          <div role="alert" className="mb-4 px-4 py-2.5 rounded-xl text-xs bg-red-50 dark:bg-red-950/40 border border-red-200/80 dark:border-red-900/60 text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        {/* Filter Tabs + Search */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
          <div className="inline-flex p-1 rounded-xl bg-stone-100/90 dark:bg-stone-900 border border-stone-200/70 dark:border-stone-800 self-start">
            {[
              { key: 'all', label: '全部', count: comments.length },
              { key: 'pending', label: '待审核', count: pendingCount },
              { key: 'approved', label: '已通过', count: approvedCount }
            ].map(tab => {
              const active = filter === tab.key
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setFilter(tab.key)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-all ${
                    active
                      ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 shadow-xs'
                      : 'text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`tabular-nums text-[11px] px-1.5 py-0.5 rounded-full ${
                      active
                        ? 'bg-stone-100 dark:bg-stone-700 text-stone-700 dark:text-stone-200'
                        : 'text-stone-400 dark:text-stone-500'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              )
            })}
          </div>

          <input
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="搜索昵称、文章或内容…"
            className="w-full sm:w-56 h-9 px-3.5 text-xs rounded-xl border border-stone-200/90 dark:border-stone-800 bg-white/80 dark:bg-stone-900/60 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none focus:border-stone-500 dark:focus:border-stone-500 transition-colors"
          />
        </div>

        {/* Empty State */}
        {!loading && visibleComments.length === 0 && (
          <div className="rounded-2xl border border-dashed border-stone-300/80 dark:border-stone-800 py-14 px-6 text-center">
            <p className="text-sm font-medium text-stone-700 dark:text-stone-300">
              {filter === 'pending' ? '没有待审核的评论' : '没有匹配的评论'}
            </p>
            <p className="text-xs text-stone-400 dark:text-stone-500 mt-1">
              {query ? '试试清空搜索关键词查看全部记录' : '新评论提交后会实时出现在这里并发送邮件提醒'}
            </p>
          </div>
        )}

        {/* Comment List */}
        <div className="space-y-4">
          {visibleComments.map(item => {
            const isPending = item.status === 'pending'
            const isBusy = busyId === item.id
            const isConfirmingDelete = confirmDeleteId === item.id

            return (
              <article
                key={item.id}
                className={`rounded-2xl border p-5 transition-colors ${
                  isPending
                    ? 'border-stone-300/90 dark:border-stone-700 bg-white dark:bg-stone-900/65 shadow-[0_2px_12px_rgba(18,14,3,0.03)] dark:shadow-none'
                    : 'border-stone-200/80 dark:border-stone-800 bg-white/70 dark:bg-stone-900/35'
                }`}
              >
                {/* Card Top Meta */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-full shrink-0 bg-stone-100 dark:bg-stone-800 border border-stone-200/70 dark:border-stone-700 flex items-center justify-center text-xs font-semibold text-stone-700 dark:text-stone-200">
                      {getInitial(item.author)}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-stone-900 dark:text-stone-100 truncate">
                          {item.author}
                        </span>
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium ${
                            isPending
                              ? 'bg-amber-100/90 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200'
                              : 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                          }`}
                        >
                          {isPending ? '待审核' : '已公开'}
                        </span>
                      </div>
                      <div className="flex items-center gap-2.5 flex-wrap text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                        {item.email && <span>{item.email}</span>}
                        {item.website && (
                          <a
                            href={item.website}
                            target="_blank"
                            rel="noopener noreferrer nofollow"
                            className="underline decoration-stone-300 dark:decoration-stone-600 underline-offset-2 hover:text-stone-900 dark:hover:text-stone-100 truncate max-w-[220px]"
                          >
                            {item.website.replace(/^https?:\/\//, '')}
                          </a>
                        )}
                      </div>
                    </div>
                  </div>

                  <time className="text-xs tabular-nums text-stone-400 dark:text-stone-500 shrink-0">
                    {formatDate(item.created_at, BLOG.lang)}
                  </time>
                </div>

                {/* Article Chip */}
                <div className="mt-3">
                  <a
                    href={`/${item.slug}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs bg-stone-100/80 dark:bg-stone-800/80 text-stone-600 dark:text-stone-300 hover:text-stone-950 dark:hover:text-white transition-colors"
                  >
                    <span className="text-stone-400 dark:text-stone-500">文章</span>
                    <span className="font-medium truncate max-w-[260px] sm:max-w-[420px]">
                      {item.page_title || item.slug}
                    </span>
                    <span aria-hidden="true">↗</span>
                  </a>
                </div>

                {/* Comment Content */}
                <p className="mt-3.5 text-[15px] leading-7 text-stone-800 dark:text-stone-200 whitespace-pre-wrap break-words">
                  {item.content}
                </p>

                {/* Action Footer */}
                <div className="mt-4 pt-3.5 border-t border-stone-100 dark:border-stone-800/80 flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    {isPending
                      ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleAction(item.id, 'approve')}
                        className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-xs font-medium bg-stone-900 text-[#FDFDF3] dark:bg-stone-100 dark:text-stone-950 hover:bg-stone-800 dark:hover:bg-white active:scale-[0.98] disabled:opacity-50 cursor-pointer transition-all"
                      >
                        <CheckIcon />
                        {isBusy ? '处理中…' : '审核通过'}
                      </button>
                        )
                      : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleAction(item.id, 'pending')}
                        className="inline-flex items-center h-8 px-3 rounded-lg text-xs font-medium border border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 disabled:opacity-50 cursor-pointer transition-colors"
                      >
                        {isBusy ? '处理中…' : '撤回为待审核'}
                      </button>
                        )}
                  </div>

                  {isConfirmingDelete
                    ? (
                    <div className="inline-flex items-center gap-1.5 bg-red-50 dark:bg-red-950/40 border border-red-200/80 dark:border-red-900/60 px-2.5 py-1 rounded-lg">
                      <span className="text-xs text-red-700 dark:text-red-300 mr-1">
                        确认删除？
                      </span>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleAction(item.id, 'delete')}
                        className="h-6 px-2.5 rounded-md text-xs font-medium bg-red-600 text-white hover:bg-red-700 disabled:opacity-50 cursor-pointer transition-colors"
                      >
                        {isBusy ? '删除中…' : '确认'}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmDeleteId('')}
                        className="h-6 px-2 rounded-md text-xs text-stone-600 dark:text-stone-300 hover:bg-stone-200/70 dark:hover:bg-stone-800 cursor-pointer transition-colors"
                      >
                        取消
                      </button>
                    </div>
                      )
                    : (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setConfirmDeleteId(item.id)}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50 cursor-pointer transition-colors"
                    >
                      <TrashIcon />
                      删除
                    </button>
                      )}
                </div>
              </article>
            )
          })}
        </div>
      </div>
    </Container>
  )
}
