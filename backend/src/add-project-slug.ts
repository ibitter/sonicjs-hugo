/**
 * 一次性修复：早期项目集合没有 slug 字段，历史文档的 documents.slug 列为空，
 * data JSON 里也没有 slug。现在集合补上了 slug 字段（required），需要把
 * 现有项目的 slug 从 name 生成并回填到两个位置。
 *
 * 用中文转拼音的 slugify（同 admin-chinese-slug），保证中文项目名也能生成
 * 可用 slug，且与后端保存时的处理一致。
 */
import { pinyin } from 'pinyin-pro'

const FLAG_KEY = 'migration:projects-add-slug-v1'

type Env = {
  DB: D1Database
  CACHE_KV: KVNamespace
}

let doneInThisIsolate = false

function toAsciiSlug(text: string): string {
  if (!text) return ''
  const romanized = pinyin(text, {
    toneType: 'none',
    type: 'array',
    nonZh: 'consecutive',
  }).join(' ')
  return romanized
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .substring(0, 100)
}

export async function addSlugToLegacyProjects(env: Env): Promise<void> {
  if (doneInThisIsolate) return
  try {
    if (await env.CACHE_KV.get(FLAG_KEY)) {
      doneInThisIsolate = true
      return
    }

    // 取所有 project 类型、slug 缺失的文档
    const rows = await env.DB.prepare(
      `SELECT id, slug, data
         FROM documents
        WHERE tenant_id = 'default'
          AND deleted_at IS NULL
          AND type_id = (SELECT id FROM document_types WHERE name = 'project')
          AND (slug IS NULL OR slug = '' OR json_extract(data, '$.slug') IS NULL)`,
    ).all()

    let updated = 0
    const used = new Set<string>()

    for (const row of rows.results) {
      let data: Record<string, unknown> = {}
      try {
        const raw = typeof row.data === 'string' ? row.data : ''
        data = raw ? JSON.parse(raw) : {}
      } catch {
        data = {}
      }

      const name = typeof data.name === 'string' ? data.name.trim() : ''
      const base = toAsciiSlug(name) || `project-${String(row.id).slice(-6)}`

      // 查重：documents 表已有的 + 本批次刚生成的
      let finalSlug = base
      let suffix = 2
      while (used.has(finalSlug)) {
        finalSlug = `${base}-${suffix++}`
      }
      used.add(finalSlug)

      const slugInDb = row.slug || ''
      const slugInJson = (data.slug as string | undefined) || ''

      if (slugInDb === finalSlug && slugInJson === finalSlug) continue

      data.slug = finalSlug
      await env.DB.prepare(
        `UPDATE documents
            SET slug = ?, data = ?
          WHERE id = ?`,
      )
        .bind(finalSlug, JSON.stringify(data), row.id)
        .run()
      updated++
    }

    await env.CACHE_KV.put(FLAG_KEY, '1')
    doneInThisIsolate = true
    console.log('[migration] projects slug backfilled:', updated)
  } catch (error) {
    console.error('[migration] projects slug backfill failed', error)
  }
}
