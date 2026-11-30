/**
 * 把后台编辑页上的 array(string) 字段（文章 tags、项目 stack）改造成：
 *   [pill 行（展示所有已有值）]
 *   [输入框] [添加 按钮]
 *
 * 实现：CSS 仍 inline 注入；JS 改为外部文件 /admin/assets/tag-pills.js
 * （Worker fetch handler 单独路由处理，见 index.ts），彻底绕开内联脚本注入的各种坑。
 */

const SCRIPT_MARKER = 'sonic-tag-pills-v1'
const EXTERNAL_JS_SRC = '/admin/assets/tag-pills.js'

// 注入 CSS：pill 形态 + 隐藏原始卡片结构 + 输入行。
const PILL_CSS = `
<style id="${SCRIPT_MARKER}-css">
  [data-structured-array][data-tag-pills] {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  /* 隐藏核心默认的添加按钮区域 / 原始卡片列表 / 模板 */
  [data-structured-array][data-tag-pills] > div.flex.items-center {
    display: none !important;
  }
  [data-structured-array][data-tag-pills] [data-structured-array-list],
  [data-structured-array][data-tag-pills] > template,
  [data-structured-array][data-tag-pills] [data-structured-empty] {
    display: none !important;
  }
  /* pill 行 */
  [data-structured-array][data-tag-pills] .tp-pills {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    min-height: 0;
  }
  [data-structured-array][data-tag-pills] .tp-pill {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 3px 10px;
    border-radius: 999px;
    background: rgb(244 244 245);
    color: rgb(39 39 42);
    font-size: 13px;
    line-height: 1.4;
    border: 1px solid rgb(228 228 231);
  }
  .dark [data-structured-array][data-tag-pills] .tp-pill {
    background: rgb(39 39 42);
    color: rgb(228 228 231);
    border-color: rgb(63 63 70);
  }
  [data-structured-array][data-tag-pills] .tp-pill button {
    border: none;
    background: transparent;
    cursor: pointer;
    padding: 0 0 0 2px;
    margin: 0;
    font-size: 14px;
    line-height: 1;
    color: currentColor;
    opacity: 0.5;
    border-radius: 3px;
  }
  [data-structured-array][data-tag-pills] .tp-pill button:hover { opacity: 1; }
  [data-structured-array][data-tag-pills] .tp-empty {
    color: rgb(161 161 170);
    font-size: 13px;
  }
  /* 输入 + 添加按钮同一行 */
  [data-structured-array][data-tag-pills] .tp-row {
    display: flex;
    gap: 8px;
  }
  [data-structured-array][data-tag-pills] .tp-row input[type="text"] {
    flex: 1;
    min-width: 0;
    padding: 8px 12px;
    border-radius: 8px;
    border: 1px solid rgb(228 228 231);
    background: white;
    color: inherit;
    font-size: 14px;
    outline: none;
  }
  .dark [data-structured-array][data-tag-pills] .tp-row input[type="text"] {
    background: rgb(24 24 27);
    border-color: rgb(63 63 70);
    color: rgb(228 228 231);
  }
  [data-structured-array][data-tag-pills] .tp-row input[type="text"]:focus {
    border-color: rgb(63 63 70);
    box-shadow: 0 0 0 2px rgba(0,0,0,0.04);
  }
  [data-structured-array][data-tag-pills] .tp-row button {
    padding: 8px 16px;
    border-radius: 8px;
    background: rgb(24 24 27);
    color: white;
    border: none;
    font-size: 14px;
    font-weight: 500;
    cursor: pointer;
    white-space: nowrap;
  }
  .dark [data-structured-array][data-tag-pills] .tp-row button {
    background: rgb(63 63 70);
  }
  [data-structured-array][data-tag-pills] .tp-row button:hover { background: rgb(39 39 42); }
</style>`

const SCRIPT_TAG = `<script src="${EXTERNAL_JS_SRC}" defer><\/script>`

// 给 Worker fetch handler 导出：直接返回 JS 内容，绕开 assets 路由。
export const TAG_PILLS_JS_CONTENT = `/**
 * tag-pills.js —— 把 array(string) 字段（文章 tags、项目 stack）改造成 pills + 输入框形态。
 * 通过 <script src="${EXTERNAL_JS_SRC}"> 引入。
 */
(function () {
  if (window.__sonicTagPillsV1) return;
  window.__sonicTagPillsV1 = true;

  var PILL_FIELDS = ['tags', 'stack'];

  function readHidden(input) {
    try {
      var v = input.value.trim();
      if (!v) return [];
      var arr = JSON.parse(v);
      return Array.isArray(arr) ? arr.map(function (s) { return typeof s === 'string' ? s : String(s); }) : [];
    } catch (e) { return []; }
  }
  function writeHidden(input, values) {
    input.value = JSON.stringify(values);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  function normalize(s) { return String(s || '').trim(); }

  function renderPills(container, values, hidden) {
    var old = container.querySelector('.tp-pills');
    var row = container.querySelector('.tp-row');
    if (old) old.remove();
    var pills = document.createElement('div');
    pills.className = 'tp-pills';
    if (values.length === 0) {
      pills.innerHTML = '<span class="tp-empty">暂无，下方输入后添加</span>';
    } else {
      values.forEach(function (val, idx) {
        var chip = document.createElement('span');
        chip.className = 'tp-pill';
        chip.textContent = val;
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.setAttribute('aria-label', 'Delete ' + val);
        btn.textContent = '\\u00d7';
        btn.addEventListener('click', function () {
          var arr = readHidden(hidden);
          arr.splice(idx, 1);
          writeHidden(hidden, arr);
          renderPills(container, arr, hidden);
        });
        chip.appendChild(btn);
        pills.appendChild(chip);
      });
    }
    container.insertBefore(pills, row || null);
  }

  function buildRow(container, hidden, placeholder) {
    var row = document.createElement('div');
    row.className = 'tp-row';
    var input = document.createElement('input');
    input.type = 'text';
    input.placeholder = placeholder || '输入后回车或点击添加';
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); doAdd(container, hidden, input); }
    });
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = '添加';
    btn.addEventListener('click', function () { doAdd(container, hidden, input); });
    row.appendChild(input);
    row.appendChild(btn);
    container.appendChild(row);
  }
  function doAdd(container, hidden, input) {
    var val = normalize(input.value);
    if (!val) return;
    var arr = readHidden(hidden);
    if (arr.indexOf(val) === -1) { arr.push(val); writeHidden(hidden, arr); }
    input.value = '';
    renderPills(container, arr, hidden);
  }

  function patchOne(field) {
    if (field.dataset.tagPills === 'true') return;
    var name = field.getAttribute('data-field-name') || '';
    if (!name || PILL_FIELDS.indexOf(name) === -1) return;
    var hidden = field.querySelector(':scope > input[type="hidden"]');
    if (!hidden) return;
    field.dataset.tagPills = 'true';
    var placeholder = name === 'tags' ? '输入标签后添加' : '输入技术栈后添加';
    buildRow(field, hidden, placeholder);
    renderPills(field, readHidden(hidden), hidden);
  }

  function patchAll(root) {
    var containers = (root || document).querySelectorAll('[data-structured-array]');
    containers.forEach(patchOne);
  }

  document.addEventListener('DOMContentLoaded', function () { patchAll(); });
  document.addEventListener('htmx:afterSwap', function () { setTimeout(function () { patchAll(); }, 80); });
  var tries = 0;
  var t = setInterval(function () {
    patchAll();
    if (++tries >= 40) clearInterval(t);
  }, 200);
})();
`

const TAG_PILLS_JS_PATH = EXTERNAL_JS_SRC

export { TAG_PILLS_JS_PATH }

/**
 * 在 HTML 中找最后一个闭合标签 `</tagName>` 的位置，
 * 跳过 `<script>` 和 `<style>` 块——因为内联 JS 字符串里可能包含
 * 类似 "</body>" 的字面量，不能用 lastIndexOf 直接匹配。
 */
function findClosingTag(html: string, tagName: string): number {
  const target = `</${tagName}`
  const len = html.length
  let inScript = false
  let inStyle = false
  let i = 0
  while (i < len) {
    if (!inStyle && !inScript) {
      if (html.startsWith('<script', i)) { inScript = true; i += 7; continue }
      if (html.startsWith('<style', i)) { inStyle = true; i += 6; continue }
      // 检查目标闭合标签
      if (html.startsWith(target, i)) {
        // 后面必须是 > 或空白（大小写不敏感）
        const after = i + target.length
        const c = html[after]
        if (c === '>' || c === ' ' || c === '\t' || c === '\n' || c === '/') {
          // 继续往后找——要找最后一个
          // 先跳过这个，继续扫描后面的
          i = after
          continue
        }
      }
      i++
    } else if (inScript) {
      const j = html.indexOf('</script', i)
      if (j === -1) break
      inScript = false
      i = j + 8 // skip past '</script'
    } else { // inStyle
      const j = html.indexOf('</style', i)
      if (j === -1) break
      inStyle = false
      i = j + 7
    }
  }
  // 现在反向找——更可靠
  inScript = false; inStyle = false
  let last = -1
  i = 0
  while (i < len) {
    if (!inStyle && !inScript) {
      if (html.startsWith('<script', i)) { inScript = true; i += 7; continue }
      if (html.startsWith('<style', i)) { inStyle = true; i += 6; continue }
      if (html.startsWith(target, i)) {
        const after = i + target.length
        const c = html[after]
        if (c === '>' || c === ' ' || c === '\t' || c === '\n' || c === '/') {
          last = i
        }
        i = after
        continue
      }
      i++
    } else if (inScript) {
      const j = html.indexOf('</script', i)
      if (j === -1) break
      inScript = false
      i = j + 8
    } else {
      const j = html.indexOf('</style', i)
      if (j === -1) break
      inStyle = false
      i = j + 7
    }
  }
  return last
}

/** 只处理后台 HTML 响应。 */
export async function injectTagPills(
  request: Request,
  response: Response,
): Promise<Response> {
  const { pathname } = new URL(request.url)
  if (!(pathname === '/admin' || pathname.startsWith('/admin/'))) return response

  const contentType = response.headers.get('content-type') ?? ''
  if (!contentType.includes('text/html')) return response

  const html = await response.text()
  const headers = new Headers(response.headers)
  headers.delete('content-length')
  headers.delete('content-encoding')

  // 外壳 HTML 本来就没有 data-structured-array（SPA，表单 DOM 异步加载），
  // 所以别用它当跳过条件——否则注入永远不会发生。
  if (html.includes(SCRIPT_MARKER) || html.includes(EXTERNAL_JS_SRC)) {
    return new Response(html, {
      status: response.status,
      statusText: response.statusText,
      headers,
    })
  }

  // 找独立的 </head> / </body> 标签，跳过 <script> 和 <style> 块——
  // 内联 JS 字符串里也可能出现 "</body>"，lastIndexOf 会误匹配。
  const cssIndex = findClosingTag(html, 'head')
  const bodyIndex = findClosingTag(html, 'body')

  let withCss = html
  if (cssIndex !== -1) {
    withCss = html.slice(0, cssIndex) + PILL_CSS + html.slice(cssIndex)
  }
  let final: string
  if (bodyIndex === -1) {
    // partial 没有 </body>，追加到末尾
    final = withCss + SCRIPT_TAG
  } else {
    final = withCss.slice(0, bodyIndex) + SCRIPT_TAG + withCss.slice(bodyIndex)
  }

  return new Response(final, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}
