import { createSonicJSApp, registerCollections, adminApiRoutes } from '@sonicjs-cms/core'
import { handleSlugSuggest, injectAdminChineseSlug } from './admin-chinese-slug'
import { injectTagPills, TAG_PILLS_JS_CONTENT, TAG_PILLS_JS_PATH } from './admin-tag-pills'
import { injectAdminEasymdeMedia } from './admin-easymde-media'
import {
  injectAdminMediaPaging,
  MEDIA_PAGE_SIZE,
  renderMediaCard,
  type MediaDocumentRow,
} from './admin-media-paging'
import { injectAdminAuthorSelect } from './admin-author-select'
import { stripContentFormRedeclaringScripts } from './admin-content-form-fix'
import { easyMdxPlugin } from './easymde-plugin'
import { injectAdminMediaInsert } from './admin-media-insert'
import { injectAdminMediaWebp } from './admin-media-webp'
import { injectAdminDashboardStorage } from './admin-dashboard-storage'
import { injectAdminProfileAvatar } from './admin-profile-avatar'
import blogPostsCollection from './collections/blog-posts.collection'
import projectsCollection from './collections/projects.collection'
import { triggerDeployIfNeeded } from './deploy-hook'
import { ensureEasyMdxActive } from './ensure-plugins'
import { localizeResponse } from './i18n/admin-zh'
import { repairProjectsStatus } from './repair-projects-status'
import { addSlugToLegacyProjects } from './add-project-slug'
import { repairAuthRoleNames } from './repair-auth-roles'
import { handleStatsRequest } from './stats'

type Env = {
  DB: D1Database
  MEDIA_BUCKET: R2Bucket
  CACHE_KV: KVNamespace
  BETTER_AUTH_SECRET?: string
  JWT_SECRET?: string
  GITHUB_DISPATCH_TOKEN?: string
  STATS_SALT?: string
  ENVIRONMENT?: string
  CORS_ORIGINS?: string
  MEDIA_ALLOWED_ORIGINS?: string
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

// 媒体选择器弹窗的「加载更多」数据接口。核心 /admin/media/selector 固定 24 条且没有
// 分页参数，这里沿用 media_asset documents 的查询（与核心 MediaDocumentService.list 一致）
// 补一个带 offset/search 的版本；adminApiRoutes 自带 requireAuth，权限与选择器一致。
adminApiRoutes.get('/media/selector-more', async (c) => {
  try {
    const db = c.env.DB
    const url = new URL(c.req.url)
    const offset = Math.max(Number.parseInt(url.searchParams.get('offset') ?? '0', 10) || 0, 0)
    const search = (url.searchParams.get('search') ?? '').trim()

    const where = [
      "type_id = 'media_asset'",
      "tenant_id = 'default'",
      'is_current_draft = 1',
      'deleted_at IS NULL',
    ]
    const params: string[] = []
    if (search) {
      where.push(
        "(json_extract(data, '$.filename') LIKE ? OR json_extract(data, '$.originalName') LIKE ? OR json_extract(data, '$.alt') LIKE ?)",
      )
      const term = `%${search}%`
      params.push(term, term, term)
    }
    const clause = where.join(' AND ')

    const [rowsResult, countResult] = await Promise.all([
      db
        .prepare(`SELECT * FROM documents WHERE ${clause} ORDER BY updated_at DESC LIMIT ? OFFSET ?`)
        .bind(...params, MEDIA_PAGE_SIZE, offset)
        .all(),
      db.prepare(`SELECT COUNT(*) AS total FROM documents WHERE ${clause}`).bind(...params).first(),
    ])

    const rows = (rowsResult.results ?? []) as MediaDocumentRow[]
    const total = Number((countResult as { total?: number } | null)?.total ?? 0)

    return c.json({
      html: rows.map(renderMediaCard).join(''),
      count: rows.length,
      hasMore: offset + rows.length < total,
      total,
    })
  } catch (error) {
    console.error('[media selector more]', error)
    return c.json({ error: 'Failed to load media' }, 500)
  }
})

// 后台首页的媒体用量统计：核心统计的是 legacy `media` 表（本安装不存在，
// 上传时的双写失败被静默忽略），真实数据在 documents 的 media_asset 文档里。
adminApiRoutes.get('/storage-usage', async (c) => {
  try {
    const row = await c.env.DB.prepare(
      `SELECT COUNT(*) AS count,
              COALESCE(SUM(CAST(json_extract(data, '$.size') AS INTEGER)), 0) AS bytes
         FROM documents
        WHERE type_id = 'media_asset'
          AND tenant_id = 'default'
          AND is_current_draft = 1
          AND deleted_at IS NULL`,
    ).first()
    return c.json({
      count: Number((row as { count?: number } | null)?.count ?? 0),
      bytes: Number((row as { bytes?: number } | null)?.bytes ?? 0),
    })
  } catch (error) {
    console.error('[storage usage]', error)
    return c.json({ error: 'Failed to load storage usage' }, 500)
  }
})

// 个人资料头像：核心路由只改数据库、不存文件（指向不存在的 /uploads/avatars），
// 这里把图片写进 R2，再用 /files/* 提供，返回 htmx 片段（提示 + OOB 头像）。
adminApiRoutes.post('/avatar', async (c) => {
  const user = c.get('user') as { userId?: string } | undefined
  const alertBox = (message: string, ok: boolean) =>
    `<div role="alert" class="rounded-lg p-4 text-sm ring-1 ring-inset ${
      ok
        ? 'bg-green-50 text-green-700 ring-green-600/20 dark:bg-green-500/10 dark:text-green-400'
        : 'bg-red-50 text-red-700 ring-red-600/20 dark:bg-red-500/10 dark:text-red-400'
    }">${message}</div>`

  if (!user?.userId) return c.html(alertBox('请先登录。', false), 401)

  try {
    const formData = await c.req.formData()
    const avatar = formData.get('avatar')
    if (!avatar || typeof avatar === 'string' || !avatar.size) {
      return c.html(alertBox('请选择图片文件。', false))
    }
    const allowedTypes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp']
    if (!allowedTypes.includes(avatar.type)) {
      return c.html(alertBox('仅支持 JPEG / PNG / GIF / WebP 图片。', false))
    }
    if (avatar.size > 5 * 1024 * 1024) {
      return c.html(alertBox('图片大小不能超过 5MB。', false))
    }

    const ext = avatar.type === 'image/jpeg' ? 'jpg' : avatar.type.split('/')[1]
    const key = `avatars/${user.userId}-${Date.now()}.${ext}`
    const object = await c.env.MEDIA_BUCKET.put(key, await avatar.arrayBuffer(), {
      httpMetadata: {
        contentType: avatar.type,
        contentDisposition: `inline; filename="avatar.${ext}"`,
      },
      customMetadata: {
        uploadedBy: user.userId,
        uploadedAt: new Date().toISOString(),
      },
    })
    if (!object) return c.html(alertBox('图片保存失败，请重试。', false))

    const url = `/files/${key}`
    await c.env.DB.prepare('UPDATE auth_user SET avatar = ?, updated_at = ? WHERE id = ?')
      .bind(url, Date.now(), user.userId)
      .run()

    const image = `<div id="avatar-image-container" hx-swap-oob="true" class="w-24 h-24 rounded-full mx-auto mb-4 overflow-hidden bg-gradient-to-br from-cyan-400 to-purple-400 flex items-center justify-center ring-4 ring-zinc-950/5 dark:ring-white/10"><img src="${url}?t=${Date.now()}" alt="Profile picture" class="w-full h-full object-cover"></div>`
    return c.html(alertBox('头像已更新。', true) + image)
  } catch (error) {
    console.error('[profile avatar]', error)
    return c.html(alertBox('头像上传失败，请重试。', false))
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

// 媒体防盗链：放行无 Referer（直接访问、RSS 阅读器、社交预览）与同站引用，
// 其余来源只允许 MEDIA_ALLOWED_ORIGINS / CORS_ORIGINS 里配置的域名。
// Referer 可以被客户端伪造，这里用于拦住常见的站外盗链，不是安全边界。
function isMediaRefererAllowed(request: Request, env: Env): boolean {
  const referer = request.headers.get('referer')
  if (!referer) return true

  let refererHost: string
  try {
    refererHost = new URL(referer).host
  } catch {
    return false
  }
  if (refererHost === new URL(request.url).host) return true

  const allowlist = `${env.MEDIA_ALLOWED_ORIGINS ?? ''},${env.CORS_ORIGINS ?? ''}`
  return allowlist
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
    .some((origin) => {
      try {
        return new URL(origin).host === refererHost
      } catch {
        return false
      }
    })
}

// 媒体库文件对访客公开：把 /files/<key> 映射到 R2 里的对象，
// 这样文章正文和媒体选择器里的 <img src="/files/..."> 都能加载。
async function serveMediaFile(request: Request, env: Env): Promise<Response | null> {
  const { pathname } = new URL(request.url)
  if (!pathname.startsWith(FILES_PREFIX)) return null
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method Not Allowed', { status: 405 })
  }
  if (!isMediaRefererAllowed(request, env)) {
    return new Response('Forbidden', {
      status: 403,
      headers: { 'Cache-Control': 'no-store' },
    })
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
    const { pathname } = new URL(request.url)

    const mediaResponse = await serveMediaFile(request, env)
    if (mediaResponse) return mediaResponse

    // 轻量 PV/UV 统计接口（公开）：必须先于核心路由处理 /api/stats。
    const statsResponse = await handleStatsRequest(request, env)
    if (statsResponse) return statsResponse

    // 给后台注入脚本提供静态 JS：tag-pills.js。
    if (request.method === 'GET' && pathname === TAG_PILLS_JS_PATH) {
      const headers = new Headers()
      headers.set('Content-Type', 'application/javascript; charset=utf-8')
      headers.set('Cache-Control', 'public, max-age=3600')
      return new Response(TAG_PILLS_JS_CONTENT, { headers })
    }

    // 中文标题的 slug 建议接口（拼音转写），需在核心路由之前拦截。
    const slugSuggestion = handleSlugSuggest(request)
    if (slugSuggestion) return slugSuggestion

    // 只有后台与 API 请求需要这些启动兜底（登录、静态资源、其他路径都不需要），
    // 避免每个请求都去查 D1/KV。
    const needsBootstrap =
      pathname === '/admin' ||
      pathname.startsWith('/admin/') ||
      pathname === '/api' ||
      pathname.startsWith('/api/')
    if (needsBootstrap) {
      // 冷启动时确保 easy-mdx 插件已激活（EasyMDE 编辑器依赖它），必须在核心
      // 渲染前执行，否则 isolate 级的插件状态缓存会把它记成 inactive。
      await ensureEasyMdxActive(env.DB)

      // 一次性把历史项目行被覆盖的发布状态修复为 published（详情见模块注释）。
      await repairProjectsStatus(env)

      // 一次性给历史项目补上 slug 字段（之前集合没有这个字段）。
      await addSlugToLegacyProjects(env)

      // 一次性把被写成 role-* 的角色列规范化成角色名，修复管理员侧边栏缺失。
      await repairAuthRoleNames(env)
    }

    const response = await app.fetch(request, env, ctx)
    // 内容发布/更新成功后异步触发静态站点重建，不阻塞当前请求。
    ctx.waitUntil(triggerDeployIfNeeded(request, response, env))
    const localized = await localizeResponse(request, response)

    // 非 HTML 响应（JSON/文件等）不需要任何后台脚本注入，直接返回。
    if (!(localized.headers.get('content-type') ?? '').includes('text/html')) return localized

    const withLexicalMedia = await injectAdminMediaInsert(request, localized)
    const withEasymde = await injectAdminEasymdeMedia(request, withLexicalMedia)
    const withMediaPaging = await injectAdminMediaPaging(request, withEasymde)
    const withAuthorSelect = await injectAdminAuthorSelect(request, withMediaPaging)
    const withChineseSlug = await injectAdminChineseSlug(request, withAuthorSelect)
    const withTagPills = await injectTagPills(request, withChineseSlug)
    const withMediaWebp = await injectAdminMediaWebp(request, withTagPills)
    const withProfileAvatar = await injectAdminProfileAvatar(withMediaWebp)
    const withStorageUsage = await injectAdminDashboardStorage(request, withProfileAvatar)
    // 剥掉 htmx partial（保存校验失败重渲染）里会重复声明的一次性脚本块。
    return stripContentFormRedeclaringScripts(request, withStorageUsage)
  },
}


