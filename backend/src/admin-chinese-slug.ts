/**
 * 让中文标题也能生成可用 slug。
 *
 * 背景：核心渲染 slug 字段时内联的前端脚本 generateSlug() 只保留 [a-z0-9...]，
 * 纯中文标题会被清成空串——「Regenerate from title」对中文标题无效，且空值的
 * required 输入框会拦住表单提交。核心是编译产物（node_modules），不宜直接改，
 * 这里沿用已有的 injectAdmin* 出口注入思路补一层：
 *
 *   1) 服务端新增 /admin/slug-suggest，用 pinyin-pro 把中文转拼音，再走与核心
 *      一致的 ASCII slugify，返回 { slug }；
 *   2) 后台页面出口注入脚本：接管「Regenerate from title」按钮；创建态下标题含
 *      中文时自动用拼音 slug 覆盖（编辑态不自动跟随，避免破坏已有 URL）。
 *
 * 产出的 slug 只含 [a-z0-9-]，能同时通过核心前端 pattern(^[a-z0-9-]+$) 和保存端
 * slugify()，因此落库后即为最终值。
 */
import { pinyin } from 'pinyin-pro'

const SCRIPT_MARKER = 'sonic-cn-slug-v1'
const SLUG_SUGGEST_PATH = '/admin/slug-suggest'

/** 把任意文本转成符合核心约定的 ASCII slug（中文转拼音）。 */
function toAsciiSlug(text: string): string {
  if (!text) return ''
  // 中文逐字转拼音，连续的非中文按整段保留；再用空格拼起来统一做 slugify。
  const romanized = pinyin(text, {
    toneType: 'none',
    type: 'array',
    nonZh: 'consecutive',
  }).join(' ')

  return romanized
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .substring(0, 100)
}

/**
 * 处理 GET /admin/slug-suggest?text=...，返回 { slug, empty }。
 * 命中该路径时返回 Response，否则返回 null 交回后续流程。
 */
export function handleSlugSuggest(request: Request): Response | null {
  const url = new URL(request.url)
  if (url.pathname !== SLUG_SUGGEST_PATH) return null
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method Not Allowed', { status: 405 })
  }

  let slug = ''
  try {
    slug = toAsciiSlug(url.searchParams.get('text') ?? '')
  } catch (err) {
    console.error('[slug-suggest] failed:', err)
  }

  return new Response(JSON.stringify({ slug, empty: !slug }), {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  })
}

// 注入脚本：接管 Regenerate 按钮 + 创建态自动跟随，调用 /admin/slug-suggest。
const CN_SLUG_SCRIPT = `<script>
(function () {
  if (window.__sonicCnSlugV1) return;
  window.__sonicCnSlugV1 = true;

  var SLUG_ID = 'field-slug';
  var SUGGEST_URL = '/admin/slug-suggest';
  var seq = 0;
  var manualEdited = false;

  function slugEl() { return document.getElementById(SLUG_ID); }
  function titleEl() {
    // 优先 title（文章集合），其次 name（项目集合等）。
    return document.querySelector('input[name="title"]')
      || document.querySelector('input[name="name"]');
  }
  function hasChinese(s) { return /[\\u3400-\\u9FFF\\uF900-\\uFAFF]/.test(s || ''); }
  function isEditMode(el) { return !!(el && el.dataset && el.dataset.isEditMode === 'true'); }

  function suggest(text) {
    return fetch(SUGGEST_URL + '?text=' + encodeURIComponent(text), { headers: { Accept: 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { return d && typeof d.slug === 'string' ? d.slug : ''; })
      .catch(function () { return ''; });
  }

  function apply(el, slug) {
    if (!el || typeof slug !== 'string') return;
    el.value = slug;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function followTitle(text) {
    var my = ++seq;
    suggest(text).then(function (s) {
      if (my !== seq || !s) return;
      apply(slugEl(), s);
    });
  }

  // 替换核心定义的全局 Regenerate 函数：标题含中文时用拼音 slug，纯 ASCII 保留原逻辑。
  function patchRegenerate() {
    var name = 'regenerateSlugFromTitle_' + SLUG_ID.replace(/-/g, '_');
    var orig = window[name];
    if (typeof orig !== 'function' || orig.__cnPatched) return;
    var patched = function () {
      var el = slugEl();
      if (!el) return orig.apply(this, arguments);
      var t = titleEl();
      var text = t ? t.value : '';
      manualEdited = false;
      if (hasChinese(text)) { followTitle(text); return; }
      return orig.apply(this, arguments);
    };
    patched.__cnPatched = true;
    window[name] = patched;
  }

  function bind() {
    patchRegenerate();

    var el = slugEl();
    if (el && !el.__cnSlugBound) {
      el.__cnSlugBound = true;
      // 用户直接在 slug 框里输入就锁定，不再自动跟随标题。
      el.addEventListener('input', function () {
        if (document.activeElement === el) manualEdited = true;
      }, true);
    }

    var t = titleEl();
    if (t && !t.__cnSlugBound) {
      t.__cnSlugBound = true;
      t.addEventListener('input', function () {
        var el2 = slugEl();
        if (!el2) return;
        if (isEditMode(el2)) return;           // 编辑态不自动跟随，保护已有 URL
        if (manualEdited) return;              // 用户手动改过 slug
        if (!hasChinese(this.value)) return;   // 纯 ASCII 交给核心原逻辑
        followTitle(this.value);
      });
    }
  }

  function start() {
    if (!slugEl()) return;
    bind();
    var tries = 0;
    var timer = setInterval(function () {
      bind();
      if (++tries >= 20) clearInterval(timer);
    }, 200);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
  document.addEventListener('htmx:afterSwap', function () { setTimeout(start, 150); });
})();
</script>`

/** 只处理后台 HTML 页面，且仅当页面里真的存在 slug 编辑器时注入。 */
export async function injectAdminChineseSlug(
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

  if (!html.includes('regenerateSlugFromTitle_') || html.includes(SCRIPT_MARKER)) {
    // response.text() 已消费响应体，这里必须返回新的 Response，
    // 否则下游/客户端再读取会抛 "Body has already been used"（导致 500）。
    return new Response(html, {
      status: response.status,
      statusText: response.statusText,
      headers,
    })
  }

  const marker = `<script id="${SCRIPT_MARKER}">`
  const script = CN_SLUG_SCRIPT.replace('<script>', marker)
  const index = html.lastIndexOf('</body>')
  const body =
    index === -1 ? html + script : html.slice(0, index) + script + html.slice(index)

  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}
