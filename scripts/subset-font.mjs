/**
 * 生成按站点用字裁剪的网站字体子集。
 *
 * 流程：扫描站点源文本（content / layouts / data / i18n / 前端 JS / hugo.toml）
 * → 收集字符集 → 与源字体 cmap 求交集 → 调用 subset-font 输出 woff2
 * → 写入 assets/fonts/lxgw-site.woff2，由 Hugo 在构建时 fingerprint 并内联 @font-face。
 *
 * 之所以扫描源文件而不是 public/：字体必须在 hugo build 之前产出，
 * 而 public 正是 hugo 的产物，扫描 public 会形成循环依赖。
 *
 * 源字体较大（约 26MB），下载后缓存在 .cache/fonts/，CI 每次构建只需下载一次。
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'
import subsetFont from 'subset-font'
import { openSync } from 'fontkit'

const ROOT = process.cwd()
const SOURCE_URL =
  'https://github.com/lxgw/LxgwWenKai-Screen/releases/download/v1.530/LXGWWenKaiScreen.ttf'
const SOURCE_CACHE = join(ROOT, '.cache', 'fonts', 'LXGWWenKaiScreen.ttf')
const OUTPUT = join(ROOT, 'assets', 'fonts', 'lxgw-site.woff2')

// 只扫描会出现在页面上的文本来源；生成物目录（public/resources/node_modules）必须跳过。
const SCAN_DIRS = [
  'content',
  'layouts',
  'data',
  'i18n',
  'assets/js',
  'themes/aiovtue/layouts',
  'themes/aiovtue/assets/js',
  'static/js',
]
const SCAN_FILES = ['hugo.toml']
const TEXT_EXTENSIONS = new Set(['.md', '.html', '.xml', '.toml', '.js', '.json', '.yaml', '.yml', '.txt'])

function* walk(dir) {
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      yield* walk(full)
    } else if (TEXT_EXTENSIONS.has(extname(entry.name).toLowerCase())) {
      yield full
    }
  }
}

function collectCodePoints() {
  const codePoints = new Set()
  for (const dir of SCAN_DIRS) {
    for (const file of walk(join(ROOT, dir))) {
      const text = readFileSync(file, 'utf8')
      for (const char of text) {
        const cp = char.codePointAt(0)
        if (cp >= 0x20 && cp !== 0x7f) codePoints.add(cp)
      }
    }
  }
  for (const file of SCAN_FILES) {
    const full = join(ROOT, file)
    if (!existsSync(full)) continue
    for (const char of readFileSync(full, 'utf8')) {
      const cp = char.codePointAt(0)
      if (cp >= 0x20 && cp !== 0x7f) codePoints.add(cp)
    }
  }
  return codePoints
}

async function ensureSourceFont() {
  if (existsSync(SOURCE_CACHE) && statSync(SOURCE_CACHE).size > 20 * 1024 * 1024) {
    return readFileSync(SOURCE_CACHE)
  }
  console.log('[font] downloading source font (about 26MB) ...')
  const res = await fetch(SOURCE_URL, { redirect: 'follow' })
  if (!res.ok) throw new Error(`font download failed: HTTP ${res.status}`)
  const buffer = Buffer.from(await res.arrayBuffer())
  mkdirSync(dirname(SOURCE_CACHE), { recursive: true })
  writeFileSync(SOURCE_CACHE, buffer)
  return buffer
}

function toText(codePoints) {
  // 按码位升序拼接，保证字体表稳定，生成的 woff2 hash 可复现。
  return [...codePoints].sort((a, b) => a - b).map((cp) => String.fromCodePoint(cp)).join('')
}

const sourceBuffer = await ensureSourceFont()
const font = openSync(SOURCE_CACHE)
const supported = new Set(font.characterSet)
const requested = collectCodePoints()

const covered = new Set()
const missing = []
for (const cp of requested) {
  if (supported.has(cp)) covered.add(cp)
  else missing.push(cp)
}

const text = toText(covered)
const woff2 = await subsetFont(sourceBuffer, text, { targetFormat: 'woff2' })
mkdirSync(dirname(OUTPUT), { recursive: true })
writeFileSync(OUTPUT, woff2)

const cjkCount = [...covered].filter((cp) => cp >= 0x4e00 && cp <= 0x9fff).length
const missingPreview = missing
  .slice(0, 20)
  .map((cp) => `${String.fromCodePoint(cp)}(U+${cp.toString(16).toUpperCase()})`)
  .join(' ')

console.log(
  `[font] subset ${covered.size} glyphs (${cjkCount} CJK) -> ${(woff2.length / 1024).toFixed(1)}KB`,
)
if (missing.length) {
  console.log(`[font] ${missing.length} chars not in source font (fallback to system font): ${missingPreview}`)
}
