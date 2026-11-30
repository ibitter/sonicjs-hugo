/**
 * 一次性修复：早期「项目」集合把自定义字段命名为 status，和文档发布状态同名，
 * 结果项目被存成「维护中 / 已归档 / 计划中」，公开 API（只返回已发布文档）
 * 查不到，前端一直显示兜底数据。
 *
 * 字段已改名为 projectStatus，这里把历史文档的发布状态补回 published。
 * 用 KV 标记保证只执行一次。
 */
const FLAG_KEY = 'migration:projects-status-published-v4'

type Env = {
  DB: D1Database
  CACHE_KV: KVNamespace
}

let doneInThisIsolate = false

export async function repairProjectsStatus(env: Env): Promise<void> {
  if (doneInThisIsolate) return
  try {
    if (await env.CACHE_KV.get(FLAG_KEY)) {
      doneInThisIsolate = true
      return
    }
    const result = await env.DB.prepare(
      `UPDATE documents
          SET status = 'published',
              is_published = 1,
              is_current_draft = 1,
              published_at = COALESCE(published_at, ?)
        WHERE tenant_id = 'default'
          AND deleted_at IS NULL
          AND type_id = (SELECT id FROM document_types WHERE name = 'project')
          AND (
            is_published = 0
            OR is_current_draft = 0
            OR status IN ('维护中', '已归档', '计划中', 'draft')
            OR json_extract(data, '$.status') IS NOT NULL
          )`,
    )
      .bind(Date.now())
      .run()
    await env.CACHE_KV.put(FLAG_KEY, '1')
    doneInThisIsolate = true
    console.log('[migration] projects status repaired:', result.meta?.changes ?? 0)
  } catch (error) {
    console.error('[migration] projects status repair failed', error)
  }
}
