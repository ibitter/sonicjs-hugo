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
 * 提取正文中的第一张图片，用于未单独设置封面时的兜底封面。
 * 兼容三种正文格式：Lexical JSON、HTML <img>、Markdown ![](…)。
 */
export function extractFirstImage(content) {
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
