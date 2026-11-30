/**
 * 把后台编辑页上的 array(string) 字段（文章 tags、项目 stack）改造成：
 *   [pill 行（展示所有已有值）]
 *   [输入框] [添加 按钮]
 *
 * 数据来源仍是核心渲染的 hidden input（JSON 数组），只是把默认的「可折叠卡片列表」
 * DOM 替换成上面的简洁形态，提交时还是同一个 hidden input。
 */

const SCRIPT_MARKER = 'sonic-tag-pills-v1'

// 注入 CSS：pill 形态 + 隐藏原始卡片结构 + 输入行。
const PILL_CSS = `
<style id="${SCRIPT_MARKER}-css">
  [data-structured-array][data-tag-pills] {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  /* 隐藏核心默认的标题 / 原始卡片列表 / 模板 */
  [data-structured-array][data-tag-pills] > div.flex.items-center {
    display: none !important;
  }
  [data-structured-array][data-tag-pills] [data-structured-array-list],
  [data-structured-array][data-tag-pills] > template {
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

const PILL_SCRIPT = `<script>
(function () {
  if (window.__sonicTagPillsV1) return;
  window.__sonicTagPillsV1 = true;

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
        btn.setAttribute('aria-label', '删除 ' + val);
        btn.textContent = '×';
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
    if (!name || !PILL_FIELDS.includes(name)) return;
    var hidden = field.querySelector(':scope > input[type="hidden"]');
    if (!hidden) return;
    field.dataset.tagPills = 'true';
    // 占位："标签" / "技术" 从 schema 里，回退用字段名
    var placeholder = name === 'tags' ? '输入标签后添加' : '输入技术栈后添加';
    buildRow(field, hidden, placeholder);
    renderPills(field, readHidden(hidden), hidden);
  }

  function patchAll(root) {
    var containers = (root || document).querySelectorAll('[data-structured-array]');
    containers.forEach(patchOne);
  }

  var PILL_FIELDS = ['tags', 'stack'];
  document.addEventListener('DOMContentLoaded', function () { patchAll(); });
  document.addEventListener('htmx:afterSwap', function () { setTimeout(function () { patchAll(); }, 80); });
  var tries = 0;
  var t = setInterval(function () {
    patchAll();
    if (++tries >= 40) clearInterval(t);
  }, 200);
})();
</script>`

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

  // 只要是后台 HTML 就注入。别用 data-structured-array 当跳过条件：
  // 后台是 SPA，表单 DOM（包括 array 字段）是 htmx 异步加载的，外壳 HTML
  // 里根本没有这个标记——之前就栽在这里。脚本本身会在 patchAll 里做
  // querySelectorAll，找不到就什么都不做，安全得很。
  if (html.includes(SCRIPT_MARKER)) {
    return new Response(html, {
      status: response.status,
      statusText: response.statusText,
      headers,
    })
  }

  const cssIndex = html.indexOf('</head>')
  const bodyIndex = html.lastIndexOf('</body>')
  const withCss =
    cssIndex === -1 ? html : html.slice(0, cssIndex) + PILL_CSS + html.slice(cssIndex)
  const final =
    bodyIndex === -1
      ? withCss + PILL_SCRIPT
      : withCss.slice(0, bodyIndex) + PILL_SCRIPT + withCss.slice(bodyIndex)

  return new Response(final, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}
