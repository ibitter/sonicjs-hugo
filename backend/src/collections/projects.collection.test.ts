import { describe, expect, it } from 'vitest'
import projectsCollection from './projects.collection'

describe('projects collection', () => {
  it('requires project name and slug', () => {
    expect(projectsCollection.schema.required).toEqual(['name', 'slug'])
    expect(projectsCollection.schema.properties.name.required).toBe(true)
    expect(projectsCollection.schema.properties.slug.required).toBe(true)
  })

  it('uses the slug field type so the admin editor shows Regenerate from title', () => {
    expect(projectsCollection.schema.properties.slug.type).toBe('slug')
    expect(projectsCollection.schema.properties.slug.title).toBe('URL Slug')
  })

  it('exposes the card fields used by the homepage', () => {
    const properties = projectsCollection.schema.properties
    for (const key of ['summary', 'projectStatus', 'stack', 'cover', 'repo', 'demo', 'link', 'slug']) {
      expect(properties).toHaveProperty(key)
    }
  })

  it('does not shadow the core publish status column', () => {
    expect(projectsCollection.schema.properties).not.toHaveProperty('status')
    expect(projectsCollection.listFields).toContain('projectStatus')
  })

  it('uses the EasyMDE editor for project details', () => {
    expect(projectsCollection.schema.properties.content.type).toBe('easymde')
    expect(projectsCollection.schema.properties.content.title).toBe('项目详情')
  })

  it('allows public read access', () => {
    expect(projectsCollection.access?.public).toContain('read')
  })
})
