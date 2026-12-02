/**
 * 个人资料页头像上传修复。
 *
 * 核心的 POST /admin/profile/avatar 只更新 auth_user.avatar 指向
 * `/uploads/avatars/...`，但从未把文件写进 R2（该路径也不存在），
 * 所以选完图片后头像一直是坏的。这里把表单改投到 /admin/api/avatar，
 * 由我们自己落 R2 并返回同样的 htmx 片段（提示 + OOB 头像）。
 */
const SOURCE_ACTION = 'hx-post="/admin/profile/avatar"'
const TARGET_ACTION = 'hx-post="/admin/api/avatar"'
const SOURCE_ONCHANGE =
  "document.getElementById('avatar-form').dispatchEvent(new Event('submit'))"
const TARGET_ONCHANGE = "htmx.trigger(document.getElementById('avatar-form'), 'submit')"

export async function injectAdminProfileAvatar(response: Response): Promise<Response> {
  const contentType = response.headers.get('content-type') ?? ''
  if (!contentType.includes('text/html')) return response

  const html = await response.text()
  if (!html.includes(SOURCE_ACTION)) {
    return new Response(html, { status: response.status, statusText: response.statusText, headers: response.headers })
  }

  const headers = new Headers(response.headers)
  headers.delete('content-length')
  headers.delete('content-encoding')

  const body = html
    .replaceAll(SOURCE_ACTION, TARGET_ACTION)
    .replaceAll(SOURCE_ONCHANGE, TARGET_ONCHANGE)

  return new Response(body, { status: response.status, statusText: response.statusText, headers })
}
