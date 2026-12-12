import BLOG from '@/blog.config'
import { NotionAPI } from 'notion-client'

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))
const CACHE_TTL_MS = 60 * 1000
const MAX_CACHE_ENTRIES = 50
const blocksCache = new Map()
const inFlightBlocks = new Map()

export async function getPostBlocks (id) {
  const now = Date.now()
  const cached = blocksCache.get(id)
  if (cached && now - cached.createdAt < CACHE_TTL_MS) {
    return cached.data
  }

  const pending = inFlightBlocks.get(id)
  if (pending) {
    return pending
  }

  const requestPromise = fetchPostBlocksUncached(id, now).finally(() => {
    inFlightBlocks.delete(id)
  })
  inFlightBlocks.set(id, requestPromise)
  return requestPromise
}

async function fetchPostBlocksUncached (id, now) {
  const authToken = BLOG.notionAccessToken || null
  const api = new NotionAPI({ authToken })
  const maxRetries = 10
  let retries = 0
  while (retries < maxRetries) {
    try {
      const pageBlock = await api.getPage(id)
      if (blocksCache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = blocksCache.keys().next().value
        blocksCache.delete(oldestKey)
      }
      blocksCache.set(id, { data: pageBlock, createdAt: now })
      return pageBlock
    } catch (err) {
      if ((err.status === 429 || err.status === 502 || err.status === 503) && retries < maxRetries) {
        const delay = Math.pow(2, retries) * 2500 + Math.random() * 1000
        console.warn(`Notion error ${err.status}, retrying in ${Math.round(delay / 1000)}s... (${retries + 1}/${maxRetries})`)
        await sleep(delay)
        retries++
        continue
      }
      throw err
    }
  }
  return null
}
