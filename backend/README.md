# SonicJS Blog

A modern headless CMS built with [SonicJS](https://sonicjs.com) on Cloudflare's edge platform.

## Local Development

### Prerequisites

- Node.js 22.12 or higher (required by the current Wrangler toolchain)
- npm 11 or higher is recommended
- A Cloudflare account is only required for deployment; local D1, R2, and KV are emulated by Wrangler

### Install and run

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Create a gitignored `.dev.vars` file with two independent random secrets:**
   ```dotenv
   BETTER_AUTH_SECRET=replace-with-a-long-random-string
   JWT_SECRET=replace-with-a-different-long-random-string
   ```

3. **Apply the local D1 migrations and create the development administrator:**
   ```bash
   npm run db:migrate:local
   npm run seed
   ```

4. **Start the development server:**
   ```bash
   npm run dev
   ```

5. **Open the CMS:**
   - Admin: `http://localhost:8787/admin`
   - Public blog-post API: `http://localhost:8787/api/blog-posts`

   Development credentials created by `npm run seed`:
   - Email: `admin@example.com`
   - Password: `SonicJS-Dev-2026!`

   These credentials and the local seed script are for development only. Do not reuse them in production.

## Project Structure

```
sonicjs-blog/
├── src/
│   ├── collections/          # Your content type definitions
│   │   └── blog-posts.collection.ts
│   └── index.ts             # Application entry point
├── wrangler.toml            # Cloudflare Workers configuration
├── package.json
└── tsconfig.json
```

## Available Scripts

- `npm run dev` - Start development server
- `npm run deploy` - Deploy to Cloudflare
- `npm run db:migrate` - Run migrations on production database
- `npm run db:migrate:local` - Run migrations locally
- `npm run seed` - Create the local development administrator
- `npm run type-check` - Check TypeScript types
- `npm run test` - Run tests

## Creating Collections

Collections define your content types. Create a new file in `src/collections/`:

```typescript
// src/collections/products.collection.ts
import type { CollectionConfig } from '@sonicjs-cms/core'

export default {
  name: 'products',
  label: 'Products',
  fields: {
    name: { type: 'text', required: true },
    price: { type: 'number', required: true },
    description: { type: 'quill' }
  }
} satisfies CollectionConfig
```

## Admin Chinese UI

SonicJS ships an English-only admin UI with no i18n layer. This project localizes it at the Worker
boundary in `src/i18n/admin-zh.ts`: HTML responses under `/admin` and `/auth` have their text nodes
and a few attributes (`placeholder`, `title`, `aria-label`) rewritten through a dictionary.

- `script`, `style`, `svg`, `pre`, and `code` blocks are never touched
- Only whole text nodes are matched, so emails, slugs, and IDs stay intact
- Unmapped strings fall through as English; add entries to `TEXT_DICT` to extend coverage
- Tests: `src/i18n/admin-zh.test.ts`

## Front End

This Worker is a headless CMS: it serves `/admin` and the REST API only. `/` redirects to the login page.

The visitor-facing site is a separate Hugo project at `../sonicjs-hugo`, using the
[aiovtue theme](https://github.com/AIOVTUE/hugo-theme-aiovtue).
`npm run sync` there fetches `GET /api/blog-posts` and writes Markdown into `content/posts`, so the
static site only ever contains published posts.

The theme compiles SCSS, so the local Hugo binary must be the **extended** edition (the project ships
one at `sonicjs-hugo/bin/hugo.exe`, which is gitignored). To use another theme, drop it into
`sonicjs-hugo/themes/` and change `theme` in `sonicjs-hugo/hugo.toml`.

Point the sync script at a deployed Worker with:

```bash
SONICJS_API_URL=https://your-worker.workers.dev/api/blog-posts npm run build
```

Deploy the static site as a Workers asset bundle (no Pages project required):

```bash
cd ../sonicjs-hugo
SONICJS_API_URL=https://your-worker.workers.dev/api/blog-posts npm run build
npx wrangler deploy          # wrangler.toml here sets [assets] directory = "./public"
```

Keep `baseURL` in `hugo.toml` in sync with the deployed domain. After publishing a post in the CMS,
re-run the two commands above to refresh the static site.

Any other static generator (Astro, Next.js, Eleventy) can consume the same API instead.

## API Access

The blog collection allows public reads. Write operations require authentication:

- `GET /api/blog-posts` - List published blog posts
- `GET /api/collections/blog_post/content` - Equivalent collection-scoped list endpoint
- `GET /api/content/:id` - Get a single content item
- `POST /api/content` - Create a content item (requires auth)
- `PUT /api/content/:id` - Update a content item (requires auth)
- `DELETE /api/content/:id` - Delete a content item (requires auth)

## Deployment

The checked-in placeholder resource IDs work for local emulation only. They must be replaced before deployment.

1. **Login and create the Cloudflare resources:**
   ```bash
   npx wrangler login
   npx wrangler d1 create sonicjs-blog-db
   npx wrangler r2 bucket create sonicjs-blog-media
   npx wrangler kv namespace create CACHE_KV
   ```

2. **Update `wrangler.toml`:** replace `YOUR_DATABASE_ID` and `YOUR_KV_NAMESPACE_ID` with the values returned above. The R2 binding uses the bucket name directly.

3. **Apply migrations to the remote D1 database:**
   ```bash
   npx wrangler d1 migrations apply DB --remote
   ```

4. **Set production secrets:** enter a different strong random value at each prompt.
   ```bash
   npx wrangler secret put BETTER_AUTH_SECRET --env production
   npx wrangler secret put JWT_SECRET --env production
   ```

5. **Deploy the production Worker:**
   ```bash
   npx wrangler deploy --env production
   ```

6. **Create the production administrator:** open `/auth/register` on the deployed Worker and submit the registration form. The first user created through this form receives the admin role. Disable public registration in the admin settings afterwards.

No Cloudflare resources are created by the local setup commands.

## Documentation

- [SonicJS Documentation](https://sonicjs.com)
- [Collection Configuration](https://sonicjs.com/collections)
- [Plugin Development](https://sonicjs.com/plugins)
- [API Reference](https://sonicjs.com/api)

## Support

- [GitHub Issues](https://github.com/lane711/sonicjs/issues)
- [Discord Community](https://discord.gg/8bMy6bv3sZ)
- [Documentation](https://sonicjs.com)

## License

MIT
