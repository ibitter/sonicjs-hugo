/**
 * 轻量 PV/UV 统计接口（Worker + D1）。
 *
 *   POST /api/stats/hit   { path }  记录一次访问，返回最新计数
 *   GET  /api/stats?path=/xxx/      只读取计数
 *
 * 设计要点：
 * - PV：每次命中 +1；
 * - UV：对「IP + UA + 日期 + salt」做 SHA-256，按天去重，原始 IP/UA 不落库；
 * - 日期按 Asia/Shanghai 划分，跨天自然重置今日数据；
 * - 表在 isolate 内懒创建（CREATE TABLE IF NOT EXISTS），无需额外迁移步骤；
 * - 口径：site（全站）与 page（单页）两套，各自记总量与按天；
 * - 接口公开（访客可用），只做自增与读取，不接受任意 SQL/写字段。
 */

type StatsEnv = {
  DB: D1Database
  STATS_SALT?: string
}

const TABLES_SQL = [
  `CREATE TABLE IF NOT EXISTS blog_stats_totals (
     scope TEXT NOT NULL,
     path TEXT NOT NULL,
     pv INTEGER NOT NULL DEFAULT 0,
     uv INTEGER NOT NULL DEFAULT 0,
     PRIMARY KEY (scope, path)
   )`,
  `CREATE TABLE IF NOT EXISTS blog_stats_daily (
     day TEXT NOT NULL,
     scope TEXT NOT NULL,
     path TEXT NOT NULL,
     pv INTEGER NOT NULL DEFAULT 0,
     uv INTEGER NOT NULL DEFAULT 0,
     PRIMARY KEY (day, scope, path)
   )`,
  `CREATE TABLE IF NOT EXISTS blog_stats_visitors (
     day TEXT NOT NULL,
     scope TEXT NOT NULL,
     path TEXT NOT NULL,
     visitor TEXT NOT NULL,
     PRIMARY KEY (day, scope, path, visitor)
   )`,
  // 防刷：同一访客 + 同一路径每分钟最多记 1 次 PV。
  `CREATE TABLE IF NOT EXISTS blog_stats_rate (
     minute INTEGER NOT NULL,
     visitor TEXT NOT NULL,
     path TEXT NOT NULL,
     PRIMARY KEY (minute, visitor, path)
   )`,
]

/** 常见爬虫 / 监控 / 脚本 UA，命中后只读不计数。 */
const BOT_UA =
  /(bot|crawler|spider|slurp|bingpreview|headless|lighthouse|pingdom|uptime|monitor|preview|curl|wget|python-requests|axios|node-fetch|go-http-client|okhttp|java\/|scrapy|ahrefs|semrush|facebookexternalhit|telegrambot|discordbot|twitterbot|linkedinbot|applebot|yandex|baiduspider|sogou|360spider)/i

export function isBotUserAgent(ua: string): boolean {
  return !ua.trim() || BOT_UA.test(ua)
}

let schemaReady: Promise<void> | null = null

function ensureSchema(db: D1Database): Promise<void> {
  if (!schemaReady) {
    schemaReady = db
      .batch(TABLES_SQL.map((sql) => db.prepare(sql)))
      .then(() => undefined)
      .catch((error) => {
        // 失败时清空缓存，下次请求重试。
        schemaReady = null
        throw error
      })
  }
  return schemaReady
}

/** 按 Asia/Shanghai 计算日期（YYYY-MM-DD）。 */
export function shanghaiDay(now: number = Date.now()): string {
  return new Date(now + 8 * 3600 * 1000).toISOString().slice(0, 10)
}

/** 只保留路径部分，去掉查询串/哈希与域名，限制长度。 */
export function normalizePath(raw: unknown): string {
  let value = typeof raw === 'string' ? raw.trim() : ''
  if (!value) return '/'
  try {
    if (/^https?:\/\//i.test(value)) value = new URL(value).pathname
  } catch {
    // 非法 URL 按原字符串处理
  }
  value = value.split('#')[0].split('?')[0]
  if (!value.startsWith('/')) value = `/${value}`
  return value.slice(0, 256) || '/'
}

async function hashVisitor(ip: string, ua: string, day: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`${ip}|${ua}|${day}|${salt}`)
  const digest = await crypto.subtle.digest('SHA-256', data)
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

type CountPair = { pv: number; uv: number }

type PageCount = CountPair & { today: CountPair }

type StatsRow = { scope: string; path: string; pv: number; uv: number }

async function readCounts(
  db: D1Database,
  path: string,
  day: string,
): Promise<{ site: CountPair; today: CountPair; page?: PageCount }> {
  const where = `(scope = 'site' AND path = '/') OR (scope = 'page' AND path = ?)`
  const [totals, daily] = await Promise.all([
    db.prepare(`SELECT scope, path, pv, uv FROM blog_stats_totals WHERE ${where}`).bind(path).all<StatsRow>(),
    db.prepare(`SELECT scope, path, pv, uv FROM blog_stats_daily WHERE day = ? AND (${where})`).bind(day, path).all<StatsRow>(),
  ])

  const find = (rows: StatsRow[], scope: string) =>
    rows.find((row) => row.scope === scope) ?? { scope, path: '', pv: 0, uv: 0 }

  const siteTotal = find(totals.results ?? [], 'site')
  const siteToday = find(daily.results ?? [], 'site')
  const result: { site: CountPair; today: CountPair; page?: PageCount } = {
    site: { pv: Number(siteTotal.pv) || 0, uv: Number(siteTotal.uv) || 0 },
    today: { pv: Number(siteToday.pv) || 0, uv: Number(siteToday.uv) || 0 },
  }
  if (path !== '/') {
    const pageTotal = find(totals.results ?? [], 'page')
    const pageToday = find(daily.results ?? [], 'page')
    result.page = {
      pv: Number(pageTotal.pv) || 0,
      uv: Number(pageTotal.uv) || 0,
      today: { pv: Number(pageToday.pv) || 0, uv: Number(pageToday.uv) || 0 },
    }
  }
  return result
}

/**
 * 统计路由入口：命中返回 Response，否则返回 null 交给后续路由。
 */
export async function handleStatsRequest(request: Request, env: StatsEnv): Promise<Response | null> {
  const url = new URL(request.url)
  if (url.pathname !== '/api/stats' && url.pathname !== '/api/stats/hit') return null

  const headers = new Headers({
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })

  try {
    await ensureSchema(env.DB)
    const day = shanghaiDay()

    if (url.pathname === '/api/stats' && request.method === 'GET') {
      const path = normalizePath(url.searchParams.get('path'))
      const data = await readCounts(env.DB, path, day)
      return new Response(JSON.stringify({ path, date: day, ...data }), { headers })
    }

    if (url.pathname === '/api/stats/hit' && request.method === 'POST') {
      let body: { path?: unknown } = {}
      try {
        body = (await request.json()) as { path?: unknown }
      } catch {
        body = {}
      }
      // 优先用请求头里的 path（防止被当成统计其他路径），其次用 body。
      const path = normalizePath(url.searchParams.get('path') ?? body.path)

      const ip = request.headers.get('cf-connecting-ip') ?? '0.0.0.0'
      const ua = request.headers.get('user-agent') ?? ''

      // 爬虫 / 监控 / 空 UA：只返回当前计数，不写入。
      if (isBotUserAgent(ua)) {
        const data = await readCounts(env.DB, path, day)
        return new Response(JSON.stringify({ path, date: day, counted: false, reason: 'bot', ...data }), {
          headers,
        })
      }

      const salt = env.STATS_SALT ?? 'sonicjs-blog-stats'
      const visitor = await hashVisitor(ip, ua, day, salt)

      // 2) 防刷：同一访客 + 同一路径每分钟最多计数一次。
      const minute = Math.floor(Date.now() / 60000)
      const gate = await env.DB.prepare(
        `INSERT INTO blog_stats_rate (minute, visitor, path) VALUES (?, ?, ?)
         ON CONFLICT(minute, visitor, path) DO NOTHING`,
      )
        .bind(minute, visitor, path)
        .run()
      if ((gate.meta?.changes ?? 0) === 0) {
        const data = await readCounts(env.DB, path, day)
        return new Response(
          JSON.stringify({ path, date: day, counted: false, reason: 'rate-limited', ...data }),
          { headers },
        )
      }

      // 顺手清理 2 天前的频控记录（低频触发，失败不影响主流程）。
      if (Math.random() < 0.02) {
        void env.DB.prepare('DELETE FROM blog_stats_rate WHERE minute < ?')
          .bind(minute - 2880)
          .run()
          .catch(() => undefined)
      }

      // 1) 先按天去重写 visitor，判断这次是否是新访客（site / page 各一份）
      const visitorResults = await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO blog_stats_visitors (day, scope, path, visitor) VALUES (?, 'site', '/', ?)
           ON CONFLICT(day, scope, path, visitor) DO NOTHING`,
        ).bind(day, visitor),
        env.DB.prepare(
          `INSERT INTO blog_stats_visitors (day, scope, path, visitor) VALUES (?, 'page', ?, ?)
           ON CONFLICT(day, scope, path, visitor) DO NOTHING`,
        ).bind(day, path, visitor),
      ])
      const siteNew = (visitorResults[0]?.meta?.changes ?? 0) > 0 ? 1 : 0
      const pageNew = (visitorResults[1]?.meta?.changes ?? 0) > 0 ? 1 : 0

      // 2) PV 必然 +1，UV 仅在新访客时 +1
      const statements = [
        env.DB.prepare(
          `INSERT INTO blog_stats_totals (scope, path, pv, uv) VALUES ('site', '/', 1, ?)
           ON CONFLICT(scope, path) DO UPDATE SET pv = pv + 1, uv = uv + excluded.uv`,
        ).bind(siteNew),
        env.DB.prepare(
          `INSERT INTO blog_stats_daily (day, scope, path, pv, uv) VALUES (?, 'site', '/', 1, ?)
           ON CONFLICT(day, scope, path) DO UPDATE SET pv = pv + 1, uv = uv + excluded.uv`,
        ).bind(day, siteNew),
      ]
      if (path !== '/') {
        statements.push(
          env.DB.prepare(
            `INSERT INTO blog_stats_totals (scope, path, pv, uv) VALUES ('page', ?, 1, ?)
             ON CONFLICT(scope, path) DO UPDATE SET pv = pv + 1, uv = uv + excluded.uv`,
          ).bind(path, pageNew),
          env.DB.prepare(
            `INSERT INTO blog_stats_daily (day, scope, path, pv, uv) VALUES (?, 'page', ?, 1, ?)
             ON CONFLICT(day, scope, path) DO UPDATE SET pv = pv + 1, uv = uv + excluded.uv`,
          ).bind(day, path, pageNew),
        )
      }
      await env.DB.batch(statements)

      const data = await readCounts(env.DB, path, day)
      return new Response(JSON.stringify({ path, date: day, counted: true, ...data }), { headers })
    }

    return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405, headers })
  } catch (error) {
    console.error('[stats]', error)
    return new Response(JSON.stringify({ error: 'Stats unavailable' }), { status: 500, headers })
  }
}
