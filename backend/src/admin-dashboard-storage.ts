/**
 * 后台首页修正与降频：
 * 1. 核心统计的是 legacy `media` 表，本安装没有这张表，上传时的双写失败又被静默忽略，
 *    所以「Media Files」一直显示 0 B、数量 0。这里从 /admin/api/storage-usage 取真实汇总。
 * 2. 核心仪表盘每秒轮询 /admin/dashboard/api/metrics，每次都会走 requireAuth，
 *    触发 better-auth 的 KV 会话读取（约 8.6 万次/天/标签页），这里放宽到 30 秒。
 */
const SCRIPT_MARKER = 'sonic-dashboard-storage-v1'

const DASHBOARD_STORAGE_SCRIPT = `<script>
(function () {
  if (window.__sonicStorageUsageV1) return;
  window.__sonicStorageUsageV1 = true;

  function formatBytes(bytes) {
    if (!bytes) return '0 B';
    var k = 1024;
    var sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    var i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), sizes.length - 1);
    return (bytes / Math.pow(k, i)).toFixed(2) + ' ' + sizes[i];
  }

  var data = null;

  function patch() {
    if (!data) return;

    // 存储卡片：第 2 项是 Media Files（第 1 项 Database，第 3 项 Cache）。
    var storage = document.getElementById('storage-usage-container');
    if (storage) {
      var rows = storage.querySelectorAll('dl > div');
      if (rows.length > 1) {
        var dd = rows[1].querySelector('dd');
        if (dd) {
          var text = formatBytes(data.bytes) + ' / \\u221E';
          if (dd.textContent !== text) dd.textContent = text;
        }
      }
    }

    // 顶部统计卡片：第 3 张是 Media Files（Collections、Content、Media、Users）。
    var stats = document.getElementById('stats-container');
    if (stats) {
      var cards = stats.querySelectorAll('dl > div');
      if (cards.length > 2) {
        var value = cards[2].querySelector('dd div');
        if (value) {
          var count = String(data.count);
          if (value.textContent !== count) value.textContent = count;
        }
      }
    }
  }

  fetch('/admin/api/storage-usage', {
    credentials: 'same-origin',
    headers: { Accept: 'application/json' }
  }).then(function (response) {
    return response.ok ? response.json() : null;
  }).then(function (json) {
    if (!json) return;
    data = json;
    patch();
    // 统计卡片与存储卡片都是 htmx 异步加载的，加载完成后需要再补一次。
    var observer = new MutationObserver(patch);
    ['storage-usage-container', 'stats-container'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) observer.observe(el, { childList: true, subtree: true });
    });
  }).catch(function () {});
})();
</script>`

export async function injectAdminDashboardStorage(
  request: Request,
  response: Response,
): Promise<Response> {
  const { pathname } = new URL(request.url)
  // /admin 会跳转到 /admin/dashboard，两者都要覆盖。
  const isDashboard =
    pathname === '/admin' ||
    pathname === '/admin/' ||
    pathname === '/admin/dashboard' ||
    pathname === '/admin/dashboard/'
  if (!isDashboard) return response

  const contentType = response.headers.get('content-type') ?? ''
  if (!contentType.includes('text/html')) return response

  const raw = await response.text()
  // 每秒轮询会带来大量 KV 会话读取，统一降频到 30 秒。
  const html = raw.replaceAll('hx-trigger="every 1s"', 'hx-trigger="every 30s"')
  const headers = new Headers(response.headers)
  headers.delete('content-length')
  headers.delete('content-encoding')

  if (!html.includes('id="storage-usage-container"') || html.includes(SCRIPT_MARKER)) {
    return new Response(html, { status: response.status, statusText: response.statusText, headers })
  }

  const script = DASHBOARD_STORAGE_SCRIPT.replace('<script>', `<script id="${SCRIPT_MARKER}">`)
  const index = html.lastIndexOf('</body>')
  const body = index === -1 ? html + script : html.slice(0, index) + script + html.slice(index)

  return new Response(body, { status: response.status, statusText: response.statusText, headers })
}
