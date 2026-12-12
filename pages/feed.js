import { getAllPosts } from '@/lib/notion'
import { generateRss } from '@/lib/rss'

export async function getServerSideProps ({ res }) {
  res.setHeader('Content-Type', 'application/rss+xml; charset=utf-8')
  res.setHeader(
    'Cache-Control',
    'public, max-age=3600, s-maxage=28800, stale-while-revalidate=604800'
  )
  const posts = await getAllPosts({ includePages: false })
  const latestPosts = posts.slice(0, 10)
  const xmlFeed = generateRss(latestPosts)
  res.write(xmlFeed)
  res.end()
  return {
    props: {}
  }
}

const feed = () => null
export default feed
