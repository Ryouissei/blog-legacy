import { getAllPosts, getAllTagsFromPosts } from '@/lib/notion'
import SearchLayout from '@/layouts/search'
import BLOG from '@/blog.config'

export default function Tag ({ tags, posts, currentTag }) {
  const postCount = posts?.length ?? 0
  return (
    <SearchLayout
      tags={tags}
      posts={posts}
      currentTag={currentTag}
      title={currentTag ? `#${currentTag} - ${BLOG.title}` : undefined}
      description={
        currentTag
          ? `觉论中带有「${currentTag}」标签的文章，共 ${postCount} 篇。`
          : undefined
      }
      slug={currentTag ? `tag/${encodeURIComponent(currentTag)}` : undefined}
    />
  )
}

export async function getStaticProps ({ params }) {
  const currentTag = params.tag
  const posts = await getAllPosts({ includePages: false })
  const tags = getAllTagsFromPosts(posts)
  const filteredPosts = posts.filter(
    post => post && post.tags && post.tags.includes(currentTag)
  )
  return {
    props: {
      tags,
      posts: filteredPosts,
      currentTag
    },
    revalidate: 604800
  }
}

export async function getStaticPaths () {
  const posts = await getAllPosts({ includePages: false })
  const tags = getAllTagsFromPosts(posts)
  return {
    paths: Object.keys(tags).map(tag => ({ params: { tag } })),
    fallback: true
  }
}
