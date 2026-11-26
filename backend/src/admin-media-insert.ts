/**
 * 后台富文本编辑器：从媒体库插入图片。
 *
 * 核心包的 Lexical 编辑器工具栏只有文字格式按钮，没有图片。这里在 Worker
 * 响应出口注入一小段脚本，做到三件事：
 *   1. 在编辑器初始化前把自定义图片节点注册进 Lexical（否则含 <img> 的文章
 *      重新编辑时图片会被丢弃）；
 *   2. 给每个编辑器工具栏加一个“插入图片”按钮；
 *   3. 复用后台已有的媒体选择弹窗（/admin/media/selector），选中的图片以
 *      自定义节点插入正文，保存时导出为 <img src="/files/...">。
 */

const SCRIPT_MARKER = 'sonic-media-insert-v1'

const MEDIA_INSERT_SCRIPT = `<script>
(function () {
  if (window.__sonicMediaInsertV1) return;
  window.__sonicMediaInsertV1 = true;

  var NODE_TYPE = 'sonic-image';
  var ImageNodeClass = null;
  var pendingEditor = null;
  var pickerWrapped = false;

  var ICON = '<svg width="16" height="16" fill="currentColor" viewBox="0 0 16 16"><path d="M4.5 3.5h7a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1zm.5 7.5h6l-1.75-2.33-1.25 1.5-1-1.17L5 11z"/><circle cx="6.25" cy="6" r="1"/></svg>';

  // 从已注册的节点类反推 ElementNode 基类，避免额外 import lexical。
  function getElementNodeBase() {
    var L = window.__lexical;
    if (!L) return null;
    var sample = L.HeadingNode || L.QuoteNode || L.LinkNode || L.ListNode;
    return sample ? Object.getPrototypeOf(sample) : null;
  }

  function defineImageNode() {
    if (ImageNodeClass) return ImageNodeClass;
    var ElementNode = getElementNodeBase();
    if (!ElementNode) return null;

    class SonicImageNode extends ElementNode {
      static getType() { return NODE_TYPE; }
      static clone(node) { return new SonicImageNode(node.__src, node.__alt, node.__key); }
      constructor(src, alt, key) {
        super(key);
        this.__src = src || '';
        this.__alt = alt || '';
      }
      static importDOM() {
        return {
          img: function () {
            return {
              conversion: function (domNode) {
                return {
                  node: new SonicImageNode(
                    domNode.getAttribute('src') || '',
                    domNode.getAttribute('alt') || ''
                  )
                };
              },
              priority: 3
            };
          }
        };
      }
      static importJSON(json) { return new SonicImageNode(json.src, json.alt); }
      exportJSON() { return { type: NODE_TYPE, version: 1, src: this.__src, alt: this.__alt }; }
      createDOM() {
        var img = document.createElement('img');
        img.src = this.__src;
        if (this.__alt) img.alt = this.__alt;
        img.className = 'sonic-inline-image';
        img.loading = 'lazy';
        img.style.maxWidth = '100%';
        img.style.height = 'auto';
        img.style.borderRadius = '0.5rem';
        img.style.verticalAlign = 'middle';
        return img;
      }
      updateDOM() { return false; }
      exportDOM() { return { element: this.createDOM() }; }
      isInline() { return true; }
      canBeEmpty() { return false; }
    }

    Object.freeze(SonicImageNode);
    Object.freeze(SonicImageNode.prototype);
    ImageNodeClass = SonicImageNode;
    return ImageNodeClass;
  }

  // 让核心的 createEditor 每次都带上图片节点（必须在编辑器初始化之前调用）。
  function patchCreateEditor() {
    var L = window.__lexical;
    if (!L || !L.loaded) return false;
    if (!defineImageNode()) return false;
    if (!L.__sonicImagePatched) {
      var originalCreate = L.createEditor;
      L.createEditor = function (config) {
        config = config || {};
        var nodes = Array.isArray(config.nodes) ? config.nodes.slice() : [];
        if (nodes.indexOf(ImageNodeClass) === -1) nodes.push(ImageNodeClass);
        config.nodes = nodes;
        return originalCreate.call(this, config);
      };
      L.__sonicImagePatched = true;
    }
    return true;
  }

  // 兜底：编辑器已经创建完成时，直接把节点补进私有注册表。
  function registerOnEditor(editor) {
    if (!editor || editor.__sonicImageRegistered || !ImageNodeClass) return;
    editor.__sonicImageRegistered = true;
    try {
      if (editor._nodes && !editor._nodes.has(NODE_TYPE)) {
        editor._nodes.set(NODE_TYPE, { klass: ImageNodeClass, replace: function (node) { return node; } });
      }
      if (editor._htmlConversions) {
        var conversion = ImageNodeClass.importDOM().img;
        var existing = editor._htmlConversions.get('img') || [];
        if (existing.indexOf(conversion) === -1) {
          editor._htmlConversions.set('img', existing.concat([conversion]));
        }
      }
    } catch (err) {
      console.warn('[media-insert] register failed', err);
    }
  }

  function insertImage(editor, url, alt) {
    var L = window.__lexical;
    editor.update(function () {
      var node = new ImageNodeClass(url, alt || '');
      var selection = L.$getSelection();
      if (selection && L.$isRangeSelection(selection)) {
        selection.insertNodes([node]);
      } else {
        L.$getRoot().append(node);
      }
    });
    editor.focus();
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
        try {
          insertImage(editor, mediaUrl, filename);
        } catch (err) {
          console.error('[media-insert]', err);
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

  function addToolbarButtons(scope) {
    var root = scope && scope.querySelectorAll ? scope : document;
    var wrappers = root.querySelectorAll('.lexical-editor-wrapper');
    Array.prototype.forEach.call(wrappers, function (wrapper) {
      var fieldId = wrapper.getAttribute('data-field-id');
      if (!fieldId) return;

      var editorEl = document.getElementById(fieldId + '-editor');
      if (editorEl && editorEl._lexicalEditor) registerOnEditor(editorEl._lexicalEditor);

      var toolbar = document.getElementById(fieldId + '-toolbar');
      if (!toolbar || toolbar.querySelector('[data-sonic-media-btn]')) return;

      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'lexical-toolbar-btn';
      button.setAttribute('data-sonic-media-btn', '1');
      button.title = '从媒体库插入图片';
      button.setAttribute('aria-label', '从媒体库插入图片');
      button.innerHTML = ICON;
      button.addEventListener('mousedown', function (event) { event.preventDefault(); });
      button.addEventListener('click', function (event) {
        event.preventDefault();
        var el = document.getElementById(fieldId + '-editor');
        var editor = el && el._lexicalEditor;
        if (!editor) {
          alert('编辑器尚未就绪，请稍后重试');
          return;
        }
        openPicker(editor);
      });
      toolbar.appendChild(button);
    });
  }

  function installHook() {
    var originalInit = window.initializeLexicalEditors;
    if (typeof originalInit === 'function' && !originalInit.__sonicPatched) {
      var wrapped = function (scope) {
        if (patchCreateEditor()) addToolbarButtons(scope || document);
        return originalInit.call(this, scope);
      };
      wrapped.__sonicPatched = true;
      window.initializeLexicalEditors = wrapped;
    }

    // 编辑器已经初始化过（罕见：本脚本晚于核心初始化执行）。
    if (patchCreateEditor()) addToolbarButtons(document);
  }

  if (typeof window.initializeLexicalEditors === 'function') {
    installHook();
  } else {
    document.addEventListener('DOMContentLoaded', installHook);
  }
  window.addEventListener('lexical:ready', installHook);
  document.addEventListener('htmx:afterSwap', function (event) {
    if (patchCreateEditor()) addToolbarButtons(event.target || document);
  });
})();
</script>`

/** 只处理后台 HTML 页面，且仅当页面里真的存在 Lexical 编辑器时注入。 */
export async function injectAdminMediaInsert(request: Request, response: Response): Promise<Response> {
  const { pathname } = new URL(request.url)
  if (!(pathname === '/admin' || pathname.startsWith('/admin/'))) return response

  const contentType = response.headers.get('content-type') ?? ''
  if (!contentType.includes('text/html')) return response

  const html = await response.text()
  const headers = new Headers(response.headers)
  headers.delete('content-length')
  headers.delete('content-encoding')

  if (!html.includes('lexical-editor-wrapper') || html.includes(SCRIPT_MARKER)) {
    return new Response(html, { status: response.status, statusText: response.statusText, headers })
  }

  const marker = `<script id="${SCRIPT_MARKER}">`
  const script = MEDIA_INSERT_SCRIPT.replace('<script>', marker)
  const index = html.lastIndexOf('</body>')
  const body = index === -1 ? html + script : html.slice(0, index) + script + html.slice(index)

  return new Response(body, { status: response.status, statusText: response.statusText, headers })
}
