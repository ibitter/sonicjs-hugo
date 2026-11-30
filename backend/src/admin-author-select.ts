/**
 * 后台 user 字段改为原生下拉框选择。
 *
 * 核心包对 type: 'user' 渲染一个带搜索下拉的 user-search-field-container，
 * 且页面加载时会对当前 author 值做一次 `fetch('/admin/api/users/' + id)` 来回填
 * 显示名字——但核心 adminApiRoutes 里根本没有 GET /admin/api/users 列表路由，
 * 只有 /users/:id；且旧文章的 author 可能存的是 email / 昵称，不是 UUID，
 * 导致那条 fetch 必定 404。这里在 Worker 出口注入脚本：
 *   1. 把 user-search-field-container 替换成原生 <select>，选项从新加的
 *      GET /admin/api/users 拉活跃用户列表渲染；
 *   2. 当前值如果不在列表里（旧数据存 email/昵称），追加 custom option 兜底；
 *   3. 同步隐藏 input 与 select，保存时提交用户 UUID（或兜底自定义值）。
 *
 * 后端路由追加：见 index.ts 中的 adminApiRoutes.get('/users', ...)。
 */

const SCRIPT_MARKER = 'sonic-author-select-v3'

const AUTHOR_SELECT_SCRIPT = `<script>
(function () {
  if (window.__sonicAuthorSelectV3) return;
  window.__sonicAuthorSelectV3 = true;

  var cachedUsers = null;

  // 从 /admin/api/users 拉活跃用户，带 30s 页面内缓存。
  function fetchUsers() {
    if (cachedUsers) return Promise.resolve(cachedUsers);
    return fetch('/admin/api/users', { credentials: 'same-origin' })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        cachedUsers = (data && data.data) || [];
        return cachedUsers;
      })
      .catch(function (err) {
        console.warn('[author-select] failed to load users:', err);
        return [];
      });
  }

  // Content Info 卡片里的 Author 直接渲染 data.data.author，也就是用户 UUID。
  // 这里把它解析成显示名（列表接口优先，单个用户接口兜底）。
  var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  function resolveUserName(id) {
    return fetchUsers()
      .then(function (users) {
        for (var i = 0; i < users.length; i++) {
          if (users[i].id === id) return users[i].name || users[i].email;
        }
        // 列表接口对非超管只返回自己，兜底查单个用户。
        return fetch('/admin/api/users/' + encodeURIComponent(id), { credentials: 'same-origin' })
          .then(function (r) { return r.ok ? r.json() : null; })
          .then(function (u) { return (u && (u.name || u.email)) || null; })
          .catch(function () { return null; });
      })
      .catch(function () { return null; });
  }

  function applyContentInfoAuthor() {
    var dts = document.querySelectorAll('dl dt');
    for (var i = 0; i < dts.length; i++) {
      var dt = dts[i];
      if (!/^(author|作者)$/i.test((dt.textContent || '').trim())) continue;
      var dd = dt.parentNode ? dt.parentNode.querySelector('dd') : null;
      if (!dd) continue;
      var raw = (dd.textContent || '').trim();
      if (!UUID_RE.test(raw)) continue;
      if (dd.getAttribute('data-sonic-author-resolved') === '1') continue;
      dd.setAttribute('data-sonic-author-resolved', '1');
      (function (node, id) {
        resolveUserName(id).then(function (name) {
          if (name) node.textContent = name;
          else node.removeAttribute('data-sonic-author-resolved');
        });
      })(dd, raw);
    }
  }

  function applySelect() {
    var containers = document.querySelectorAll('.user-search-field-container');
    for (var i = 0; i < containers.length; i++) {
      var container = containers[i];
      if (container.dataset.sonicAuthorSelect === '1') continue;

      var hidden = container.querySelector('input[type="hidden"]');
      if (!hidden) continue;
      var fieldId = hidden.id || hidden.name;
      var currentValue = hidden.value || '';

      var select = document.createElement('select');
      select.className = container.querySelector('input[type="text"]') ? container.querySelector('input[type="text"]').className : '';
      select.className = (select.className + ' w-full rounded-lg px-3 py-2 text-sm text-zinc-950 dark:text-white bg-white dark:bg-zinc-800 shadow-sm ring-1 ring-inset ring-zinc-950/10 dark:ring-white/10 focus:outline-none focus:ring-2 focus:ring-zinc-950 dark:focus:ring-white transition-shadow').trim();
      select.dataset.sonicAuthorField = fieldId || '';
      select.disabled = hidden.disabled;
      select.innerHTML = '<option value="">-- 加载用户中 --</option>';

      // 核心把字段值放在容器里的隐藏 input 上（name=字段名，如 name="author"），
      // 表单提交靠它。不能连同搜索框/下拉一起清掉，否则 author 根本不会被提交，
      // 保存时核心校验 “author is required” 失败 → 返回 partial 重渲染 →
      // （旧版）脚本报错 /（新版）作者下拉被清空。这里清掉搜索框和下拉后把隐藏
      // input 挂回容器，select 仅作 UI，change 时同步 hidden.value。
      while (container.firstChild) container.removeChild(container.firstChild);
      container.appendChild(hidden);
      container.appendChild(select);
      container.dataset.sonicAuthorSelect = '1';

      fetchUsers().then(function (users) {
        // 用户列表已就绪，去掉 “-- 加载用户中 --” 占位，避免它一直留在下拉里。
        select.innerHTML = '';
        var optEmpty = document.createElement('option');
        optEmpty.value = '';
        optEmpty.textContent = '-- 请选择作者 --';
        select.appendChild(optEmpty);

        var matched = false;
        for (var j = 0; j < users.length; j++) {
          var u = users[j];
          var label = u.name + (u.name !== u.email ? ' <' + u.email + '>' : '');
          var opt = document.createElement('option');
          opt.value = u.id;
          opt.textContent = label;
          if (u.id === currentValue) { opt.selected = true; matched = true; }
          select.appendChild(opt);
        }

        if (currentValue && !matched) {
          // 旧数据：author 存的是 email / 昵称 / 已停用用户，不在活跃列表里。
          // 追加 custom option 兜底，保证旧文章能打开也能保存原值。
          var custom = document.createElement('option');
          custom.value = currentValue;
          custom.textContent = '原样保留（' + currentValue + '）';
          custom.selected = true;
          custom.dataset.sonicCustom = '1';
          // 插到 empty option 之后、正常用户之前，视觉上提示这是旧值。
          select.insertBefore(custom, select.children[1]);
        }

        select.addEventListener('change', function () {
          hidden.value = select.value;
        }, true);
      });
    }
  }

  // 等 .user-search-field-container 出现（核心包是 document 直接渲染，一般在 DOMContentLoaded 前就有）。
  function waitForContainers() {
    // Content Info 作者名解析与 user 字段是否存在无关，每次都尝试。
    applyContentInfoAuthor();
    if (document.querySelectorAll('.user-search-field-container').length) {
      applySelect();
      return true;
    }
    return false;
  }

  if (waitForContainers()) {
    // 已就绪
  } else if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', waitForContainers);
  } else {
    waitForContainers();
  }

  // htmx 换页 / 组件刷新时重跑（比如新建页面用的是 HX 渲染容器）。
  document.addEventListener('htmx:afterSwap', function () {
    setTimeout(function () {
      applySelect();
      applyContentInfoAuthor();
    }, 50);
  });
  var observerTimer = null;
  new MutationObserver(function () {
    if (observerTimer) return;
    observerTimer = setTimeout(function () {
      observerTimer = null;
      applySelect();
      applyContentInfoAuthor();
    }, 150);
  }).observe(document.body, { childList: true, subtree: true });
})();
</script>`

/** 只处理后台 HTML 页面，且页面里真的存在 user 字段时注入。 */
export async function injectAdminAuthorSelect(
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

  if ((!html.includes('user-search-field-container') && !html.includes('field-author')) || html.includes(SCRIPT_MARKER)) {
    return new Response(html, {
      status: response.status,
      statusText: response.statusText,
      headers,
    })
  }

  const marker = `<script id="${SCRIPT_MARKER}">`
  const script = AUTHOR_SELECT_SCRIPT.replace('<script>', marker)
  const index = html.lastIndexOf('</body>')
  const body =
    index === -1 ? html + script : html.slice(0, index) + script + html.slice(index)

  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}
