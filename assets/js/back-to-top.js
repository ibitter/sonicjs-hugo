/**
 * 全站右下角「返回顶部」按钮。
 * 纯 DOM 注入，不依赖主题模板；主题的 pjax 换页后按钮常驻，仍然有效。
 */
(function () {
  if (document.getElementById('pj-back-to-top')) return

  var THRESHOLD = 600
  var btn = document.createElement('button')
  btn.id = 'pj-back-to-top'
  btn.type = 'button'
  btn.setAttribute('aria-label', '返回顶部')
  btn.setAttribute('title', '返回顶部')
  btn.innerHTML =
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" ' +
    'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M12 19V5"/><path d="m5 12 7-7 7 7"/></svg>'
  document.body.appendChild(btn)

  var reduceMotion =
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  var ticking = false

  function update() {
    ticking = false
    var y = window.pageYOffset || document.documentElement.scrollTop || 0
    btn.classList.toggle('is-visible', y > THRESHOLD)
  }

  function onScroll() {
    if (ticking) return
    ticking = true
    window.requestAnimationFrame(update)
  }

  btn.addEventListener('click', function () {
    if (reduceMotion) {
      window.scrollTo(0, 0)
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
  })

  window.addEventListener('scroll', onScroll, { passive: true })
  window.addEventListener('resize', onScroll, { passive: true })
  update()
})()
