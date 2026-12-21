import { defineConfig } from 'astro/config';
import { unified } from '@astrojs/markdown-remark';
import remarkMath from 'remark-math';
import rehypeRaw from 'rehype-raw';
import { SITE_ORIGIN } from './src/config/site.js';
import { mathHandlers, rehypeCompatibility, remarkDefaultCodeLanguage } from './src/features/blog/markdown.js';
import { withStaticMath } from './src/features/blog/math-markup.js';
import genericCode from './src/features/blog/generic-code.tmLanguage.json' with { type: 'json' };
import subsetTitleFonts from './scripts/site/subset-title-fonts.js';
import resizeBlogImages from './scripts/site/resize-blog-images.js';

export default defineConfig({
  site: SITE_ORIGIN,
  output: 'static',
  integrations: [subsetTitleFonts(), resizeBlogImages()],
  build: { format: 'preserve' },
  trailingSlash: 'ignore',
  compressHTML: false,
  markdown: {
    shikiConfig: {
      themes: { light: 'github-light', dark: 'github-dark' },
      langs: [genericCode],
    },
    processor: withStaticMath(unified({
      // Preserve apostrophes and paired single quotes in both preview and HTML.
      smartypants: {
        openingQuotes: { single: "'", double: '“' },
        closingQuotes: { single: "'", double: '”' },
        backticks: false,
      },
      remarkPlugins: [remarkMath, remarkDefaultCodeLanguage],
      remarkRehype: { handlers: mathHandlers },
      rehypePlugins: [rehypeRaw, rehypeCompatibility],
    })),
  },
});
