/**
 * 确保 easy-mdx（EasyMDE 编辑器）插件已安装并激活。
 *
 * 背景：content 字段用 type: 'easymde'，但核心只有在 easy-mdx 插件 active 时
 * 才渲染 EasyMDE，否则回退成普通 textarea。该插件 is_core=false，不会随核心
 * 自动安装，所以本地开发库 / 全新环境里默认是缺失的。这里在请求入口做一次
 * 幂等兜底：没有就插一行，有但 inactive 就改成 active，行结构与核心
 * PluginService.installPlugin / activatePlugin 完全一致。
 *
 * 注意：isPluginActive 有 isolate 级缓存，冷启动时本函数先于任何渲染执行，
 * 因此首次查询即命中 active；若运行中改库需等 isolate 回收或重新部署。
 */

let easyMdxEnsured = false

export async function ensureEasyMdxActive(db: D1Database): Promise<void> {
  if (easyMdxEnsured) return
  easyMdxEnsured = true
  try {
    const existing = await db
      .prepare(
        `SELECT id, json_extract(data, '$.status') AS status FROM documents
           WHERE slug = 'easy-mdx' AND type_id = 'plugin' AND tenant_id = 'default'
             AND is_current_draft = 1 AND deleted_at IS NULL`,
      )
      .first<{ id: string; status: string | null }>()

    const now = Math.floor(Date.now() / 1000)

    if (!existing) {
      const id = crypto.randomUUID()
      const data = JSON.stringify({
        name: 'easy-mdx',
        displayName: 'EasyMDE Editor',
        description: 'Markdown editor (EasyMDE) for content fields',
        version: '1.0.0',
        author: 'SonicJS',
        category: 'editor',
        icon: '📝',
        status: 'active',
        isCore: false,
        settings: {},
        permissions: [],
        dependencies: [],
        activatedAt: now,
      })
      await db
        .prepare(
          `INSERT INTO documents
             (id, root_id, type_id, version_number, is_current_draft, is_published, status,
              parent_root_id, slug, title, tenant_id, locale, translation_group_id,
              data, metadata, created_at, updated_at)
           VALUES (?, ?, 'plugin', 1, 1, 1, 'published',
              '', ?, ?, 'default', '', '',
              ?, '{}', ?, ?)`,
        )
        .bind(id, id, 'easy-mdx', 'EasyMDE Editor', data, now, now)
        .run()
    } else if (existing.status !== 'active') {
      await db
        .prepare(
          `UPDATE documents
             SET data = json_set(data, '$.status', 'active', '$.activatedAt', ?, '$.errorMessage', null),
                 updated_at = ?
           WHERE slug = 'easy-mdx' AND type_id = 'plugin' AND tenant_id = 'default'
             AND is_current_draft = 1 AND deleted_at IS NULL`,
        )
        .bind(now, now)
        .run()
    }

    // 与核心 activatePlugin 保持一致：同步 plugins 表（该表可能不存在，忽略错误）。
    try {
      await db.prepare(`UPDATE plugins SET status = 'active' WHERE id = ?`).bind('easy-mdx').run()
    } catch {
      /* plugins 表在部分环境不存在 */
    }
  } catch (err) {
    easyMdxEnsured = false // 失败则下次请求重试
    console.error('[ensure-easymde] failed:', err)
  }
}
