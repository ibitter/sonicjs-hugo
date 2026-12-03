/**
 * 分页拉取公开 API 的全部条目。
 *
 * GET /api/:collection 默认只返回 50 条（上限 1000），同步脚本此前只请求一次，
 * 超过 50 条的文章/项目会被截断，随后又被“清理本地多余文件”的逻辑删除。
 * 这里按 limit + offset 循环拉取，并按 id 去重，避免分页期间数据变化导致重复。
 */
const PAGE_SIZE = 1000
const MAX_PAGES = 100

export async function fetchAllItems(apiUrl, { pageSize = PAGE_SIZE } = {}) {
  const items = []
  const seen = new Set()

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const url = new URL(apiUrl)
    url.searchParams.set('limit', String(pageSize))
    url.searchParams.set('offset', String(page * pageSize))

    const response = await fetch(url)
    if (!response.ok) throw new Error(`HTTP ${response.status} (${url.pathname})`)

    const payload = await response.json()
    if (!Array.isArray(payload?.data)) {
      throw new Error('API 返回结构异常：缺少 data 数组')
    }

    let added = 0
    for (const item of payload.data) {
      const key = String(item?.rootId ?? item?.id ?? item?.slug ?? '')
      if (key && seen.has(key)) continue
      if (key) seen.add(key)
      items.push(item)
      added += 1
    }

    // 不满一页说明已经到底；整页都是重复数据也停止，避免服务端忽略 offset 时死循环。
    if (payload.data.length < pageSize || added === 0) break
  }

  return items
}
