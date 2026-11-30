import { createSonicJSApp, registerCollections, adminApiRoutes } from '@sonicjs-cms/core'
import { handleSlugSuggest, injectAdminChineseSlug } from './admin-chinese-slug'
import { injectAdminEasymdeMedia } from './admin-easymde-media'
import { injectAdminAuthorSelect } from './admin-author-select'
import { stripContentFormRedeclaringScripts } from './admin-content-form-fix'
import { easyMdxPlugin } from './easymde-plugin'
import { injectAdminMediaInsert } from './admin-media-insert'
import blogPostsCollection from './collections/blog-posts.collection'
import projectsCollection from './collections/projects.collection'
import { triggerDeployIfNeeded } from './deploy-hook'
import { ensureEasyMdxActive } from './ensure-plugins'
import { localizeResponse } from './i18n/admin-zh'
import { repairProjectsStatus } from './repair-projects-status'

type Env = {
  DB: D1Database
  MEDIA_BUCKET: R2Bucket
  CACHE_KV: KVNamespace
  BETTER_AUTH_SECRET?: string
  JWT_SECRET?: string
  GITHUB_DISPATCH_TOKEN?: string
  ENVIRONMENT?: string
  CORS_ORIGINS?: string
}

// 集合必须在创建应用前注册。
registerCollections([blogPostsCollection, projectsCollection])

// 核心 adminApiRoutes 没有 GET /admin/api/users 列表，补上它供 author 下拉框使用。
// 追加到 core 导出的 adminApiRoutes 上——它已经自带 requireAuth + requireRole(admin/editor)。
// 权限（后端为强制入口，前端下拉只是镜像）：
//   超级管理员 = role='admin' 或 is_super_admin 标志 → 返回全部活跃用户，可任选作者；
//   其余用户（editor/viewer） → 只返回自己，作者栏只能选自己。
adminApiRoutes.get('/users', async (c) => {
  try {
    const db = c.env.DB
    const currentUser = c.get('user') as
      | { userId?: string; role?: string; isSuperAdmin?: boolean }
      | undefined
    const isSuperAdmin =
      currentUser?.isSuperAdmin === true || currentUser?.role === 'admin'

    type UserRow = {
      id: string
      first_name: string | null
      last_name: string | null
      email: string
      role: string | null
    }
    const toUser = (u: UserRow) => {
      const name = `${u.first_name ?? ''} ${u.last_name ?? ''}`.trim() || u.email
      return { id: u.id, name, email: u.email, role: u.role ?? '' }
    }

    let users: { id: string; name: string; email: string; role: string }[] = []

    if (isSuperAdmin) {
      const search = c.req.query('search') || ''
      const needle = `%${search}%`
      const stmt = db.prepare(`
        SELECT id, first_name, last_name, email, role
        FROM auth_user
        WHERE is_active = 1
          AND (
            ? = ''
            OR email LIKE ?
            OR COALESCE(first_name, '') LIKE ?
            OR COALESCE(last_name, '') LIKE ?
          )
        ORDER BY role ASC, email ASC
      `)
      const rows = await stmt.bind(search, needle, needle, needle).all()
      users = (rows.results ?? []).map((u) => toUser(u as UserRow))
    } else if (currentUser?.userId) {
      const selfId = currentUser.userId
      const row = await db
        .prepare(
          `SELECT id, first_name, last_name, email, role FROM auth_user WHERE id = ? AND is_active = 1 LIMIT 1`,
        )
        .bind(selfId)
        .first()
      if (row) users = [toUser(row as UserRow)]
    }

    return c.json({ data: users, count: users.length })
  } catch (error) {
    console.error('[users list]', error)
    return c.json({ error: 'Failed to list users' }, 500)
  }
})

const app = createSonicJSApp({
  plugins: {
    // 注册 easy-mdx：让它进入核心的 wired 插件集合，避免冷启动时被
    // pruneStaleUserPlugins 当作 stale 停用（详见 easymde-plugin.ts）。
    register: [easyMdxPlugin],
  },
})

const FILES_PREFIX = '/files/'

// 临时诊断（排查项目发布状态问题，确认后删除）。核心的 /api/:collection 路由
// 会吃掉两段路径，所以这里在 app.fetch 之前直接拦截。
async function handleDiagStatus(request: Request, env: Env): Promise<Response | null> {
  if (new URL(request.url).pathname !== '/api/_diag/status') return null
  try {
    const rows = await env.DB.prepare(
      `SELECT t.name AS type_name,
              d.status,
              d.is_published,
              d.is_current_draft,
              (d.deleted_at IS NOT NULL) AS deleted,
              COUNT(*) AS total,
              GROUP_CONCAT(d.slug) AS slugs
         FROM documents d
         LEFT JOIN document_types t ON t.id = d.type_id
        GROUP BY t.name, d.status, d.is_published, d.is_current_draft, deleted
        ORDER BY t.name, d.status`,
    ).all()
    return Response.json({ rows: rows.results })
  } catch (error) {
    return Response.json({ error: String(error) }, { status: 500 })
  }
}

const MIME_BY_EXTENSION: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
  mp4: 'video/mp4',
  webm: 'video/webm',
}

// 媒体库文件对访客公开：把 /files/<key> 映射到 R2 里的对象，
// 这样文章正文和媒体选择器里的 <img src="/files/..."> 都能加载。
async function serveMediaFile(request: Request, env: Env): Promise<Response | null> {
  const { pathname } = new URL(request.url)
  if (!pathname.startsWith(FILES_PREFIX)) return null
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method Not Allowed', { status: 405 })
  }

  let key: string
  try {
    key = decodeURIComponent(pathname.slice(FILES_PREFIX.length))
  } catch {
    return new Response('Bad Request', { status: 400 })
  }
  if (!key || key.includes('..')) return new Response('Not Found', { status: 404 })

  const object = await env.MEDIA_BUCKET.get(key)
  if (!object) return new Response('Not Found', { status: 404 })

  const headers = new Headers()
  const contentType =
    object.httpMetadata?.contentType ??
    MIME_BY_EXTENSION[key.split('.').pop()?.toLowerCase() ?? '']
  if (contentType) headers.set('Content-Type', contentType)
  if (object.httpMetadata?.contentDisposition) {
    headers.set('Content-Disposition', object.httpMetadata.contentDisposition)
  }
  headers.set('Cache-Control', 'public, max-age=31536000, immutable')
  headers.set('ETag', object.httpEtag)

  return new Response(request.method === 'HEAD' ? null : object.body, { headers })
}

// 本应用提供后台与 API；后台页面在出口处做中文改写，访客站点由 Hugo 渲染。
export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const mediaResponse = await serveMediaFile(request, env)
    if (mediaResponse) return mediaResponse

    // 中文标题的 slug 建议接口（拼音转写），需在核心路由之前拦截。
    const slugSuggestion = handleSlugSuggest(request)
    if (slugSuggestion) return slugSuggestion

    const diag = await handleDiagStatus(request, env)
    if (diag) return diag

    // 冷启动时确保 easy-mdx 插件已激活（EasyMDE 编辑器依赖它），必须在核心
    // 渲染前执行，否则 isolate 级的插件状态缓存会把它记成 inactive。
    await ensureEasyMdxActive(env.DB)

    // 一次性把历史项目行被覆盖的发布状态修复为 published（详情见模块注释）。
    await repairProjectsStatus(env)

    const response = await app.fetch(request, env, ctx)
    // 内容发布/更新成功后异步触发静态站点重建，不阻塞当前请求。
    ctx.waitUntil(triggerDeployIfNeeded(request, response, env))
    const localized = await localizeResponse(request, response)
    const withLexicalMedia = await injectAdminMediaInsert(request, localized)
    const withEasymde = await injectAdminEasymdeMedia(request, withLexicalMedia)
    const withAuthorSelect = await injectAdminAuthorSelect(request, withEasymde)
    const withChineseSlug = await injectAdminChineseSlug(request, withAuthorSelect)
    // 剥掉 htmx partial（保存校验失败重渲染）里会重复声明的一次性脚本块。
    return stripContentFormRedeclaringScripts(request, withChineseSlug)
  },
}


