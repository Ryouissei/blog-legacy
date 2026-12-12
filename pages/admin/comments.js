import { useCallback, useEffect, useState } from 'react'
import Container from '@/components/Container'
import BLOG from '@/blog.config'
import formatDate from '@/lib/formatDate'

const STORAGE_KEY = 'blog_comment_admin_token'

export default function AdminCommentsPage () {
  const [token, setToken] = useState('')
  const [inputToken, setInputToken] = useState('')
  const [comments, setComments] = useState([])
  const [filter, setFilter] = useState('all')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const loadComments = useCallback(async (authToken) => {
    if (!authToken) return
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
    } catch (err) {
      setError(err.message || '加载失败')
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
    window.sessionStorage.setItem(STORAGE_KEY, trimmed)
    setToken(trimmed)
    setInputToken('')
    await loadComments(trimmed)
  }

  const handleLogout = () => {
    window.sessionStorage.removeItem(STORAGE_KEY)
    setToken('')
    setComments([])
    setError('')
  }

  const handleAction = async (id, action) => {
    if (action === 'delete' && !window.confirm('确认永久删除这条评论（及其回复）吗？')) {
      return
    }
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
      await loadComments(token)
    } catch (err) {
      setError(err.message || '操作失败')
    }
  }

  const pendingCount = comments.filter(c => c.status === 'pending').length
  const approvedCount = comments.filter(c => c.status === 'approved').length
  const visibleComments = filter === 'all'
    ? comments
    : comments.filter(c => c.status === filter)

  return (
    <Container
      title={`评论管理 - ${BLOG.title}`}
      description="评论审核与管理"
      slug="admin/comments"
      noindex
    >
      <div className="py-4">
        <div className="flex items-center justify-between mb-6">
          <h1 className="text-2xl font-bold text-black dark:text-white">评论管理</h1>
          {token && (
            <div className="flex items-center gap-3 text-sm">
              <button
                type="button"
                onClick={() => loadComments(token)}
                className="cursor-pointer underline text-gray-600 dark:text-gray-300"
              >
                刷新
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="cursor-pointer underline text-gray-600 dark:text-gray-300"
              >
                退出
              </button>
            </div>
          )}
        </div>

        {error && (
          <p className="mb-4 text-sm text-red-600 dark:text-red-400">{error}</p>
        )}

        {!token
          ? (
          <form onSubmit={handleLogin} className="max-w-sm space-y-3">
            <p className="text-sm text-gray-600 dark:text-gray-400">
              请输入 Cloudflare Worker 中配置的 <code>COMMENT_ADMIN_SECRET</code>：
            </p>
            <input
              type="password"
              required
              value={inputToken}
              onChange={e => setInputToken(e.target.value)}
              placeholder="管理员密钥"
              className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-gray-700 rounded bg-white dark:bg-black/20 text-black dark:text-gray-100"
            />
            <button
              type="submit"
              className="px-4 py-2 text-sm font-medium rounded bg-black text-white dark:bg-gray-100 dark:text-black cursor-pointer"
            >
              进入管理
            </button>
          </form>
            )
          : (
          <>
            <div className="flex gap-2 mb-5 text-sm">
              {[
                { key: 'all', label: `全部 (${comments.length})` },
                { key: 'pending', label: `待审核 (${pendingCount})` },
                { key: 'approved', label: `已通过 (${approvedCount})` }
              ].map(tab => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setFilter(tab.key)}
                  className={`px-3 py-1.5 rounded border cursor-pointer ${
                    filter === tab.key
                      ? 'bg-black text-white border-black dark:bg-gray-100 dark:text-black dark:border-gray-100'
                      : 'border-gray-300 dark:border-gray-700 text-gray-600 dark:text-gray-300'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {loading && <p className="text-sm text-gray-500">加载中…</p>}

            {!loading && visibleComments.length === 0 && (
              <p className="text-sm text-gray-500 dark:text-gray-400">暂无评论。</p>
            )}

            <div className="space-y-4">
              {visibleComments.map(item => (
                <div
                  key={item.id}
                  className="p-4 rounded border border-gray-200 dark:border-gray-800 bg-white/60 dark:bg-black/20"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap text-xs text-gray-500 dark:text-gray-400">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`px-2 py-0.5 rounded font-medium ${
                          item.status === 'pending'
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                            : 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300'
                        }`}
                      >
                        {item.status === 'pending' ? '待审核' : '已通过'}
                      </span>
                      <span className="font-medium text-black dark:text-gray-100">
                        {item.author}
                      </span>
                      {item.email && <span>{item.email}</span>}
                      {item.website && (
                        <a
                          href={item.website}
                          target="_blank"
                          rel="noopener noreferrer nofollow"
                          className="underline"
                        >
                          {item.website}
                        </a>
                      )}
                    </div>
                    <time>{formatDate(item.created_at, BLOG.lang)}</time>
                  </div>

                  <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                    文章：
                    <a
                      href={`/${item.slug}`}
                      target="_blank"
                      rel="noreferrer"
                      className="underline"
                    >
                      {item.page_title || item.slug}
                    </a>
                  </p>

                  <p className="mt-3 text-sm leading-6 text-gray-800 dark:text-gray-200 whitespace-pre-wrap break-words">
                    {item.content}
                  </p>

                  <div className="mt-3 flex gap-2 text-xs">
                    {item.status === 'pending'
                      ? (
                      <button
                        type="button"
                        onClick={() => handleAction(item.id, 'approve')}
                        className="px-3 py-1.5 rounded bg-black text-white dark:bg-gray-100 dark:text-black cursor-pointer"
                      >
                        审核通过
                      </button>
                        )
                      : (
                      <button
                        type="button"
                        onClick={() => handleAction(item.id, 'pending')}
                        className="px-3 py-1.5 rounded border border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-300 cursor-pointer"
                      >
                        撤回为待审核
                      </button>
                        )}
                    <button
                      type="button"
                      onClick={() => handleAction(item.id, 'delete')}
                      className="px-3 py-1.5 rounded bg-red-600 text-white cursor-pointer"
                    >
                      删除
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </>
            )}
      </div>
    </Container>
  )
}
