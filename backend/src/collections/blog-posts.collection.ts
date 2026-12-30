/**
 * Blog Posts Collection
 *
 * Example collection configuration for blog posts
 */

import type { CollectionConfig } from '@sonicjs-cms/core';

export default {
  name: 'blog_post',
  displayName: 'Blog Post',
  slug: 'blog-posts',
  description: 'Manage your blog posts',
  icon: '📝',

  schema: {
    type: 'object',
    properties: {
      title: {
        type: 'string',
        title: 'Title',
        required: true,
        maxLength: 200,
      },
      slug: {
        type: 'slug',
        title: 'URL Slug',
        required: true,
        maxLength: 200,
      },
      cover: {
        type: 'media',
        title: '封面图',
        description: '列表缩略图与文章头图；留空则使用站点默认封面',
      },
      excerpt: {
        type: 'string',
        title: '摘要',
        description: '列表卡片与搜索结果展示的简介；留空则自动截取正文',
        maxLength: 200,
      },
      content: {
        type: 'easymde',
        title: 'Content',
        required: true,
        toolbar: 'full',
        height: 500,
      },
      author: {
        type: 'user',
        title: '作者',
        required: true,
      },
      category: {
        type: 'select',
        title: '分类',
        enum: ['技术', '生活', '随笔', '读书', '折腾'],
        enumLabels: ['技术', '生活', '随笔', '读书', '折腾'],
      },
      tags: {
        type: 'array',
        title: '标签',
        items: { type: 'string', title: '标签' },
        description: '下方输入框添加，回车或点击按钮新增；点击已显示标签的 × 可删除',
      },
      publishedAt: {
        type: 'datetime',
        title: 'Published Date',
      },
    },
    required: ['title', 'slug', 'content', 'author'],
  },

  // List view configuration
  listFields: ['title', 'author', 'status', 'publishedAt'],
  searchFields: ['title', 'content', 'author'],
  defaultSort: 'createdAt',
  defaultSortOrder: 'desc',

  // Mark as config-managed (code-based) collection
  managed: true,
  isActive: true,

  // Opt in to public read access. Without this, only authenticated users
  // (admin/editor) can read content via the API. See docs/authentication.md.
  access: {
    public: ['read'],
  },

  // Per-collection cache override. TTL in seconds; falls back to the cache plugin
  // default (CACHE_CONFIGS.api.ttl, currently 300s) if unset.
  cache: {
    enabled: true,
    ttl: 5,
  },
} satisfies CollectionConfig;
