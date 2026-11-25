/**
 * 分类 / 标签的显示名与 URL slug 映射表。
 *
 * 用途：sync-content.mjs 生成 front matter 时，把后台填写的中文分类/标签
 * 转成 URL 友好的 slug，避免出现 /categories/%E6%8A%80%E6%9C%AF/ 这类编码路径。
 *
 * 维护方式：
 * - 新增分类或中文标签时，在下方补一行
 * - 未收录的中文名会原样返回（Hugo 会对 URL 做百分号编码，但页面显示正常）
 * - 纯英文标签无需登记，会自动小写并把空格转成连字符
 */

/** 分类：显示名 → slug。建议单值、总数控制在 5 个以内，保持稳定。 */
export const CATEGORY_MAP = {
  技术: 'tech',
  生活: 'life',
  随笔: 'notes',
  读书: 'reading',
  折腾: 'tinkering',
}

/** 标签：显示名 → slug。比分类自由，按需补充即可。 */
export const TAG_MAP = {
  '前端': 'frontend',
  '后端': 'backend',
  '性能优化': 'performance',
  '踩坑': 'pitfalls',
  '折腾记录': 'tinkering',
  '工具': 'tools',
  '写作': 'writing',
  '读书笔记': 'reading-notes',
  '方法论': 'methodology',
  '思考': 'thoughts',
}

/**
 * 把名称转换成 URL slug。
 * 规则：查表 → 英文转小写并替换空格/下划线为连字符 → 其余原样返回。
 */
export function toSlug(name, map) {
  const value = String(name ?? '').trim()
  if (!value) return ''
  if (map && Object.hasOwn(map, value)) return map[value]
  if (/^[\x20-\x7E]+$/.test(value)) {
    return value.toLowerCase().replace(/[\s_]+/g, '-').replace(/[^a-z0-9-]/g, '')
  }
  return value
}

/** 分类名 → slug */
export function categorySlug(name) {
  return toSlug(name, CATEGORY_MAP)
}

/** 标签名 → slug */
export function tagSlug(name) {
  return toSlug(name, TAG_MAP)
}
