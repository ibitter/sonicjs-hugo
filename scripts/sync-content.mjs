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

/** 在 Lexical 节点树里找第一个 image 节点的 src。 */
function findLexicalImage(node) {
  if (!node || typeof node !== 'object') return ''
  if (node.type === 'image' && typeof node.src === 'string' && node.src.trim()) {
    return node.src.trim()
  }
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      const found = findLexicalImage(child)
      if (found) return found
    }
  }
  return ''
}

/**
 * 提取正文中的第一张图片，用于文章未单独设置封面时的兜底封面。
 * 兼容三种正文格式：Lexical JSON、HTML <img>、Markdown ![](…)。
 */
function extractFirstImage(content) {
  if (typeof content !== 'string' || !content.trim()) return ''
  const text = content.trim()

  // Lexical JSON（SonicJS 富文本编辑器存储格式）
  if (text.startsWith('{')) {
    try {
      const found = findLexicalImage(JSON.parse(text)?.root ?? JSON.parse(text))
      if (found) return found
    } catch {
      // 不是合法 JSON，继续按 HTML / Markdown 处理
    }
  }

  // HTML 正文：<img src="...">（排除 data-src 之类的属性）
  const htmlMatch = text.match(/<img\b[^>]*?\ssrc\s*=\s*["']([^"']+)["']/i)
  if (htmlMatch) return htmlMatch[1].trim()

  // Markdown 正文：![alt](url)，兼容 EasyMDE 产生的 “! [ alt ] ( url )” 空格写法
  const mdMatch = text.match(/!\s*\[[^\]]*\]\s*\(\s*<?([^)\s>]+)>?/)
  if (mdMatch) return mdMatch[1].trim()

  return ''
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

/** 分类为单选字符串；标签为字符串数组，兼容逗号分隔的输入。 */
function toTags(value) {
  if (Array.isArray(value)) return value.map((tag) => String(tag).trim()).filter(Boolean)
  if (typeof value === 'string') {
    return value.split(/[,，]/).map((tag) => tag.trim()).filter(Boolean)
  }
  return []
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

  if (!Array.isArray(payload?.data)) {
    console.error('SonicJS API 返回结构异常：缺少 data 数组，已中止同步（未删除任何文件）。')
    process.exit(1)
  }

  const items = payload.data
  await mkdir(CONTENT_DIR, { recursive: true })

  const written = new Set()

  for (const item of items) {
    const data = item?.data ?? {}
    const slug = String(item.slug ?? data.slug ?? item.id)
    const title = String(data.title ?? item.title ?? slug)
    const author = typeof data.author === 'string' ? data.author : ''
    // 封面图来自后台媒体库（通常是 /files/<r2Key>），写入 Hugo 的 cover 字段。
    // 未单独设置封面时，退而取正文里的第一张图片，避免首页卡片都落到默认图。
    const cover =
      (typeof data.cover === 'string' ? data.cover.trim() : '') ||
      extractFirstImage(data.content)
    const summary = typeof data.excerpt === 'string' ? data.excerpt : ''
    const category = typeof data.category === 'string' ? data.category.trim() : ''
    const tags = toTags(data.tags)
    const body = toMarkdownBody(data.content)

    const frontMatter = [
      '---',
      `title: ${JSON.stringify(title)}`,
      `date: ${toIsoDate(item)}`,
      `slug: ${JSON.stringify(slug)}`,
    ]
    if (author) frontMatter.push(`author: ${JSON.stringify(author)}`)
    if (cover) frontMatter.push(`cover: ${JSON.stringify(cover)}`)
    if (summary) frontMatter.push(`summary: ${JSON.stringify(summary)}`)
    if (category) frontMatter.push(`categories: ${JSON.stringify([category])}`)
    if (tags.length) frontMatter.push(`tags: ${JSON.stringify(tags)}`)
    frontMatter.push('draft: false', '---', '')

    const fileName = `${slug.replace(/[^a-zA-Z0-9._-]/g, '-')}.md`
    await writeFile(path.join(CONTENT_DIR, fileName), frontMatter.join('\n') + body + '\n', 'utf8')
    written.add(fileName)
  }

  // 保护：API 正常返回但没有任何文章时，避免误删本地全部文章。
  if (items.length === 0 && process.env.ALLOW_EMPTY_SYNC !== '1') {
    const existing = await readdir(CONTENT_DIR).catch(() => [])
    const published = existing.filter((file) => file.endsWith('.md') && file !== '_index.md')
    if (published.length > 0) {
      console.error(`API 返回 0 篇文章，但本地已有 ${published.length} 篇，已中止以避免清空站点。`)
      console.error('确认要清空时，请设置 ALLOW_EMPTY_SYNC=1 后重试。')
      process.exit(1)
    }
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
