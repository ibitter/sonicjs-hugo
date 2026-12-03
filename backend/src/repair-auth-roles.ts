/**
 * 一次性修复：部分账号的 auth_user.role 被写成了 RBAC 角色的文档 id
 * （如 role-admin），而核心的 requireRole 和后台侧边栏都按角色名
 * （admin / editor / viewer）判断，结果管理员被判成访客，左侧只剩
 * 「内容 / 集合」。这里把已知的 role-* id 投影回角色名。
 *
 * RBAC 的真正授权数据在 rbac_user_roles 文档里，这条列只是兼容旧逻辑的投影。
 */
const FLAG_KEY = 'migration:auth-role-names-v1'

type Env = {
  DB: D1Database
  CACHE_KV: KVNamespace
}

let doneInThisIsolate = false

export async function repairAuthRoleNames(env: Env): Promise<void> {
  if (doneInThisIsolate) return
  try {
    if (await env.CACHE_KV.get(FLAG_KEY)) {
      doneInThisIsolate = true
      return
    }

    const mapping: Array<[string, string]> = [
      ['admin', 'role-admin'],
      ['editor', 'role-editor'],
      ['viewer', 'role-viewer'],
      ['authenticated', 'role-authenticated'],
    ]
    let updated = 0
    for (const [name, id] of mapping) {
      const result = await env.DB.prepare(
        'UPDATE auth_user SET role = ?, updated_at = ? WHERE role = ?',
      )
        .bind(name, Date.now(), id)
        .run()
      updated += result.meta?.changes ?? 0
    }

    await env.CACHE_KV.put(FLAG_KEY, '1')
    doneInThisIsolate = true
    console.log('[migration] auth_user.role normalized:', updated)
  } catch (error) {
    console.error('[migration] auth role normalization failed', error)
  }
}
