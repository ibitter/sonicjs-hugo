/**
 * SonicJS 后台中文化。
 *
 * 核心包的后台是服务端固定英文模板，没有 i18n 语言包。
 * 这里在 Worker 出口处对 HTML 响应做文本节点改写：
 * - 只处理 /admin、/auth 下的 text/html 响应
 * - 跳过 script、style、svg、pre、code 区域
 * - 只替换完整文本节点与 placeholder/title/aria-label，避免误伤数据和脚本
 */

/** 完整文本节点 → 中文。 */
const TEXT_DICT: Record<string, string> = {
  // 布局与导航
  'Dashboard - SonicJS AI Admin': '仪表盘 - SonicJS AI 管理后台',
  'Content Management - SonicJS AI Admin': '内容管理 - SonicJS AI 管理后台',
  'Settings - SonicJS AI Admin': '设置 - SonicJS AI 管理后台',
  'Users - SonicJS AI Admin': '用户 - SonicJS AI 管理后台',
  'Media Library - SonicJS AI Admin': '媒体库 - SonicJS AI 管理后台',
  'Plugins - SonicJS AI Admin': '插件 - SonicJS AI 管理后台',
  'Login - SonicJS AI': '登录 - SonicJS AI',
  'Register - SonicJS AI': '注册 - SonicJS AI',
  Dashboard: '仪表盘',
  Content: '内容',
  Collections: '集合',
  Users: '用户',
  Plugins: '插件',
  Media: '媒体',
  'Lexical Editor': 'Lexical 编辑器',
  'Two-Factor Auth': '双因素认证',
  Docs: '文档',
  'API Docs': 'API 文档',
  'Developer Docs': '开发者文档',
  Settings: '设置',
  'My Profile': '我的资料',
  'Sign Out': '退出登录',
  'Close menu': '关闭菜单',

  // 仪表盘
  'Welcome to your SonicJS AI admin dashboard': '欢迎使用 SonicJS AI 管理后台',
  'Real-Time Analytics': '实时分析',
  'Requests per second (live)': '每秒请求数（实时）',
  Live: '实时',
  'Quick Actions': '快捷操作',
  'Create Content': '新建内容',
  'Add new blog post or page': '添加新的博客文章或页面',
  'Upload Media': '上传媒体',
  'Add images and files': '添加图片和文件',
  'Manage Users': '管理用户',
  'Add or edit user accounts': '添加或编辑用户账号',
  'System Status': '系统状态',
  'Storage Usage': '存储用量',
  Database: '数据库',
  'Unknown / 10 GB': '未知 / 10 GB',
  'Media Files': '媒体文件',
  '(Stored in R2)': '（存储于 R2）',
  'Cache (KV)': '缓存（KV）',
  '(Unlimited)': '（无限制）',
  'pending database migration(s) detected': '检测到待执行的数据库迁移',
  'Run:': '运行：',
  'View Details': '查看详情',

  // 内容管理
  'Content Management': '内容管理',
  'Manage and organize your content items': '管理并组织你的内容条目',
  'New Content': '新建内容',
  'Blog Post': '博客文章',
  Model: '模型',
  'All Models': '全部模型',
  'Email Log': '邮件日志',
  Status: '状态',
  'All Status': '全部状态',
  Draft: '草稿',
  'Under Review': '审核中',
  Scheduled: '已排期',
  Published: '已发布',
  Archived: '已归档',
  Deleted: '已删除',
  Search: '搜索',
  'Advanced Search': '高级搜索',
  Refresh: '刷新',
  'Bulk Actions': '批量操作',
  'Publish Selected': '发布所选',
  'Move to Draft': '转为草稿',
  'Delete Selected': '删除所选',
  Title: '标题',
  Author: '作者',
  Updated: '更新时间',
  Actions: '操作',
  'Confirm Bulk Action': '确认批量操作',
  Confirm: '确认',
  Cancel: '取消',
  'Search Query': '搜索关键词',
  'Search Mode': '搜索模式',
  '🤖 AI Search (Semantic)': '🤖 AI 搜索（语义）',
  '🔤 Keyword Search': '🔤 关键词搜索',
  Filters: '筛选',
  'All Collections': '全部集合',
  'Hold Ctrl/Cmd to select multiple': '按住 Ctrl/Cmd 可多选',
  'Per page:': '每页：',
  Showing: '显示',
  results: '条结果',
  to: '至',
  of: '，共',

  // 用户管理
  'User Management': '用户管理',
  'Manage user accounts and permissions': '管理用户账号与权限',
  'Add User': '添加用户',
  Export: '导出',
  'Roles &amp; Permissions': '角色与权限',
  'User Statistics': '用户统计',
  'Total Users': '用户总数',
  'Increased by': '较上期增加',
  'Active Users': '活跃用户',
  Administrators: '管理员',
  Admin: '管理员',
  'Active This Week': '本周活跃',
  'Decreased by': '较上期减少',
  Role: '角色',
  'All Roles': '全部角色',
  Editor: '编辑',
  Viewer: '访客',
  Active: '已启用',
  Inactive: '已停用',
  'All Users': '全部用户',
  'Clear Filters': '清除筛选',
  Name: '姓名',
  Email: '邮箱',
  'Last Login': '最近登录',
  Created: '创建时间',
  Never: '从未',
  'Toggle User Status': '切换用户状态',

  // 媒体库
  'Media Library': '媒体库',
  'Manage your media files and assets': '管理媒体文件与素材',
  'Upload Files': '上传文件',
  Folders: '文件夹',
  'File Types': '文件类型',
  'All Types': '全部类型',
  'Create Folder': '新建文件夹',
  'Cleanup Unused': '清理未使用项',
  'View:': '视图：',
  Grid: '网格',
  List: '列表',
  'Select All': '全选',
  'Move to Folder': '移动到文件夹',
  'Delete Selected Files': '删除所选文件',
  'No media files': '暂无媒体文件',
  'Drop files here or click to upload': '拖拽文件到此处，或点击上传',
  'PNG, JPG, GIF, PDF up to 10MB': '支持 PNG、JPG、GIF、PDF，最大 10MB',
  'Upload to folder:': '上传到文件夹：',
  'Selected Files:': '已选文件：',
  'Select a folder to move': '选择要移动到的文件夹',
  'No folders available': '暂无可用文件夹',
  'Create New Folder': '新建文件夹',
  'Folder Name': '文件夹名称',
  'Delete Files': '删除文件',

  // 设置
  General: '常规',
  Security: '安全',
  Migrations: '数据库迁移',
  'Database Tools': '数据库工具',
  'General Settings': '常规设置',
  'Site Name': '站点名称',
  'Admin Email': '管理员邮箱',
  Timezone: '时区',
  'Site Description': '站点描述',
  'A modern headless CMS powered by AI': '由 AI 驱动的现代无头 CMS',
  Language: '语言',
  'Enable maintenance mode': '启用维护模式',
  'Save Changes': '保存更改',
  'Run Migrations': '运行迁移',

  // 登录页
  'Welcome Back': '欢迎回来',
  'Sign in to your account to continue': '登录你的账号以继续',
  'Email Address': '邮箱地址',
  Password: '密码',
  'Sign In': '登录',
  'Create your account and get started': '创建账号，开始使用',
  'First Name': '名',
  'Last Name': '姓',
  'Create Account': '创建账号',
  'Already have an account?': '已有账号？',
  'Sign in here': '去登录',
  "Don't have an account?": '还没有账号？',
  'Create one here': '立即注册',

  // 插件
  'Manage and extend functionality with plugins': '使用插件管理和扩展功能',
  Categories: '分类',
  Utilities: '工具',
  Editors: '编辑器',
  Development: '开发',
  'SEO & Analytics': 'SEO 与分析',
  System: '系统',
  Demo: '示例',
  'Available to Install': '可安装',
  Available: '可用',
  Error: '错误',
  Errors: '错误',
  Total: '总计',
  Core: '核心',
  Install: '安装',
  Uninstalled: '未安装',
  'Uninstall Plugin': '卸载插件',
  Uninstall: '卸载',
  'Authentication System': '认证系统',
  'Media Manager': '媒体管理器',
  'Lexical Rich Text Editor': 'Lexical 富文本编辑器',
  'Two-Factor Authentication': '双因素认证',
  'AI Search': 'AI 搜索',
  'API Keys': 'API 密钥',
  'Analytics & Insights': '分析与洞察',
  'Cache System': '缓存系统',
  'Demo Login': '演示登录',
  'EasyMDE Markdown Editor': 'EasyMDE Markdown 编辑器',
  Forms: '表单',
  'Global Variables': '全局变量',
  'Magic Link Authentication': '魔法链接认证',
  'Menu Manager': '菜单管理器',
  'Multi-Tenant': '多租户',
  'OAuth Providers': 'OAuth 提供商',
  'OTP Login': 'OTP 登录',
  'Query Trace': '查询追踪',
  'Quill Rich Text Editor': 'Quill 富文本编辑器',
  'Redirect Management': '重定向管理',
  'Security Audit': '安全审计',
  Shortcodes: '短代码',
  'Stripe Subscriptions': 'Stripe 订阅',
  'TinyMCE Rich Text Editor': 'TinyMCE 富文本编辑器',
  'User Profiles': '用户资料',
  Versioning: '版本管理',
  'Email Reconciliation': '邮件对账',
  'A simple Hello World plugin demonstration': '一个简单的 Hello World 插件示例',
  'Configurable custom profile fields for users': '可为用户配置自定义资料字段',

  // 状态徽标等小写值
  published: '已发布',
  draft: '草稿',
}

/** 属性文本 → 中文（placeholder / title / aria-label / alt）。 */
const ATTR_DICT: Record<string, string> = {
  'Close menu': '关闭菜单',
  'Toggle plugin': '切换插件状态',
  'Toggle User Status': '切换用户状态',
  'Sign Out': '退出登录',
  Search: '搜索',
  'Search content': '搜索内容',
  'Upload Media': '上传媒体',
  'Create Folder': '新建文件夹',
  'Delete Files': '删除文件',
  'Move to Folder': '移动到文件夹',
}

const LOCALIZE_PATH_PREFIXES = ['/admin', '/auth']

/** 这些标签内部的文本不做替换，避免破坏脚本、样式与代码。 */
const SKIP_BLOCK = /<(script|style|svg|pre|code)\b[^>]*>[\s\S]*?<\/\1>/gi

const ATTR_PATTERN = /\b(placeholder|title|aria-label|alt)="([^"]*)"/g

/** 是否需要对这次请求做中文化。 */
export function shouldLocalize(request: Request): boolean {
  const { pathname } = new URL(request.url)
  return LOCALIZE_PATH_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))
}

function translatePlain(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return raw

  const mapped = TEXT_DICT[trimmed]
  if (mapped) {
    const leading = raw.slice(0, raw.indexOf(trimmed))
    const trailing = raw.slice(raw.indexOf(trimmed) + trimmed.length)
    return leading + mapped + trailing
  }

  // 带数字的动态文案，例如 "1 item"、"0 files"。
  return raw
    .replace(/(\d+)\s+items?\b/g, '$1 个条目')
    .replace(/(\d+)\s+files?\b/g, '$1 个文件')
}

/** 文本节点里可能夹着被遮罩的 svg/script 占位符，按占位符切段后再翻译。 */
function translateText(raw: string): string {
  return raw
    .split(/(\u0000\d+\u0000)/)
    .map((part) => (/^\u0000\d+\u0000$/.test(part) ? part : translatePlain(part)))
    .join('')
}

function translateAttributes(tag: string): string {
  return tag.replace(ATTR_PATTERN, (match, name: string, value: string) => {
    const mapped = ATTR_DICT[value.trim()]
    return mapped ? `${name}="${mapped}"` : match
  })
}

/** 对整页 HTML 做中文替换。 */
export function localizeHtml(html: string): string {
  const blocks: string[] = []
  // 后台模板默认输出 lang="en"，统一改成简体中文，避免浏览器按英文断词/翻译。
  const withLang = html.replace(/<html\b([^>]*)>/i, (_match, attrs: string) => {
    const rest = attrs.replace(/\slang\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i, '')
    return `<html lang="zh-CN"${rest}>`
  })
  const masked = withLang.replace(SKIP_BLOCK, (block) => {
    blocks.push(block)
    return `\u0000${blocks.length - 1}\u0000`
  })

  const parts = masked.split(/(<[^>]*>)/)
  const localized = parts
    .map((part) => {
      if (!part) return part
      if (part.startsWith('<')) return translateAttributes(part)
      return translateText(part)
    })
    .join('')

  return localized.replace(/\u0000(\d+)\u0000/g, (_match, index: string) => blocks[Number(index)] ?? '')
}

/** 对 Worker 的 HTML 响应应用中文化。 */
export async function localizeResponse(request: Request, response: Response): Promise<Response> {
  if (!shouldLocalize(request)) return response

  const contentType = response.headers.get('content-type') ?? ''
  if (!contentType.includes('text/html')) return response

  const html = await response.text()
  if (!html) return response

  const headers = new Headers(response.headers)
  headers.delete('content-length')
  headers.delete('content-encoding')
  headers.delete('etag')
  headers.set('content-type', 'text/html; charset=UTF-8')

  return new Response(localizeHtml(html), {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}
