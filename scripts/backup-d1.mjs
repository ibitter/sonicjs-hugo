/**
 * D1 数据库备份：逐表导出为 JSON（博客库 + Twikoo 评论库）。
 *
 * 为什么不直接用 `wrangler d1 export`：
 * SonicJS 的 documents_fts 是 FTS5 虚拟表，官方 export 命令遇到虚拟表会直接报错
 * （cannot export databases with virtual tables）。这里跳过 FTS 及其影子表，
 * 只导出业务数据，恢复时由迁移脚本重建表结构。
 *
 * 两个库：
 *   - sonicjs-blog-db：博客后台数据（backend/wrangler.toml）
 *   - twikoo-comments：评论数据（twikoo/d1.toml）
 *
 * 用法（仓库根目录）：
 *   node scripts/backup-d1.mjs
 * 需要环境变量：CLOUDFLARE_API_TOKEN、CLOUDFLARE_ACCOUNT_ID（CI 中由 Secrets 提供）
 * 本地使用时依赖 wrangler 的登录状态。
 */

import { execSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'

// 每个库需要能解析 DB 绑定的 wrangler 配置；exclude 用于跳过无法导出的虚拟表。
const TARGETS = [
  { config: 'backend/wrangler.toml', database: 'sonicjs-blog-db', exclude: /^documents_fts/ },
  { config: 'twikoo/d1.toml', database: 'twikoo-comments', exclude: null },
]

const OUTPUT = 'd1-backup.json'

/** 在指定配置下执行一条 SQL 并返回结果行。 */
function query(config, sql) {
  // Windows 下 spawn 不能直接执行 npx.cmd，统一走 shell；SQL 压成单行避免换行问题。
  const oneLine = sql.replace(/\s+/g, ' ').trim().replace(/"/g, '\\"')
  const raw = execSync(
    `npx wrangler d1 execute DB --remote --config ${config} --json --command "${oneLine}"`,
    {
      encoding: 'utf8',
      maxBuffer: 128 * 1024 * 1024,
      env: { ...process.env, CI: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  )

  // wrangler 会在 JSON 前打印横幅，从每个 '[' 尝试解析，取第一个能成功的结果。
  for (let i = raw.indexOf('['); i !== -1; i = raw.indexOf('[', i + 1)) {
    try {
      const parsed = JSON.parse(raw.slice(i))
      const first = Array.isArray(parsed) ? parsed[0] : parsed
      return first?.results ?? []
    } catch {
      // 继续尝试下一个位置
    }
  }
  throw new Error(`无法解析 wrangler 输出：${raw.slice(0, 200)}`)
}

const dump = {
  exportedAt: new Date().toISOString(),
  databases: {},
}

let totalTables = 0
let totalRows = 0

for (const target of TARGETS) {
  console.log(`\n== ${target.database} ==`)

  const tables = query(
    target.config,
    `SELECT name FROM sqlite_master
     WHERE type = 'table'
       AND name NOT LIKE 'sqlite_%'
       AND name NOT LIKE '_cf_%'
     ORDER BY name`,
  )
    .map((row) => row.name)
    .filter((name) => !target.exclude?.test(name))

  if (tables.length === 0) {
    throw new Error(`${target.database} 没有取到任何表，请检查数据库连接`)
  }

  const tablesData = {}
  for (const name of tables) {
    const rows = query(target.config, `SELECT * FROM "${name.replace(/"/g, '""')}"`)
    tablesData[name] = rows
    totalRows += rows.length
    console.log(`${name}: ${rows.length} 行`)
  }

  dump.databases[target.database] = { tables: tablesData }
  totalTables += tables.length
}

writeFileSync(OUTPUT, JSON.stringify(dump))
console.log(`\n已导出 ${TARGETS.length} 个库、${totalTables} 张表、${totalRows} 行 → ${OUTPUT}`)
