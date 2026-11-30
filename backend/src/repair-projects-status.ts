/**
 * 一次性修复：早期「项目」集合把自定义字段命名为 status，覆盖了 content.status
 * 这条核心发布状态列，导致项目被存成「维护中 / 已归档 / 计划中」，公开 API
 * （只返回 status = published）查不到，前端一直是兜底数据。
 *
 * 字段已改名为 projectStatus，这里把历史行的发布状态补回 published。
 * 用 KV 标记保证只执行一次。
 */
const FLAG_KEY = 'migration:projects-status-published-v1'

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
      `UPDATE content
         SET status = 'published',
             published_at = COALESCE(published_at, ?)
       WHERE collection_id = 'project'
         AND (
           status IN ('维护中', '已归档', '计划中')
           OR json_extract(data, '$.status') IN ('维护中', '已归档', '计划中')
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
