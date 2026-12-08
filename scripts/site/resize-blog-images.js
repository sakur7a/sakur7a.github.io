import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fromHtml } from 'hast-util-from-html';
import { toHtml } from 'hast-util-to-html';
import sharp from 'sharp';
import { BLOG_ASSETS, BLOG_PREFIX } from '../../src/config/site.js';
import { responsiveImageWidths, supportsResponsiveVariants } from '../../src/features/blog/body-images.js';

const imagePrefix = `${BLOG_ASSETS}/images/`;
const imageTag = /<img\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi;
const marker = /\sdata-blog-resize="true"/;
const sizes = 'min(47.5rem, calc(100vw - clamp(2rem, 8vw, 4.5rem)))';
const minimumOriginalBytes = 96 * 1024;

function isWithin(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative && !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`);
}

async function originalFile(images, src) {
  if (typeof src !== 'string' || !src.startsWith(imagePrefix)) return;
  try {
    const url = new URL(src, 'https://blog.invalid');
    if (!url.pathname.startsWith(imagePrefix)) return;
    const file = path.resolve(images, decodeURIComponent(url.pathname.slice(imagePrefix.length)));
    if (!isWithin(images, file)) return;
    const resolved = await realpath(file);
    if (!isWithin(images, resolved)) return;
    return { file: resolved, url };
  } catch {
    return;
  }
}

async function buildVariants(file, assets) {
  let metadata;
  let images;
  try {
    const original = await readFile(file);
    if (original.length < minimumOriginalBytes) return;
    metadata = await sharp(original).metadata();
    if (!supportsResponsiveVariants(metadata)) return;
    // Animated PNG may be reported by libvips as a normal PNG image.
    if (metadata.format === 'png' && original.includes('acTL')) return;
    if (metadata.format === 'webp' && original.includes('ANIM')) return;

    images = (await Promise.all(responsiveImageWidths.map(async width => {
      const buffer = await sharp(original).autoOrient().resize({ width }).webp({ quality: 82 }).toBuffer();
      return { width, buffer };
    }))).filter(image => image.buffer.length < original.length);
  } catch {
    return;
  }
  if (!images.length) return;

  const variants = await Promise.all(images.map(async ({ width, buffer }) => {
    const hash = createHash('sha256').update(buffer).digest('hex').slice(0, 16);
    const name = `blog-image-${width}w-${hash}.webp`;
    const output = path.join(assets, name);
    try {
      await writeFile(output, buffer, { flag: 'wx' });
    } catch (error) {
      if (error.code !== 'EEXIST' || !isWithin(assets, await realpath(output))) throw error;
    }
    return `/_astro/${name} ${width}w`;
  }));
  return { ...metadata.autoOrient, variants };
}

export default function resizeBlogImages() {
  return {
    name: 'resize-blog-images',
    hooks: {
      'astro:build:done': async ({ dir }) => {
        const root = await realpath(fileURLToPath(dir));
        const blog = path.join(root, BLOG_PREFIX.slice(1));
        const images = path.join(root, imagePrefix.slice(1));
        const assetsDirectory = path.join(root, '_astro');
        await mkdir(assetsDirectory, { recursive: true });
        const assets = await realpath(assetsDirectory);
        if (!isWithin(root, assets)) throw new Error('Image output must stay within the site build directory');

        const variantsByFile = new Map();
        const files = await readdir(blog, { recursive: true, withFileTypes: true });
        await Promise.all(files.filter(entry => entry.isFile() && entry.name === 'index.html'
          && /^\d{4}-\d{2}-\d{2}\/[^/]+$/.test(path.relative(blog, entry.parentPath).split(path.sep).join('/')))
          .map(async entry => {
            const file = path.join(entry.parentPath, entry.name);
            const html = await readFile(file, 'utf8');
            const sidebarSize = html.includes('<aside class="post-toc"') ? '(min-width: 76rem) 50.5rem, ' : '';
            const coverSizes = `${sidebarSize}(min-width: 64rem) 52.5rem, ${sizes}`;
            const replacements = await Promise.all([...html.matchAll(imageTag)].filter(([tag]) => marker.test(tag)).map(async ([tag]) => {
              const image = fromHtml(tag, { fragment: true }).children[0];
              if (image?.tagName !== 'img' || image.properties.dataBlogResize !== 'true') return [tag, tag];
              const { properties } = image;
              delete properties.dataBlogResize;
              const original = await originalFile(images, properties.src);
              if (original) {
                if (!variantsByFile.has(original.file)) variantsByFile.set(original.file, buildVariants(original.file, assets));
                const result = await variantsByFile.get(original.file);
                if (result) {
                  const { pathname, search, hash } = original.url;
                  const source = `${pathname}${search}${hash}`.replaceAll(',', '%2C');
                  properties.srcSet = [...result.variants, `${source} ${result.width}w`].join(', ');
                  properties.sizes = properties.className?.includes('post-cover') ? coverSizes : sizes;
                  properties.dataPswpSrc = properties.src;
                  properties.dataPswpWidth = result.width;
                  properties.dataPswpHeight = result.height;
                }
              }
              return [tag, toHtml(image)];
            }));
            if (!replacements.length) return;
            const tags = new Map(replacements);
            await writeFile(file, html.replace(imageTag, tag => tags.get(tag) ?? tag));
          }));
      },
    },
  };
}
