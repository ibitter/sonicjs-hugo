import { describe, expect, it } from 'vitest'
import blogPostsCollection from './blog-posts.collection'

describe('blog post collection', () => {
  it('defines the required publishing fields', () => {
    expect(blogPostsCollection.schema.required).toEqual([
      'title',
      'slug',
      'content',
      'author',
    ])
    expect(blogPostsCollection.schema.properties.slug.type).toBe('slug')
  })

  it('allows public read access', () => {
    expect(blogPostsCollection.access?.public).toContain('read')
  })
})
