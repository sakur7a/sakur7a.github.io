import { createHash } from 'node:crypto';
import { readFile, readdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import subsetFont from 'subset-font';

const markedStyle = /<style\b(?=[^>]*\sdata-blog-title-fonts(?:\s|=|>))[^>]*>[\s\S]*?<\/style>/gi;
const fullFontName = /^noto-serif-sc-[\w-]+-700-normal\.[\w-]+\.woff2$/i;
const fontUrl = /url\(\s*(["']?)(\/_astro\/noto-serif-sc-[\w-]+-700-normal\.[\w-]+\.woff2)\1\s*\)/i;

export default function subsetTitleFonts() {
  return {
    name: 'subset-blog-title-fonts',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        const root = fileURLToPath(dir);
        const assets = await readdir(root, { recursive: true, withFileTypes: true });
        const files = assets
          .filter(entry => entry.isFile() && /\.(?:html|css|[mc]?js|json|xml|svg)$/i.test(entry.name))
          .map(entry => path.join(entry.parentPath, entry.name));
        const documents = await Promise.all(files.map(async file => ({ file, text: await readFile(file, 'utf8') })));
        const glyphs = new Map();

        for (const { file, text } of documents) {
          if (!file.endsWith('.html')) continue;
          for (const [style] of text.matchAll(markedStyle)) {
            for (const [rule] of style.matchAll(/@font-face\s*\{[^{}]*\}/gi)) {
              const source = rule.match(fontUrl)?.[2];
              const unicodeRange = rule.match(/\bunicode-range\s*:\s*([^;}]+)/i)?.[1];
              if (!source || !unicodeRange) continue;
              const points = glyphs.get(source) ?? new Set();
              for (const range of unicodeRange.split(',')) {
                const bounds = /^U\+([\da-f]{1,6})(?:-([\da-f]{1,6}))?$/i.exec(range.trim());
                if (!bounds) throw new Error(`Unexpected title font unicode-range: ${range}`);
                const start = Number.parseInt(bounds[1], 16);
                const end = Number.parseInt(bounds[2] ?? bounds[1], 16);
                for (let point = start; point <= end; point++) points.add(point);
              }
              glyphs.set(source, points);
            }
          }
        }

        const replacements = new Map();
        const processed = await Promise.all(Array.from(glyphs, async ([source, points]) => {
          const file = path.join(root, source.slice(1));
          const original = await readFile(file);
          const characters = [...points].sort((a, b) => a - b).map(point => String.fromCodePoint(point)).join('');
          const subset = await subsetFont(original, characters, { targetFormat: 'woff2' });
          if (subset.length >= original.length) return null;

          const hash = createHash('sha256').update(subset).digest('hex').slice(0, 16);
          const replacement = source.replace(/\.[^.]+\.woff2$/u, `.${hash}.subset.woff2`);
          await writeFile(path.join(root, replacement.slice(1)), subset);
          replacements.set(source, replacement);
          return { originalBytes: original.length, subsetBytes: subset.length };
        }));

        await Promise.all(documents.filter(({ file }) => file.endsWith('.html')).map(async document => {
          const rewritten = document.text.replace(markedStyle, style =>
            style.replace(/url\([^)]+\)/gi, url => {
              const source = url.match(fontUrl)?.[2];
              const replacement = replacements.get(source);
              return replacement ? url.replace(source, replacement) : url;
            }));
          if (rewritten === document.text) return;
          await writeFile(document.file, rewritten);
          document.text = rewritten;
        }));

        for (const asset of assets) {
          if (!asset.isFile() || !fullFontName.test(asset.name) || path.relative(root, asset.parentPath) !== '_astro') continue;
          if (!documents.some(({ text }) => text.includes(asset.name))) await unlink(path.join(asset.parentPath, asset.name));
        }
        const originalBytes = processed.reduce((sum, result) => sum + (result?.originalBytes ?? 0), 0);
        const subsetBytes = processed.reduce((sum, result) => sum + (result?.subsetBytes ?? 0), 0);
        if (replacements.size) logger.info(`Compressed ${replacements.size} title fonts from ${originalBytes} to ${subsetBytes} bytes`);
      },
    },
  };
}
