/**
 * 扩展 @sonicjs-cms/core 的 FieldConfig 类型。
 *
 * 运行时 renderLexicalField / 各编辑器渲染函数会读取字段配置里的
 * `toolbar`、`height`（见 core dist chunk-HYYA772R.js 的 renderLexicalField），
 * 但 core 自带的 FieldConfig 类型声明遗漏了这两个属性，导致在 collection
 * schema 里写 `toolbar: 'full'` 会触发 TS2353（"does not exist in type
 * 'FieldConfig'"）。这里用声明合并补上，避免每次都要强转。
 */
export {};

declare module '@sonicjs-cms/core' {
  interface FieldConfig {
    /** 编辑器工具栏预设：'full' | 'standard' | 'minimal'，或自定义按钮数组。 */
    toolbar?: 'full' | 'standard' | 'minimal' | Array<string>;
    /** 编辑器编辑区高度（px）。 */
    height?: number;
  }
}
