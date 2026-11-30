/**
 * 媒体选择器弹窗：给核心的 /admin/media/selector 增加「加载更多」。
 *
 * 背景：核心的 selector 固定 limit 24 且没有 offset/分页参数，媒体文件超过 24 个后
 * 更早的图片在弹窗里根本拿不到。这里做两件事：
 *   1. 在 adminApiRoutes 上补一个支持 offset/search 的列表接口
 *      GET /admin/api/media/selector-more（沿用核心 media_asset documents 的查询
 *      与卡片结构，见 core 的 MediaDocumentService.list / mediaDocToFile）；
 *   2. 在后台页面注入脚本，给 #media-selector-grid 末尾追加「加载更多」按钮，
 *      滚动到底部自动加载；搜索框触发 htmx 替换网格后自动重新挂载。
 */

const SCRIPT_MARKER = 'sonic-media-paging-v1'

/** 与核心 /admin/media/selector 的每页数量保持一致。 */
export const MEDIA_PAGE_SIZE = 24

const MEDIA_PAGING_SCRIPT = `<script id="${SCRIPT_MARKER}">
(function () {
  if (window.__sonicMediaPagingV1) return;
  window.__sonicMediaPagingV1 = true;

  function attach(grid) {
    if (!grid || grid.dataset.sonicPaging === '1') return;
    grid.dataset.sonicPaging = '1';

    var bar = document.createElement('div');
    bar.className = 'col-span-full flex justify-center pt-2';
    bar.innerHTML = '<button type="button" class="px-4 py-2 rounded-lg bg-zinc-950 dark:bg-white text-sm font-semibold text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-100 transition-colors">加载更多</button>';
    var button = bar.querySelector('button');
    grid.appendChild(bar);

    var loading = false;
    var done = false;

    function currentOffset() {
      return grid.querySelectorAll('[data-media-id]').length;
    }

    function load() {
      if (loading || done) return;
      loading = true;
      button.disabled = true;
      button.textContent = '加载中…';
      var searchEl = document.getElementById('media-selector-search');
      var search = searchEl && searchEl.value ? searchEl.value : '';
      var url = '/admin/api/media/selector-more?offset=' + currentOffset() +
        '&search=' + encodeURIComponent(search);
      fetch(url, { credentials: 'same-origin' })
        .then(function (res) {
          if (!res.ok) throw new Error('HTTP ' + res.status);
          return res.json();
        })
        .then(function (data) {
          if (data && data.html) bar.insertAdjacentHTML('beforebegin', data.html);
          if (!data || !data.hasMore) {
            done = true;
            button.textContent = '已加载全部';
            button.disabled = true;
          } else {
            button.textContent = '加载更多';
            button.disabled = false;
          }
        })
        .catch(function (err) {
          console.error('[media-paging]', err);
          button.textContent = '加载失败，点击重试';
          button.disabled = false;
        })
        .then(function () {
          loading = false;
        });
    }

    button.addEventListener('click', load);
    grid.addEventListener('scroll', function () {
      if (grid.scrollTop + grid.clientHeight >= grid.scrollHeight - 40) load();
    });
  }

  function scan() {
    attach(document.getElementById('media-selector-grid'));
  }

  function boot() {
    document.addEventListener('htmx:afterSwap', scan);
    document.addEventListener('htmx:afterSettle', scan);
    var tries = 0;
    var timer = setInterval(function () {
      scan();
      if (++tries >= 20) clearInterval(timer);
    }, 250);
    new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
    scan();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
</script>`

type MediaDocumentData = {
  filename?: string
  originalName?: string
  mimeType?: string
  size?: number
  r2Key?: string
  alt?: string
}

export type MediaDocumentRow = {
  id?: string
  root_id?: string
  data?: string | MediaDocumentData | null
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** 内联 onclick 里的单引号字符串转义。 */
function escapeJsString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r?\n/g, ' ')
}

export function formatFileSize(bytes: number): string {
  if (!bytes) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  return `${(bytes / Math.pow(1024, index)).toFixed(index === 0 ? 0 : 1)} ${units[index]}`
}

/**
 * 渲染与核心选择器一致的媒体卡片（class / data-media-id / selectMediaFile 参数）。
 * 与 core 的 mediaDocToFile 对齐：id 用 root_id，图片地址是 /files/<r2Key>。
 */
export function renderMediaCard(row: MediaDocumentRow): string {
  let data: MediaDocumentData = {}
  if (typeof row.data === 'string') {
    try {
      data = JSON.parse(row.data) as MediaDocumentData
    } catch {
      data = {}
    }
  } else if (row.data) {
    data = row.data
  }

  const id = row.root_id ?? row.id ?? ''
  const filename = data.filename ?? ''
  const originalName = data.originalName ?? filename
  const mime = data.mimeType ?? ''
  const publicUrl = `/files/${data.r2Key ?? ''}`
  const alt = data.alt && data.alt.trim() ? data.alt : originalName
  const size = formatFileSize(Number(data.size) || 0)
  const extension = (filename.split('.').pop() ?? 'FILE').toUpperCase()

  const preview = mime.startsWith('image/')
    ? `<img src="${escapeHtml(publicUrl)}" alt="${escapeHtml(alt)}" class="w-full h-full object-cover" loading="lazy">`
    : mime.startsWith('video/')
      ? `<video src="${escapeHtml(publicUrl)}" class="w-full h-full object-cover" muted></video>`
      : `<div class="w-full h-full flex items-center justify-center bg-zinc-100 dark:bg-zinc-700"><span class="text-xs text-zinc-500 dark:text-zinc-400">${escapeHtml(extension)}</span></div>`

  const selectArgs = `'${escapeJsString(id)}', '${escapeJsString(publicUrl)}', '${escapeJsString(filename)}'`

  return `
<div class="relative group cursor-pointer rounded-lg overflow-hidden bg-zinc-50 dark:bg-zinc-800 shadow-sm hover:shadow-md transition-shadow" data-media-id="${escapeHtml(id)}">
  <div class="aspect-square relative">
    ${preview}
    <div class="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
      <button type="button" onclick="selectMediaFile(${selectArgs})" class="px-4 py-2 bg-white dark:bg-zinc-900 text-zinc-950 dark:text-white rounded-lg font-medium hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors">Select</button>
    </div>
  </div>
  <div class="p-2">
    <p class="text-xs text-zinc-700 dark:text-zinc-300 truncate" title="${escapeHtml(originalName)}">${escapeHtml(originalName)}</p>
    <p class="text-xs text-zinc-500 dark:text-zinc-400">${escapeHtml(size)}</p>
  </div>
</div>`
}

/** 只处理后台 HTML 页面，且每个页面只注入一次。 */
export async function injectAdminMediaPaging(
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

  if (html.includes(SCRIPT_MARKER)) {
    return new Response(html, {
      status: response.status,
      statusText: response.statusText,
      headers,
    })
  }

  // 注入到 </head> 前：</head> 不会出现在内联脚本字符串里，比 </body> 可靠。
  const headIndex = html.indexOf('</head>')
  const body =
    headIndex === -1
      ? html + MEDIA_PAGING_SCRIPT
      : html.slice(0, headIndex) + MEDIA_PAGING_SCRIPT + html.slice(headIndex)

  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}
