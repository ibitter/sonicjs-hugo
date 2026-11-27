/**
 * 后台 EasyMDE 编辑器：把“插入图片”按钮接到媒体库。
 *
 * 核心包的 EasyMDE 工具栏自带 image 按钮，但点击只弹 prompt 让用户手填 URL，
 * 不接媒体库。这里在 Worker 响应出口注入一段脚本，做到：
 *   1. 找到每个 EasyMDE 工具栏里的 image 按钮，把它的 onclick 换成打开媒体选择弹窗；
 *   2. 复用后台已有的 /admin/media/selector 选择器，选中后在光标处插入
 *      Markdown 图片语法 ![alt](/files/...)；
 *   3. EasyMDE 的 change 事件会把内容同步回 textarea，保存时即写入 D1。
 *
 * 与 admin-media-insert.ts（Lexical）互不干扰：两者只在页面里存在对应编辑器
 * 标记时才注入，文章编辑页只会命中其中之一。
 */

const SCRIPT_MARKER = 'sonic-easymde-media-v1'

const EASYMDE_MEDIA_SCRIPT = `<script>
(function () {
  if (window.__sonicEasymdeMediaV1) return;
  window.__sonicEasymdeMediaV1 = true;

  var pendingEditor = null;
  var pickerWrapped = false;

  function insertMarkdownImage(editor, url, alt) {
    var cm = editor.codemirror;
    if (!cm) return;
    var sel = cm.somethingSelected() ? cm.getSelection() : '';
    var altText = alt || sel || 'image';
    // 显式传 'end'：插入后光标折叠到插入文本末尾，避免再次插入时替换掉刚插入的图片。
    cm.replaceSelection('![' + altText + '](' + url + ') ', 'end');
    cm.focus();
  }

  // 复用后台媒体选择弹窗：拦截 selectMediaFile，选完立即插入并关闭。
  function ensurePickerWrapped() {
    if (pickerWrapped) return;
    pickerWrapped = true;

    var originalSelect = window.selectMediaFile;
    window.selectMediaFile = function (mediaId, mediaUrl, filename) {
      if (pendingEditor) {
        var editor = pendingEditor;
        pendingEditor = null;
        window.__sonicPendingEditor = null;
        try {
          insertMarkdownImage(editor, mediaUrl, filename);
        } catch (err) {
          console.error('[easymde-media]', err);
          alert('插入图片失败：' + (err && err.message ? err.message : err));
        }
        if (typeof window.closeMediaSelector === 'function') window.closeMediaSelector();
        return;
      }
      if (typeof originalSelect === 'function') return originalSelect.apply(this, arguments);
    };

    var originalClose = window.closeMediaSelector;
    window.closeMediaSelector = function () {
      pendingEditor = null;
      window.__sonicPendingEditor = null;
      if (typeof originalClose === 'function') return originalClose.apply(this, arguments);
    };
  }

  function openPicker(editor) {
    ensurePickerWrapped();
    if (typeof window.openMediaSelector !== 'function') {
      alert('媒体选择器不可用，请刷新页面后重试');
      return;
    }
    pendingEditor = editor;
    window.__sonicPendingEditor = editor;
    var target = document.getElementById('__sonic_media_target');
    if (!target) {
      target = document.createElement('input');
      target.type = 'hidden';
      target.id = '__sonic_media_target';
      document.body.appendChild(target);
    }
    target.value = '';
    window.openMediaSelector('__sonic_media_target');
  }

  function isImageButton(btn) {
    if (!btn) return false;
    var title = (btn.getAttribute('title') || '').toLowerCase();
    var cls = (' ' + (btn.className || '') + ' ').toLowerCase();
    return title.indexOf('image') !== -1 || cls.indexOf('fa-image') !== -1 || cls.indexOf(' image ') !== -1;
  }

  function getEditorForButton(btn) {
    var container = btn.closest('.EasyMDEContainer');
    if (!container) return null;
    // 直接取该工具栏所属容器的 .CodeMirror 实例。
    // 不能用 container.querySelector('textarea').easyMDEInstance：CodeMirror 5 的
    // 隐藏输入框也是容器内的 textarea，会被核心的 initializeMDXEditor 误初始化成
    // 一个嵌套 EasyMDE（内容为空）并挂上 easyMDEInstance，导致插入落到隐藏编辑器里。
    var cmEl = container.querySelector('.CodeMirror');
    if (cmEl && cmEl.CodeMirror && cmEl.closest('.EasyMDEContainer') === container) {
      return { codemirror: cmEl.CodeMirror };
    }
    return null;
  }

  // 事件委托 + 捕获阶段：在 document 上一次性绑定，点击图片按钮时才读取 editor 实例。
  // 不依赖 EasyMDE 何时初始化完成（CDN 晚到、htmx 换页都覆盖）。
  // 注意：EasyMDE 把工具栏按钮动作绑在 btn.onclick（属性处理器）上，捕获阶段的
  // stopImmediatePropagation 不一定能拦住属性处理器，所以这里先把 btn.onclick 置空
  // 再 preventDefault，确保不会插入 ![](https://) 占位符或弹 URL prompt。
  // 同时监听 mousedown 与 click，用 opening 标志避免同一手势重复打开。
  var opening = false;
  function interceptImageButton(e) {
    if (opening) return;
    var target = e.target;
    var btn = target && target.closest ? target.closest('.editor-toolbar button') : null;
    if (!btn || !isImageButton(btn)) return;
    // 先阻断 EasyMDE 默认行为（在取到 editor 之前就做，避免实例未就绪时漏拦）。
    try { btn.onclick = null; } catch (_) {}
    btn.removeAttribute('onclick');
    e.preventDefault();
    e.stopPropagation();
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    var editor = getEditorForButton(btn);
    if (!editor) return;
    opening = true;
    setTimeout(function () { opening = false; }, 600);
    openPicker(editor);
  }
  document.addEventListener('mousedown', interceptImageButton, true);
  document.addEventListener('click', interceptImageButton, true);

  // UX 增强：媒体选择器里点击图片缩略图即可直接插入，不必 hover 点 Select 按钮。
  // 核心的 Select 按钮仍可用（点按钮时这里跳过，交给其自带 onclick 处理，避免重复）。
  // 底部 OK 只关闭不插入，点缩略图更符合"选图即插入"的直觉。
  document.addEventListener('click', function (e) {
    if (!window.__sonicPendingEditor) return;
    var modal = document.getElementById('media-selector-modal');
    if (!modal || !modal.contains(e.target)) return;
    if (e.target.closest && e.target.closest('button')) return;
    var item = e.target.closest ? e.target.closest('[data-media-id]') : null;
    if (!item) return;
    var img = item.querySelector('img');
    if (!img) return;
    var url = img.getAttribute('src');
    if (!url) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    window.selectMediaFile(item.getAttribute('data-media-id'), url, img.getAttribute('alt') || 'image');
  }, true);

  // 把图片按钮的标题/提示改成中文（纯展示，不影响拦截）。
  function relabelImageButtons() {
    var btns = document.querySelectorAll('.EasyMDEContainer .editor-toolbar button');
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      if (isImageButton(b) && b.dataset.sonicImgRelabeled !== '1') {
        b.title = '从媒体库插入图片';
        b.setAttribute('aria-label', '从媒体库插入图片');
        b.dataset.sonicImgRelabeled = '1';
      }
    }
  }

  // CodeMirror 5 会在 .EasyMDEContainer 内创建一个隐藏输入 textarea，它也匹配核心的
  // 初始化选择器“.richtext-container[data-editor-provider="easymde"] textarea”。
  // 页面 htmx 换页（例如打开媒体选择器）后核心会再跑一次初始化，在这个隐藏 textarea
  // 上建一个内容为空的嵌套 EasyMDE，后续插图就会落进隐藏编辑器、看不到 Markdown。
  // 这里提前给它打上“已初始化”标记让核心跳过；核心的重复初始化在
  // htmx:afterSwap 之后延迟 100ms 执行，因此必须在事件里同步处理。
  function markInternalTextareas() {
    var taList = document.querySelectorAll('.EasyMDEContainer textarea');
    for (var i = 0; i < taList.length; i++) {
      if (taList[i].dataset.mdxeditorInitialized !== 'true') {
        taList[i].dataset.mdxeditorInitialized = 'true';
      }
    }
  }

  // 锁定 EasyMDE 的内容区高度：核心用 minHeight 初始化，内容多时编辑器会持续
  // 自撑高导致整个页面滚动。这里给外层容器和 CodeMirror wrapper 一个确定高度，
  // CodeMirror 5 会自动把内部的 .CodeMirror-scroll 变成带滚动条的容器。
  function lockEasyMDEHeight() {
    var list = document.querySelectorAll('.richtext-container[data-editor-provider="easymde"]');
    for (var i = 0; i < list.length; i++) {
      var root = list[i];
      if (root.dataset.sonicHeightLocked === '1') continue;
      var height = parseInt(root.dataset.height || '400', 10);
      var cmEl = root.querySelector('.EasyMDEContainer .CodeMirror');
      if (!cmEl) continue;
      // root 自身锁死高度 + 溢出裁剪，防止外层被 CodeMirror 的自动增高撑开。
      root.style.height = height + 'px';
      root.style.overflow = 'hidden';
      // EasyMDEContainer 撑满 root，让 toolbar + CodeMirror 正确垂直分配。
      var emc = root.querySelector('.EasyMDEContainer');
      if (emc) emc.style.height = '100%';
      // CodeMirror wrapper 固定高度，触发内部 scroll 区自动转成滚动容器。
      cmEl.style.height = height + 'px';
      var cm = cmEl.CodeMirror;
      if (cm && typeof cm.refresh === 'function') {
        // DOM 改动后刷新一次，让 CodeMirror 重算选区与滚动条位置。
        setTimeout(function () { cm.refresh(); }, 0);
      }
      root.dataset.sonicHeightLocked = '1';
    }
  }

  function start() {
    markInternalTextareas();
    lockEasyMDEHeight();
    relabelImageButtons();
    var tries = 0;
    var timer = setInterval(function () {
      markInternalTextareas();
      lockEasyMDEHeight();
      relabelImageButtons();
      tries++;
      if (tries >= 20) clearInterval(timer);
    }, 200);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
  // 同步打标记：必须早于核心在 htmx:afterSwap 后 100ms 的重复初始化。
  document.addEventListener('htmx:afterSwap', markInternalTextareas);
  document.addEventListener('htmx:afterSwap', function () { setTimeout(start, 150); });

  var observerTimer = null;
  new MutationObserver(function () {
    if (observerTimer) return;
    observerTimer = setTimeout(function () {
      observerTimer = null;
      markInternalTextareas();
      lockEasyMDEHeight();
      relabelImageButtons();
    }, 150);
  }).observe(document.body, { childList: true, subtree: true });
})();
</script>`

/** 只处理后台 HTML 页面，且仅当页面里真的存在 EasyMDE 编辑器时注入。 */
export async function injectAdminEasymdeMedia(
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

  if (!html.includes('data-editor-provider="easymde"') || html.includes(SCRIPT_MARKER)) {
    // response.text() 已经消费了响应体，这里必须返回一个新的 Response，
    // 否则下游/客户端再读取会抛 "Body has already been used"（导致 500）。
    return new Response(html, {
      status: response.status,
      statusText: response.statusText,
      headers,
    })
  }

  const marker = `<script id="${SCRIPT_MARKER}">`
  const script = EASYMDE_MEDIA_SCRIPT.replace('<script>', marker)
  const index = html.lastIndexOf('</body>')
  const body =
    index === -1 ? html + script : html.slice(0, index) + script + html.slice(index)

  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}
