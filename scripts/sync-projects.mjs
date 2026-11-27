/**
 * 从 SonicJS 公开 API 同步后台「项目」集合到 Hugo 的 data/projects.yaml。
 *
 * 用法：
 *   node scripts/sync-projects.mjs
 *   SONICJS_PROJECTS_API_URL=https://your-worker.workers.dev/api/projects node scripts/sync-projects.mjs
 *
 * 保护策略：API 不可用、返回结构异常或后台一个项目都没有时，
 * 保留现有的 data/projects.yaml，并返回 0 让构建继续。
 * 确实要清空时设置 ALLOW_EMPTY_PROJECTS=1。
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'

const API_URL = process.env.SONICJS_PROJECTS_API_URL ?? 'https://blog.ibit.qzz.io/api/projects'
const DATA_FILE = path.resolve('data', 'projects.yaml')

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

function toYaml(items) {
  const lines = [HEADER.trimEnd(), '']
  for (const item of items) {
    lines.push(`- name: ${JSON.stringify(item.name)}`)
    if (item.summary) lines.push(`  summary: ${JSON.stringify(item.summary)}`)
    if (item.status) lines.push(`  status: ${JSON.stringify(item.status)}`)
    if (item.stack.length) {
      lines.push(`  stack: [${item.stack.map((tag) => JSON.stringify(tag)).join(', ')}]`)
    }
    if (item.cover) lines.push(`  cover: ${JSON.stringify(item.cover)}`)
    if (item.repo) lines.push(`  repo: ${JSON.stringify(item.repo)}`)
    if (item.demo) lines.push(`  demo: ${JSON.stringify(item.demo)}`)
    if (item.link) lines.push(`  link: ${JSON.stringify(item.link)}`)
    lines.push('')
  }
  return `${lines.join('\n').trimEnd()}\n`
}

function mapItem(raw) {
  const data = raw?.data ?? {}
  const name = toText(data.name ?? raw?.name)
  if (!name) return null
  return {
    name,
    summary: toText(data.summary),
    status: toText(data.status),
    stack: toList(data.stack),
    cover: toMedia(data.cover),
    repo: toText(data.repo),
    demo: toText(data.demo),
    link: toText(data.link),
    order: toOrder(data.order),
  }
}

/** 有 order 的按数值升序在前，其余保持 API 原有顺序。 */
function sortItems(items) {
  const ordered = items.filter((item) => item.order !== null).sort((a, b) => a.order - b.order)
  const rest = items.filter((item) => item.order === null)
  return [...ordered, ...rest]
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

  const yaml = toYaml(items)
  const current = await readFile(DATA_FILE, 'utf8').catch(() => '')
  if (current === yaml) {
    console.log(`[projects] 无变化，共 ${items.length} 个项目`)
    return
  }

  await mkdir(path.dirname(DATA_FILE), { recursive: true })
  await writeFile(DATA_FILE, yaml, 'utf8')
  console.log(`[projects] 已同步 ${items.length} 个项目到 ${path.relative(process.cwd(), DATA_FILE)}`)
}

main().catch((error) => {
  console.error('[projects] 同步异常：', error)
  process.exitCode = 1
})
