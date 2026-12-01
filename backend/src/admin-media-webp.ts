/**
 * 后台媒体库上传：在浏览器里先把图片压缩成 WebP，再交给原来的上传流程。
 *
 * 为什么不在 Worker 里转：WebP 编码需要 WASM 编码器，CPU 开销大，
 * Workers 免费版只有 10ms CPU/请求，大图很容易超限；浏览器有原生编码器，
 * 零服务端成本，转换后的文件进入 R2，后续 /files/* 直接按 WebP 提供。
 *
 * 只处理 JPEG/PNG/BMP/TIFF；GIF、APNG（都会丢动画）、SVG、WebP/AVIF（已压缩）、
 * PDF/视频原样放行。转换后如果体积没有明显变小，也保留原文件。
 */

const SCRIPT_MARKER = 'sonic-media-webp-v2'

const MEDIA_WEBP_SCRIPT = `<script>
(function () {
  if (window.__sonicMediaWebpV2) return;
  window.__sonicMediaWebpV2 = true;

  var MAX_SIDE = 2000;
  var QUALITY = 0.82;
  var CONVERTIBLE = /^image\\/(jpeg|png|bmp|tiff?)$/i;

  function encode(canvas) {
    if (canvas.convertToBlob) {
      return canvas.convertToBlob({ type: 'image/webp', quality: QUALITY });
    }
    return new Promise(function (resolve, reject) {
      canvas.toBlob(function (blob) {
        blob ? resolve(blob) : reject(new Error('webp encode failed'));
      }, 'image/webp', QUALITY);
    });
  }

  // APNG 的 MIME 也是 image/png，画布转换只会保留第一帧，因此先扫 PNG 块，
  // 发现 acTL（动画控制块）就跳过。
  async function isAnimatedPng(file) {
    if (file.type !== 'image/png') return false;
    try {
      var buffer = await file.slice(0, 65536).arrayBuffer();
      var bytes = new Uint8Array(buffer);
      var pos = 8; // 跳过 8 字节 PNG 签名
      while (pos + 8 <= bytes.length) {
        var length = ((bytes[pos] << 24) | (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3]) >>> 0;
        var type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
        if (type === 'acTL') return true;
        if (type === 'IDAT' || type === 'IEND') return false;
        pos += 12 + length;
      }
    } catch (error) {
      console.warn('[webp] apng check failed', error);
    }
    return false;
  }

  async function convert(file) {
    if (!CONVERTIBLE.test(file.type) || typeof createImageBitmap !== 'function') return file;
    if (await isAnimatedPng(file)) return file;
    try {
      var bitmap = await createImageBitmap(file);
      var scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
      var width = Math.max(1, Math.round(bitmap.width * scale));
      var height = Math.max(1, Math.round(bitmap.height * scale));

      var canvas;
      if (typeof OffscreenCanvas !== 'undefined') {
        canvas = new OffscreenCanvas(width, height);
      } else {
        canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
      }
      canvas.getContext('2d').drawImage(bitmap, 0, 0, width, height);
      if (bitmap.close) bitmap.close();

      var blob = await encode(canvas);
      // 浏览器不支持 WebP 编码时会回退成 PNG，这种情况保留原图。
      if (!blob || blob.type !== 'image/webp') return file;
      // 压缩收益不明显时保留原图，避免反而变大。
      if (blob.size >= file.size * 0.95) return file;

      var name = file.name.replace(/\\.[^.]+$/, '') + '.webp';
      return new File([blob], name, { type: 'image/webp', lastModified: Date.now() });
    } catch (error) {
      console.warn('[webp] convert failed, keep original', file.name, error);
      return file;
    }
  }

  async function convertAll(files) {
    var result = [];
    for (var i = 0; i < files.length; i++) result.push(await convert(files[i]));
    return result;
  }

  function apply(files) {
    if (typeof window.handleFileSelect === 'function') {
      window.handleFileSelect(files);
      return;
    }
    var input = document.getElementById('file-input');
    if (!input) return;
    var dt = new DataTransfer();
    files.forEach(function (file) { dt.items.add(file); });
    input.files = dt.files;
    // 核心脚本没有暴露 handleFileSelect 时，自己触发一次 change 让它接管，
    // 同时用标记避免再次进入本脚本的拦截逻辑。
    window.__sonicMediaWebpSkip = true;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function handled() {
    var input = document.getElementById('file-input');
    return Boolean(input || document.getElementById('upload-zone'));
  }

  // 拦截 change 事件，阻止核心脚本先拿到原图。
  document.addEventListener('change', function (event) {
    if (window.__sonicMediaWebpSkip) {
      window.__sonicMediaWebpSkip = false;
      return;
    }
    var input = event.target;
    if (!input || input.id !== 'file-input' || !input.files || !input.files.length) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    convertAll(Array.prototype.slice.call(input.files)).then(apply);
  }, true);

  // 拖拽上传直接走 dataTransfer，不会触发 change，单独拦截。
  document.addEventListener('drop', function (event) {
    if (!handled()) return;
    var zone = event.target && event.target.closest ? event.target.closest('#upload-zone') : null;
    if (!zone) return;
    var dt = event.dataTransfer;
    if (!dt || !dt.files || !dt.files.length) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    convertAll(Array.prototype.slice.call(dt.files)).then(apply);
  }, true);
})();
</script>`

/** 只处理媒体库页面；页面里没有上传控件时不做任何改动。 */
export async function injectAdminMediaWebp(request: Request, response: Response): Promise<Response> {
  const { pathname } = new URL(request.url)
  if (!(pathname === '/admin/media' || pathname.startsWith('/admin/media/'))) return response

  const contentType = response.headers.get('content-type') ?? ''
  if (!contentType.includes('text/html')) return response

  const html = await response.text()
  const headers = new Headers(response.headers)
  headers.delete('content-length')
  headers.delete('content-encoding')

  if (!html.includes('id="file-input"') || html.includes(SCRIPT_MARKER)) {
    return new Response(html, { status: response.status, statusText: response.statusText, headers })
  }

  const script = MEDIA_WEBP_SCRIPT.replace('<script>', `<script id="${SCRIPT_MARKER}">`)
  const index = html.lastIndexOf('</body>')
  const body = index === -1 ? html + script : html.slice(0, index) + script + html.slice(index)

  return new Response(body, { status: response.status, statusText: response.statusText, headers })
}
