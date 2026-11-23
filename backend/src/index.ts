import { createSonicJSApp, registerCollections } from '@sonicjs-cms/core'
import blogPostsCollection from './collections/blog-posts.collection'
import { triggerDeployIfNeeded } from './deploy-hook'
import { localizeResponse } from './i18n/admin-zh'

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
registerCollections([blogPostsCollection])

const app = createSonicJSApp({
  plugins: {
    register: [],
  },
})

// 本应用提供后台与 API；后台页面在出口处做中文改写，访客站点由 Hugo 渲染。
export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const response = await app.fetch(request, env, ctx)
    // 内容发布/更新成功后异步触发静态站点重建，不阻塞当前请求。
    ctx.waitUntil(triggerDeployIfNeeded(request, response, env))
    return localizeResponse(request, response)
  },
}
