/**
 * 修复：内容编辑保存校验失败时整页脚本报错。
 *
 * 核心在保存（PUT/POST）命中校验错误时，会返回
 *   renderContentFormPage(data, { partialOnly: true })
 * 并带上响应头 HX-Retarget: #content-form-page + HX-Reswap: outerHTML，让 htmx
 * 把整段表单重新换回页面。问题是 partialOnly 只跳过了 admin 布局外壳，并没有剥掉
 * 表单页里那段 `<!-- Dynamic Field Scripts -->` 内联脚本——它用顶层
 * `const contentFormCollectionId = ...` 加一堆顶层 `function` 声明。首次整页加载时
 * 这段脚本已经在全局作用域执行过一次；htmx 把 partial 换入后浏览器会再次执行其中的
 * <script>，于是 `const` 重复声明直接抛 SyntaxError：
 *
 *   Uncaught SyntaxError: Failed to execute 'insertBefore' on 'Node':
 *   Identifier 'contentFormCollectionId' has already been declared
 *
 * 异常发生在 htmx 的 insertBefore（执行换入内容里的脚本）阶段，导致换入失败，
 * 校验错误信息都渲染不出来，表单处于坏掉的状态。
 *
 * 核心在 node_modules 里，不宜就地改（重装即丢失）。这里沿用项目已有的 Worker
 * 响应出口改写思路：只对 htmx 发起的请求（HX-Request: true），且响应体里又出现了
 * `<!-- Dynamic Field Scripts -->` 标记的——也就是会重复注入一次性脚本的 partial
 * 响应——把这段脚本块剥掉。
 *
 * 为什么剥掉是安全的：
 *   - 整页加载（非 htmx）不带 HX-Request 头，脚本保留，首次正常执行，相关函数都已
 *     挂到 window 全局；partial 重渲染出的表单行内处理器仍调用这些全局函数。
 *   - 编辑器（EasyMDE / TinyMCE / Quill 等）的重新初始化由核心在 htmx:afterSwap
 *     里注册的 initializeMDXEditor 等监听器负责，那段监听器不在本脚本块内，换页后
 *     仍会触发。
 *   - 校验成功的保存响应是一个不带该标记的小 <div id="form-messages">，不受影响。
 */

const DYNAMIC_FIELD_MARKER = '<!-- Dynamic Field Scripts -->'

/**
 * 从 html 中删掉 `<!-- Dynamic Field Scripts -->` 起、到其后第一个 </script>
 * （含）为止的整段。核心模板里这段脚本块内部没有嵌套 </script>（已核对源码），
 * 所以取首个 </script> 即结束。
 */
function removeDynamicFieldScriptBlock(html: string): string {
  const markerIdx = html.indexOf(DYNAMIC_FIELD_MARKER)
  if (markerIdx === -1) return html
  const scriptOpen = html.indexOf('<script', markerIdx)
  if (scriptOpen === -1) return html
  const scriptClose = html.indexOf('</script>', scriptOpen)
  if (scriptClose === -1) return html
  const end = scriptClose + '</script>'.length
  return html.slice(0, markerIdx) + html.slice(end)
}

/**
 * 响应出口中间件：剥掉 htmx partial 响应里会重复声明的一次性脚本块。
 * 整页加载（无 HX-Request）原样放行。
 */
export async function stripContentFormRedeclaringScripts(
  request: Request,
  response: Response,
): Promise<Response> {
  if (request.headers.get('HX-Request') !== 'true') return response

  const contentType = response.headers.get('content-type') ?? ''
  if (!contentType.includes('text/html')) return response

  const html = await response.text()
  if (!html.includes(DYNAMIC_FIELD_MARKER)) {
    // response.text() 已消费响应体，必须返回新的 Response，否则下游再读会抛
    // "Body has already been used"。
    return new Response(html, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    })
  }

  const cleaned = removeDynamicFieldScriptBlock(html)
  const headers = new Headers(response.headers)
  headers.delete('content-length')
  headers.delete('content-encoding')

  return new Response(cleaned, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}
