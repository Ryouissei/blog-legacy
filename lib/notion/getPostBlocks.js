import BLOG from '@/blog.config'
import { NotionAPI } from 'notion-client'

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))

function toUuid (id) {
  const clean = String(id || '').replace(/-/g, '')
  if (clean.length !== 32) return id
  return `${clean.slice(0, 8)}-${clean.slice(8, 12)}-${clean.slice(12, 16)}-${clean.slice(16, 20)}-${clean.slice(20)}`
}
const CACHE_TTL_MS = 60 * 1000
const FETCH_TIMEOUT_MS = 15 * 1000
const MAX_CACHE_ENTRIES = 50
const NOTION_VERSION = '2026-03-11'
const blocksCache = new Map()
const inFlightBlocks = new Map()

export function clearBlocksCache (id) {
  if (id) {
    blocksCache.delete(id)
    blocksCache.delete(toUuid(id))
  } else {
    blocksCache.clear()
  }
}

function getOfficialNotionToken () {
  if (BLOG.notionApiToken) return BLOG.notionApiToken
  if (
    BLOG.notionAccessToken?.startsWith('secret_') ||
    BLOG.notionAccessToken?.startsWith('ntn_')
  ) {
    return BLOG.notionAccessToken
  }
  return null
}

async function fetchNotionWithRetry (url, token, maxRetries = 6) {
  let retries = 0
  while (retries < maxRetries) {
    const response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        'Notion-Version': NOTION_VERSION
      },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
    })

    if (
      (response.status === 429 ||
        response.status === 502 ||
        response.status === 503 ||
        response.status === 504) &&
      retries < maxRetries - 1
    ) {
      const retryAfter = Number(response.headers.get('retry-after'))
      const delay = retryAfter > 0
        ? retryAfter * 1000
        : Math.pow(2, retries) * 1000 + Math.random() * 500
      await response.body?.cancel().catch(() => {})
      await sleep(delay)
      retries++
      continue
    }

    if (!response.ok) {
      const text = await response.text()
      throw new Error(`Notion API error ${response.status} for ${url}: ${text}`)
    }

    return response.json()
  }
}

async function fetchBlockChildren (blockId, token) {
  const results = []
  let startCursor
  do {
    const cursorParam = startCursor ? `&start_cursor=${encodeURIComponent(startCursor)}` : ''
    const data = await fetchNotionWithRetry(
      `https://api.notion.com/v1/blocks/${blockId}/children?page_size=100${cursorParam}`,
      token
    )
    results.push(...(data.results || []))
    startCursor = data.has_more ? data.next_cursor : undefined
  } while (startCursor)
  return results
}

function convertRichText (richText = []) {
  if (!Array.isArray(richText) || richText.length === 0) return []
  return richText.map(item => {
    if (item.type === 'equation') {
      return ['‣', [['e', item.equation?.expression || item.plain_text || '']]]
    }

    const text = item.plain_text ?? ''
    const decorations = []
    const ann = item.annotations || {}
    if (ann.bold) decorations.push(['b'])
    if (ann.italic) decorations.push(['i'])
    if (ann.strikethrough) decorations.push(['s'])
    if (ann.underline) decorations.push(['_'])
    if (ann.code) decorations.push(['c'])
    if (ann.color && ann.color !== 'default') decorations.push(['h', ann.color])

    const href = item.href || item.text?.link?.url
    if (href) decorations.push(['a', href])

    return decorations.length > 0 ? [text, decorations] : [text]
  })
}

function stripNotionFileQuery (url) {
  if (!url) return ''
  try {
    const parsed = new URL(url)
    if (
      parsed.hostname.endsWith('.amazonaws.com') &&
      parsed.searchParams.has('X-Amz-Signature')
    ) {
      return `${parsed.origin}${parsed.pathname}`
    }
  } catch {}
  return url
}

function normalizeCodeLanguage (language = '') {
  if (!language) return 'plain text'
  if (language.toLowerCase() === 'mermaid') return 'Mermaid'
  return language
}

function convertBlock (apiBlock, parentId, childIds, recordMap) {
  const id = apiBlock.id
  const data = apiBlock[apiBlock.type] || {}
  const base = {
    id,
    version: 1,
    parent_id: parentId,
    parent_table: 'block',
    alive: true,
    created_time: apiBlock.created_time ? Date.parse(apiBlock.created_time) : Date.now(),
    last_edited_time: apiBlock.last_edited_time ? Date.parse(apiBlock.last_edited_time) : Date.now()
  }

  if (childIds.length > 0) {
    base.content = childIds
  }

  const format = {}
  if (data.color && data.color !== 'default') {
    format.block_color = data.color
  }

  const properties = {}

  switch (apiBlock.type) {
    case 'paragraph': {
      base.type = 'text'
      const title = convertRichText(data.rich_text)
      if (title.length > 0) properties.title = title
      break
    }
    case 'heading_1':
    case 'heading_2':
    case 'heading_3': {
      const typeMap = {
        heading_1: 'header',
        heading_2: 'sub_header',
        heading_3: 'sub_sub_header'
      }
      base.type = typeMap[apiBlock.type]
      properties.title = convertRichText(data.rich_text)
      if (data.is_toggleable) format.toggleable = true
      break
    }
    case 'bulleted_list_item': {
      base.type = 'bulleted_list'
      properties.title = convertRichText(data.rich_text)
      break
    }
    case 'numbered_list_item': {
      base.type = 'numbered_list'
      properties.title = convertRichText(data.rich_text)
      break
    }
    case 'to_do': {
      base.type = 'to_do'
      properties.title = convertRichText(data.rich_text)
      properties.checked = data.checked ? [['Yes']] : [['No']]
      break
    }
    case 'toggle': {
      base.type = 'toggle'
      const title = convertRichText(data.rich_text)
      properties.title = title.length > 0 ? title : [['']]
      break
    }
    case 'quote': {
      base.type = 'quote'
      properties.title = convertRichText(data.rich_text)
      break
    }
    case 'callout': {
      base.type = 'callout'
      properties.title = convertRichText(data.rich_text)
      if (data.icon?.type === 'emoji') {
        format.page_icon = data.icon.emoji
      } else if (data.icon?.type === 'external') {
        format.page_icon = data.icon.external?.url
      } else if (data.icon?.type === 'file') {
        format.page_icon = stripNotionFileQuery(data.icon.file?.url)
      }
      break
    }
    case 'code': {
      base.type = 'code'
      const plainCode = (data.rich_text || []).map(part => part?.plain_text || '').join('')
      properties.title = [[plainCode]]
      properties.language = [[normalizeCodeLanguage(data.language)]]
      const caption = convertRichText(data.caption)
      if (caption.length > 0) properties.caption = caption
      break
    }
    case 'divider': {
      base.type = 'divider'
      break
    }
    case 'equation': {
      base.type = 'equation'
      properties.title = [[data.expression || '']]
      break
    }
    case 'image': {
      base.type = 'image'
      const rawUrl = data.type === 'file' ? data.file?.url : data.external?.url
      const imageUrl = data.type === 'file' ? stripNotionFileQuery(rawUrl) : (rawUrl || '')
      if (imageUrl) {
        properties.source = [[imageUrl]]
        format.display_source = imageUrl
      }
      const caption = convertRichText(data.caption)
      if (caption.length > 0) properties.caption = caption
      break
    }
    case 'video':
    case 'audio':
    case 'file':
    case 'pdf': {
      base.type = apiBlock.type
      const mediaUrl = data.type === 'file' ? data.file?.url : data.external?.url
      if (mediaUrl) {
        properties.source = [[mediaUrl]]
        format.display_source = mediaUrl
        recordMap.signed_urls[id] = mediaUrl
      }
      if (apiBlock.type === 'file') {
        properties.title = [[data.name || mediaUrl || 'File']]
      }
      const caption = convertRichText(data.caption)
      if (caption.length > 0) properties.caption = caption
      break
    }
    case 'bookmark': {
      base.type = 'bookmark'
      if (data.url) {
        properties.link = [[data.url]]
        const caption = convertRichText(data.caption)
        properties.title = caption.length > 0 ? caption : [[data.url]]
      }
      break
    }
    case 'embed': {
      base.type = 'embed'
      if (data.url) {
        properties.source = [[data.url]]
        format.display_source = data.url
      }
      const caption = convertRichText(data.caption)
      if (caption.length > 0) properties.caption = caption
      break
    }
    case 'column_list': {
      base.type = 'column_list'
      break
    }
    case 'column': {
      base.type = 'column'
      if (typeof data.width_ratio === 'number') {
        format.column_ratio = data.width_ratio
      }
      break
    }
    case 'table': {
      base.type = 'table'
      const width = data.table_width || 0
      format.table_block_column_order = Array.from({ length: width }, (_, i) => `col_${i}`)
      format.table_block_column_header = Boolean(data.has_column_header)
      format.table_block_row_header = Boolean(data.has_row_header)
      break
    }
    case 'table_row': {
      base.type = 'table_row'
      const cells = data.cells || []
      cells.forEach((cell, i) => {
        properties[`col_${i}`] = convertRichText(cell)
      })
      break
    }
    case 'table_of_contents': {
      base.type = 'table_of_contents'
      break
    }
    case 'child_page': {
      base.type = 'page'
      properties.title = [[data.title || '']]
      break
    }
    case 'synced_block': {
      base.type = 'transclusion_container'
      break
    }
    default: {
      base.type = 'text'
      if (Array.isArray(data.rich_text) && data.rich_text.length > 0) {
        properties.title = convertRichText(data.rich_text)
      }
      break
    }
  }

  if (Object.keys(properties).length > 0) base.properties = properties
  if (Object.keys(format).length > 0) base.format = format

  return base
}

async function fetchOfficialPostBlocks (pageId, token) {
  const rootId = toUuid(pageId)
  const rootBlock = {
    id: rootId,
    version: 1,
    type: 'page',
    properties: { title: [['']] },
    content: [],
    parent_id: '',
    parent_table: 'space',
    alive: true
  }
  const recordMap = {
    block: {
      // Root page must be the first key because NotionRenderer uses Object.keys(recordMap.block)[0]
      [rootId]: {
        role: 'reader',
        value: rootBlock
      }
    },
    collection: {},
    collection_view: {},
    notion_user: {},
    collection_query: {},
    signed_urls: {}
  }

  async function processChildren (parentId) {
    const children = await fetchBlockChildren(parentId, token)
    const childIds = []

    for (const child of children) {
      let nestedChildIds = []
      if (
        child.has_children &&
        child.type !== 'child_page' &&
        child.type !== 'child_database'
      ) {
        nestedChildIds = await processChildren(child.id)
      } else if (
        child.type === 'synced_block' &&
        child.synced_block?.synced_from?.block_id
      ) {
        nestedChildIds = await processChildren(child.synced_block.synced_from.block_id)
      }

      const converted = convertBlock(child, parentId, nestedChildIds, recordMap)
      recordMap.block[child.id] = {
        role: 'reader',
        value: converted
      }
      childIds.push(child.id)
    }

    return childIds
  }

  rootBlock.content = await processChildren(rootId)
  return recordMap
}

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
  const officialToken = getOfficialNotionToken()
  if (officialToken) {
    const recordMap = await fetchOfficialPostBlocks(id, officialToken)
    if (blocksCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = blocksCache.keys().next().value
      blocksCache.delete(oldestKey)
    }
    blocksCache.set(id, { data: recordMap, createdAt: now })
    return recordMap
  }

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
