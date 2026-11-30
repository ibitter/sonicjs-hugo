import { describe, expect, it } from 'vitest'
import projectsCollection from './projects.collection'

describe('projects collection', () => {
  it('requires only the project name', () => {
    expect(projectsCollection.schema.required).toEqual(['name'])
    expect(projectsCollection.schema.properties.name.required).toBe(true)
  })

  it('exposes the card fields used by the homepage', () => {
    const properties = projectsCollection.schema.properties
    for (const key of ['summary', 'projectStatus', 'stack', 'cover', 'repo', 'demo', 'link']) {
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
