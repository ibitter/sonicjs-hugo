import { describe, expect, it } from 'vitest'
import { localizeHtml, shouldLocalize } from './admin-zh'

describe('localizeHtml', () => {
  it('替换完整文本节点与属性', () => {
    const html = '<a href="/admin/dashboard" aria-label="Close menu">Dashboard</a>'
    expect(localizeHtml(html)).toBe('<a href="/admin/dashboard" aria-label="关闭菜单">仪表盘</a>')
  })

  it('不修改 script、style 与代码块', () => {
    const html = '<script>const Dashboard = 1</script><pre>Save Changes</pre><p>Save Changes</p>'
    expect(localizeHtml(html)).toBe(
      '<script>const Dashboard = 1</script><pre>Save Changes</pre><p>保存更改</p>',
    )
  })

  it('保留未收录文案与动态数字', () => {
    expect(localizeHtml('<span>1 item</span>')).toBe('<span>1 个条目</span>')
    expect(localizeHtml('<td>admin@example.com</td>')).toBe('<td>admin@example.com</td>')
  })
})

describe('shouldLocalize', () => {
  it('只匹配后台与认证路径', () => {
    expect(shouldLocalize(new Request('http://localhost:8787/admin/dashboard'))).toBe(true)
    expect(shouldLocalize(new Request('http://localhost:8787/auth/login'))).toBe(true)
    expect(shouldLocalize(new Request('http://localhost:8787/api/blog-posts'))).toBe(false)
    expect(shouldLocalize(new Request('http://localhost:8787/administrator'))).toBe(false)
  })
})
