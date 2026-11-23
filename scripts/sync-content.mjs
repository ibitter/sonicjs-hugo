/**
 * 从 SonicJS 的公开 API 同步已发布文章到 Hugo 的 content/posts 目录。
 *
 * 用法：
 *   node scripts/sync-content.mjs
 *   SONICJS_API_URL=https://your-worker.workers.dev/api/blog-posts node scripts/sync-content.mjs
 */
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'

const API_URL = process.env.SONICJS_API_URL ?? 'http://127.0.0.1:8787/api/blog-posts'
const CONTENT_DIR = path.resolve('content', 'posts')

/** 把 Lexical JSON 正文降级为纯文本段落。 */
function lexicalToText(raw) {
  const texts = []
  const walk = (node) => {
    if (!node || typeof node !== 'object') return
    if (typeof node.text === 'string') texts.push(node.text)
    if (Array.isArray(node.children)) node.children.forEach(walk)
  }
  walk(raw?.root ?? raw)
  return texts.join('').trim()
}

/** SonicJS 的 content 字段可能是 HTML，也可能是 Lexical JSON。 */
function toMarkdownBody(content) {
  if (typeof content !== 'string' || !content.trim()) return ''
  const trimmed = content.trimStart()
  if (trimmed.startsWith('<')) return content
  try {
    const text = lexicalToText(JSON.parse(content))
    return text || ''
  } catch {
    return content
  }
}

function toIsoDate(item) {
  const raw = item.published_at ?? item.created_at ?? item.updated_at
  if (typeof raw === 'number') return new Date(raw).toISOString()
  if (typeof raw === 'string') {
    const parsed = Date.parse(raw)
    return Number.isNaN(parsed) ? new Date().toISOString() : new Date(parsed).toISOString()
  }
  return new Date().toISOString()
}

async function main() {
  let payload
  try {
    const response = await fetch(API_URL)
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`)
    }
    payload = await response.json()
  } catch (error) {
    console.error(`无法读取 SonicJS API：${API_URL}`)
    console.error(`原因：${error.message}`)
    console.error('请先启动 SonicJS（npm run dev），或设置 SONICJS_API_URL 指向已部署的 Worker。')
    process.exit(1)
  }

  const items = Array.isArray(payload?.data) ? payload.data : []
  await mkdir(CONTENT_DIR, { recursive: true })

  const written = new Set()

  for (const item of items) {
    const data = item?.data ?? {}
    const slug = String(item.slug ?? data.slug ?? item.id)
    const title = String(data.title ?? item.title ?? slug)
    const author = typeof data.author === 'string' ? data.author : ''
    const summary = typeof data.excerpt === 'string' ? data.excerpt : ''
    const body = toMarkdownBody(data.content)

    const frontMatter = [
      '---',
      `title: ${JSON.stringify(title)}`,
      `date: ${toIsoDate(item)}`,
      `slug: ${JSON.stringify(slug)}`,
    ]
    if (author) frontMatter.push(`author: ${JSON.stringify(author)}`)
    if (summary) frontMatter.push(`summary: ${JSON.stringify(summary)}`)
    frontMatter.push('draft: false', '---', '')

    const fileName = `${slug.replace(/[^a-zA-Z0-9._-]/g, '-')}.md`
    await writeFile(path.join(CONTENT_DIR, fileName), frontMatter.join('\n') + body + '\n', 'utf8')
    written.add(fileName)
  }

  // 删除已不在 API 结果中的旧文章，保证本地与后台一致。
  const existing = await readdir(CONTENT_DIR).catch(() => [])
  for (const file of existing) {
    if (file.endsWith('.md') && file !== '_index.md' && !written.has(file)) {
      await rm(path.join(CONTENT_DIR, file))
    }
  }

  console.log(`已同步 ${written.size} 篇文章到 ${path.relative(process.cwd(), CONTENT_DIR)}`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
