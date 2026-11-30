/**
 * 从 SonicJS 公开 API 同步后台「项目」集合：
 *   1. 生成 data/projects.yaml（首页 / 项目列表页的卡片数据）
 *   2. 生成 content/projects/<slug>.md（每个项目的详情页，正文来自「项目详情」编辑器）
 *
 * 用法：
 *   node scripts/sync-projects.mjs
 *   SONICJS_PROJECTS_API_URL=https://your-worker.workers.dev/api/projects node scripts/sync-projects.mjs
 *
 * 保护策略：API 不可用、返回结构异常或后台一个项目都没有时，
 * 保留现有的 data/projects.yaml，并返回 0 让构建继续。
 * 确实要清空时设置 ALLOW_EMPTY_PROJECTS=1。
 */
import { mkdir, readFile, readdir, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { extractFirstImage } from './content-images.mjs'

const API_URL = process.env.SONICJS_PROJECTS_API_URL ?? 'https://blog.ibit.qzz.io/api/projects'
const DATA_FILE = path.resolve('data', 'projects.yaml')
const CONTENT_DIR = path.resolve('content', 'projects')
const INDEX_FILE = path.join(CONTENT_DIR, '_index.md')

const HEADER = `# 由 scripts/sync-projects.mjs 从 SonicJS 后台「项目」集合生成，请勿手改。
# 字段：name / summary / status / stack / cover / repo / demo / link
`

const str = (value) => (typeof value === 'string' ? value.trim() : '')

/** 技术栈：数组或逗号分隔字符串。 */
function toList(value) {
  if (Array.isArray(value)) return value.map((item) => str(item)).filter(Boolean)
  if (typeof value === 'string') {
    return value.split(/[,，]/).map((item) => item.trim()).filter(Boolean)
  }
  return []
}

/** 媒体字段可能是字符串路径，也可能是 { url / key } 对象。 */
function toMedia(value) {
  if (typeof value === 'string') return value.trim()
  if (value && typeof value === 'object') {
    return str(value.url) || str(value.src) || str(value.key)
  }
  return ''
}

/** 名称 / 简介等纯文本字段。 */
function toText(value) {
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number') return String(value)
  return ''
}

function toOrder(value) {
  const num = Number(value)
  return Number.isFinite(num) && value !== '' && value !== null ? num : null
}

/** 详情页路径：优先用后台 slug，其次由名称生成，保留中文。 */
function toSlug(raw, name, fallbackId) {
  const source = str(raw) || name
  const slug = source
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^\w\u4e00-\u9fff-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
  return slug || `project-${String(fallbackId ?? '').replace(/\W/g, '')}`
}

/** 只保留 YYYY-MM-DD。 */
function toDate(value) {
  const date = new Date(value ?? Date.now())
  return Number.isNaN(date.getTime()) ? new Date().toISOString().slice(0, 10) : date.toISOString().slice(0, 10)
}

/** 毫秒时间戳，仅用于排序；无法解析时退回当前时间。 */
function toTime(value) {
  const date = new Date(value ?? Date.now())
  return Number.isNaN(date.getTime()) ? Date.now() : date.getTime()
}

function toYaml(items) {
  const lines = [HEADER.trimEnd(), '']
  for (const item of items) {
    lines.push(`- name: ${JSON.stringify(item.name)}`)
    lines.push(`  date: ${JSON.stringify(item.date)}`)
    if (item.summary) lines.push(`  summary: ${JSON.stringify(item.summary)}`)
    if (item.status) lines.push(`  status: ${JSON.stringify(item.status)}`)
    if (item.stack.length) {
      lines.push(`  stack: [${item.stack.map((tag) => JSON.stringify(tag)).join(', ')}]`)
    }
    if (item.cover) lines.push(`  cover: ${JSON.stringify(item.cover)}`)
    if (item.repo) lines.push(`  repo: ${JSON.stringify(item.repo)}`)
    if (item.demo) lines.push(`  demo: ${JSON.stringify(item.demo)}`)
    if (item.link) lines.push(`  link: ${JSON.stringify(item.link)}`)
    lines.push(`  url: ${JSON.stringify(item.url)}`)
    lines.push('')
  }
  return `${lines.join('\n').trimEnd()}\n`
}

/** 生成单个项目的 Markdown 文件（front matter + 详情正文）。 */
function toPage(item) {
  const front = [
    '---',
    `title: ${JSON.stringify(item.name)}`,
    `date: ${item.date}`,
  ]
  if (item.summary) front.push(`summary: ${JSON.stringify(item.summary)}`)
  if (item.status) front.push(`status: ${JSON.stringify(item.status)}`)
  if (item.stack.length) {
    // 页面参数用复数 stacks：Hugo taxonomy 配置是 stack = 'stacks'，front matter 键取 plural。
    front.push(`stacks: [${item.stack.map((tag) => JSON.stringify(tag)).join(', ')}]`)
  }
  if (item.cover) front.push(`cover: ${JSON.stringify(item.cover)}`)
  if (item.repo) front.push(`repo: ${JSON.stringify(item.repo)}`)
  if (item.demo) front.push(`demo: ${JSON.stringify(item.demo)}`)
  if (item.order !== null) front.push(`order: ${item.order}`)
  front.push(`url: ${JSON.stringify(item.url)}`)
  front.push('---', '')
  return `${front.join('\n')}\n${item.content}\n`
}

function mapItem(raw) {
  const data = raw?.data ?? {}
  const name = toText(data.name ?? raw?.name)
  if (!name) return null
  const slug = toSlug(data.slug ?? raw?.slug, name, raw?.id)
  return {
    name,
    slug,
    summary: toText(data.summary),
    // projectStatus 是现字段名；status 兼容早期字段命名。
    status: toText(data.projectStatus ?? data.status),
    stack: toList(data.stack),
    // 与文章一致：优先后台封面，未设置时取项目详情里的第一张图片。
    cover: toMedia(data.cover) || extractFirstImage(data.content),
    repo: toText(data.repo),
    demo: toText(data.demo),
    link: toText(data.link),
    content: toText(data.content),
    // 与文章同步保持一致：优先发布时间，其次创建时间，最后更新时间。
    date: toDate(raw?.published_at ?? raw?.created_at ?? raw?.updated_at),
    ts: toTime(raw?.published_at ?? raw?.created_at ?? raw?.updated_at),
    order: toOrder(data.order),
    url: `/projects/${slug}/`,
  }
}

/** 按发布时间降序（最新发布在前）；时间相同再按手动 order 升序。 */
function sortItems(items) {
  return items.slice().sort((a, b) => {
    if (b.ts !== a.ts) return b.ts - a.ts
    const ao = a.order === null ? Number.POSITIVE_INFINITY : a.order
    const bo = b.order === null ? Number.POSITIVE_INFINITY : b.order
    return ao - bo
  })
}

/** 生成每个项目的详情页，并清理后台已删除项目留下的旧文件。 */
async function syncPages(items) {
  await mkdir(CONTENT_DIR, { recursive: true })
  const keep = new Set()
  for (const item of items) {
    const filename = `${item.slug}.md`
    const file = path.join(CONTENT_DIR, filename)
    keep.add(filename)
    const markdown = toPage(item)
    const current = await readFile(file, 'utf8').catch(() => '')
    if (current !== markdown) await writeFile(file, markdown, 'utf8')
  }

  const existing = await readdir(CONTENT_DIR).catch(() => [])
  for (const filename of existing) {
    if (!filename.endsWith('.md')) continue
    if (filename === '_index.md' || keep.has(filename)) continue
    await unlink(path.join(CONTENT_DIR, filename))
  }
  return items.length
}

async function main() {
  let payload
  try {
    const response = await fetch(API_URL)
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    payload = await response.json()
  } catch (error) {
    console.warn(`[projects] 无法读取 ${API_URL}：${error.message}，保留现有 ${path.relative(process.cwd(), DATA_FILE)}`)
    return
  }

  if (!Array.isArray(payload?.data)) {
    console.warn('[projects] API 返回结构异常（缺少 data 数组），保留现有 data/projects.yaml')
    return
  }

  const items = sortItems(payload.data.map(mapItem).filter(Boolean))

  if (items.length === 0 && process.env.ALLOW_EMPTY_PROJECTS !== '1') {
    const existing = await readFile(DATA_FILE, 'utf8').catch(() => '')
    const hasEntries = /^\s*-\s+name:/m.test(existing)
    if (hasEntries) {
      console.warn('[projects] 后台暂无项目，保留现有 data/projects.yaml（清空请设置 ALLOW_EMPTY_PROJECTS=1）')
      return
    }
  }

  // 名称可能生成相同 slug，这里去重后同步到卡片 url。
  const used = new Set()
  for (const item of items) {
    let slug = item.slug
    let suffix = 2
    while (used.has(slug)) slug = `${item.slug}-${suffix++}`
    used.add(slug)
    item.slug = slug
    item.url = `/projects/${slug}/`
  }

  const yaml = toYaml(items)
  const current = await readFile(DATA_FILE, 'utf8').catch(() => '')
  if (current !== yaml) {
    await mkdir(path.dirname(DATA_FILE), { recursive: true })
    await writeFile(DATA_FILE, yaml, 'utf8')
  }

  await syncPages(items)
  console.log(`[projects] 已同步 ${items.length} 个项目（data/projects.yaml + content/projects/*.md）`)
}

main().catch((error) => {
  console.error('[projects] 同步异常：', error)
  process.exitCode = 1
})
