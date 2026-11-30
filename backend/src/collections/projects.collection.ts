/**
 * Projects Collection
 *
 * 首页「项目展示」卡片的数据源。后台维护后由
 * scripts/sync-projects.mjs 同步为 data/projects.yaml，Hugo 构建时读取。
 */

import type { CollectionConfig } from '@sonicjs-cms/core';

const STATUS_OPTIONS = ['维护中', '已归档', '计划中'];

export default {
  name: 'project',
  displayName: '项目',
  slug: 'projects',
  description: '首页项目展示卡片',
  icon: '🚀',

  schema: {
    type: 'object',
    properties: {
      name: {
        type: 'string',
        title: '项目名称',
        required: true,
        maxLength: 100,
      },
      slug: {
        type: 'slug',
        title: 'URL Slug',
        description: '项目详情页地址 /projects/<slug>/，可用「Regenerate from name」从项目名称生成',
        required: true,
        maxLength: 100,
      },
      summary: {
        type: 'textarea',
        title: '简介',
        description: '一句话说明项目做什么',
        maxLength: 300,
      },
      content: {
        type: 'easymde',
        title: '项目详情',
        description: 'Markdown 内容，可用工具栏从媒体库插入图片',
        toolbar: 'full',
        height: 400,
      },
      // 注意：不能叫 status —— content.status 是核心的发布状态列（draft/published），
      // 同名自定义字段会把发布状态覆盖掉，导致公开 API 查不到已发布项目。
      projectStatus: {
        type: 'select',
        title: '状态',
        enum: STATUS_OPTIONS,
        enumLabels: STATUS_OPTIONS,
        default: '维护中',
      },
      stack: {
        type: 'tags',
        title: '技术栈',
        description: '输入后回车添加，支持多个',
        placeholder: '如：TypeScript, Cloudflare Workers, Hugo',
      } as unknown as CollectionConfig['schema']['properties']['stack'],
      cover: {
        type: 'media',
        title: '封面图',
        description: '建议 16:9；留空显示渐变占位',
      },
      repo: {
        type: 'url',
        title: '源码地址',
      },
      demo: {
        type: 'url',
        title: '演示地址',
      },
      link: {
        type: 'url',
        title: '卡片跳转',
        description: '留空时依次使用演示地址、源码地址',
      },
      order: {
        type: 'number',
        title: '排序',
        description: '数字越小越靠前，留空按更新时间倒序',
      },
    },
    required: ['name', 'slug'],
  },

  listFields: ['name', 'slug', 'projectStatus', 'order'],
  searchFields: ['name', 'summary', 'stack'],
  // 卡片排序由 sync-projects.mjs 读取 order 字段处理；后台列表按创建时间倒序。
  defaultSort: 'createdAt',
  defaultSortOrder: 'desc',

  managed: true,
  isActive: true,

  access: {
    public: ['read'],
  },

  cache: {
    enabled: true,
    ttl: 5,
  },
} satisfies CollectionConfig;
