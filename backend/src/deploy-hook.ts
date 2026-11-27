/**
 * 后台内容变更成功后，触发 GitHub Actions 重建静态站点。
 *
 * 需要配置 Worker secret：GITHUB_DISPATCH_TOKEN
 * （fine-grained PAT，仅授权 ibitter/sonicjs-hugo，Contents 读写权限）。
 */

const REPO = 'ibitter/sonicjs-hugo'
const THROTTLE_KEY = 'deploy:last'
const THROTTLE_SECONDS = 60
const CONTENT_PATH = /^\/(admin\/content|api\/content|api\/blog-posts|api\/projects)(\/|$)/

type HookEnv = {
  CACHE_KV: KVNamespace
  GITHUB_DISPATCH_TOKEN?: string
}

/**
 * 仅在内容相关路径的写操作成功时触发，并用 KV 做 60 秒节流，
 * 避免一次保存产生多个构建。
 */
export async function triggerDeployIfNeeded(
  request: Request,
  response: Response,
  env: HookEnv,
): Promise<void> {
  const token = env.GITHUB_DISPATCH_TOKEN
  if (!token) return
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) return
  if (response.status >= 400) return
  if (!CONTENT_PATH.test(new URL(request.url).pathname)) return

  try {
    if (await env.CACHE_KV.get(THROTTLE_KEY)) return
    await env.CACHE_KV.put(THROTTLE_KEY, String(Date.now()), {
      expirationTtl: THROTTLE_SECONDS,
    })

    const result = await fetch(`https://api.github.com/repos/${REPO}/dispatches`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'sonicjs-blog',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ event_type: 'content-published' }),
    })

    if (!result.ok) {
      console.error(`[deploy-hook] GitHub dispatch 失败：${result.status} ${await result.text()}`)
    }
  } catch (error) {
    console.error('[deploy-hook] 触发部署异常：', error)
  }
}
