/**
 * 显式注册 easy-mdx（EasyMDE Markdown 编辑器）插件。
 *
 * 背景：content 字段用 type: 'easymde'，核心只有在 easy-mdx 插件 active 时才渲染
 * EasyMDE，否则回退成普通 textarea。但核心的启动同步（pruneStaleUserPlugins）会把
 * DB 里已激活、却不在当前「已接线（wired）插件列表」中的非核心插件标记为 stale 并
 * 停用。easy-mdx 不在核心默认接线列表（corePluginsBeforeCatchAll 只含 lexical 等），
 * 所以单靠 ensureEasyMdxActive 激活它，冷启动时仍会被核心改回 inactive，导致渲染
 * 回退。把它加进 createSonicJSApp 的 plugins.register 后，它进入 wired 集合（核心用
 * plugin.id ?? plugin.name 与 documents.slug 比对），不再被停用；是否渲染仍由
 * isPluginActive('easy-mdx') 控制（documents 行由 ensure-plugins 建好并激活）。
 *
 * 注意：这里用对象字面量而不是 definePlugin，因为核心配置里的 Plugin 接口与
 * definePlugin 返回的 DefinedPlugin 在 routes 类型上不兼容（项目开启了
 * exactOptionalPropertyTypes）。我们只需要它出现在 wired 集合里，不需要它挂载任何
 * 路由/hook，所以最小对象即可。
 */
export const easyMdxPlugin = {
  name: 'easy-mdx',
  version: '1.0.0',
  description: 'Markdown editor (EasyMDE) for richtext content fields.',
}
