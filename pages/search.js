import { getAllPosts, getAllTagsFromPosts } from '@/lib/notion'
import SearchLayout from '@/layouts/search'
import BLOG from '@/blog.config'

export default function search ({ tags, posts }) {
  return (
    <SearchLayout
      tags={tags}
      posts={posts}
      title={`搜索 - ${BLOG.title}`}
      description={`在${BLOG.title}中搜索文章与标签。`}
      slug="search"
      noindex
    />
  )
}

export async function getStaticProps () {
  const posts = await getAllPosts({ includePages: false })
  const tags = getAllTagsFromPosts(posts)
  return {
    props: {
      tags,
      posts
    },
    revalidate: 604800
  }
}
