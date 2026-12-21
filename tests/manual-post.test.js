import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { SITE_ORIGIN } from '../src/config/site.js';
import { createPostStore } from '../tools/blog-editor/posts.js';

const project = path.resolve(import.meta.dirname, '..');

test('a handwritten Markdown post builds after its URL changes and it is restored from the editor trash', t => {
  const temporary = path.resolve(os.tmpdir());
  const root = fs.mkdtempSync(path.join(temporary, 'sakura-manual-post-'));
  const links = ['node_modules', 'public'];
  t.after(() => {
    assert.equal(path.dirname(path.resolve(root)), temporary);
    for (const name of links) {
      const link = path.join(root, name);
      if (fs.existsSync(link)) fs.unlinkSync(link);
    }
    fs.rmSync(root, { recursive: true, force: true });
  });

  for (const name of ['src', 'astro.config.mjs', 'content', 'scripts/site']) {
    fs.cpSync(path.join(project, name), path.join(root, name), { recursive: true });
  }
  for (const name of links) {
    fs.symlinkSync(path.join(project, name), path.join(root, name), 'junction');
  }
  fs.writeFileSync(path.join(root, 'package.json'), '{"type":"module"}');
  fs.mkdirSync(path.join(root, '_posts'));
  const filename = '2026-11-18-manual-example.md';
  const source = path.join(root, '_posts', filename);
  fs.writeFileSync(source, [
    '---',
    'title: Handwritten article',
    'date: 2026-11-18',
    'slug: manual-example',
    '---',
    '',
    'A directly committed Markdown article with inline math $x^2$.',
    '',
    "It's 'quoted' x'' 中文‘引号’ don’t",
    '',
    '$$',
    '\\frac{1}{2}',
    '$$',
    '',
    '```',
    'Tmax = 0111...1111',
    '```',
    '',
    '```c',
    'return 42;',
    '```',
    '',
    '```text',
    'Tmax = 0111...1111',
    '```',
    '',
    '> [!TIP] A **formatted** title',
    '> Callout body.',
    '',
    '> [!note]',
    '> Default title body.',
    '',
    '> An ordinary quotation.',
    '',
    '![Illustration](/Blog/assets/images/site/favicon.png)',
    '',
    '图注：First **figure**',
    '',
    '[Original](/Blog/assets/images/posts/plot.pdf#page=2)',
    '图注：Second figure',
    '',
    '> [!discussion]',
    '>',
    '> One observation.',
    '>',
    '> Another observation.',
    '',
    'Back to prose.',
  ].join('\n'));

  const store = createPostStore(path.dirname(source));
  const original = store.get(filename);
  const renamed = store.save({ ...original, slug: 'renamed-example' });
  assert.equal(renamed.file, filename);
  assert.equal(renamed.date, original.date);
  assert.equal(renamed.body, original.body);
  assert.deepEqual(renamed.previousPermalinks, [original.permalink]);
  assert.throws(() => store.remove(original), { status: 409 });
  assert.throws(() => store.save({ ...original, file: null }), { status: 409 });
  const textBeforeDeletion = fs.readFileSync(source, 'utf8');
  const [deleted] = store.remove(renamed);
  assert.equal(fs.existsSync(source), false);
  assert.deepEqual(store.list().posts, []);
  store.save({ ...original, file: null });
  assert.throws(() => store.restore(deleted), { status: 409 });
  const replacement = store.get(filename);
  store.remove(replacement);
  const restored = store.restore(deleted);
  assert.deepEqual(restored, renamed);
  assert.equal(fs.readFileSync(source, 'utf8'), textBeforeDeletion);
  const cover = '/Blog/assets/images/posts/2026-05-07-ml/cover.png';
  const withCover = store.save({ ...restored, cover, showCover: true });
  const hiddenCover = store.save({ ...withCover, showCover: false });
  assert.equal(hiddenCover.showCover, false);
  assert.equal(hiddenCover.cover, cover);
  assert.equal(store.save({ ...hiddenCover, showCover: true }).showCover, true);

  const astroPackage = path.join(project, 'node_modules/astro');
  const astro = JSON.parse(fs.readFileSync(path.join(astroPackage, 'package.json'), 'utf8'));
  execFileSync(process.execPath, [path.join(astroPackage, astro.bin.astro), 'build'], { cwd: root });
  execFileSync(process.execPath, ['scripts/site/check-build-output.js'], { cwd: root });

  const url = renamed.permalink;
  const articleFile = url + 'index.html';
  const read = file => fs.readFileSync(path.join(root, 'dist', file), 'utf8');
  const article = read(articleFile);
  const coverTag = article.match(/<img\b(?=[^>]*\bclass="post-cover")[^>]*>/)?.[0];
  assert.ok(coverTag?.includes(`src="${cover}"`));
  assert.ok(article.indexOf('</header>', article.indexOf('class="article-heading"')) < article.indexOf(coverTag));
  assert.ok(article.indexOf('id="post-content"') < article.indexOf(coverTag));
  assert.ok(article.indexOf(coverTag) < article.indexOf('A directly committed Markdown article'));
  assert.ok(article.includes(`property="og:image" content="${SITE_ORIGIN}${cover}"`));
  assert.match(article, /A directly committed Markdown article/);
  assert.ok(article.includes('<figcaption><strong>图 1</strong> First <strong>figure</strong></figcaption>'));
  assert.ok(article.includes('<figcaption><strong>图 2</strong> Second figure</figcaption>'));
  assert.match(article, /class="callout callout-discussion" role="note"><p class="callout-title">讨论<\/p>\s*<p>One observation\.<\/p>\s*<p>Another observation\.<\/p>\s*<\/div>\s*<p>Back to prose\.<\/p>/);
  assert.ok(article.includes("<p>It's 'quoted' x'' 中文‘引号’ don’t</p>"));
  assert.match(article, /class="math-inline" data-latex="\$x\^2\$"/);
  assert.match(article, /class="katex-display"/);
  assert.match(article, /class="callout callout-tip" role="note"><p class="callout-title">A <strong>formatted<\/strong> title<\/p>\s*<p>Callout body\.<\/p>/);
  assert.match(article, /class="callout callout-note" role="note"><p class="callout-title">Note<\/p>\s*<p>Default title body\.<\/p>/);
  assert.match(article, /<blockquote>\s*<p>An ordinary quotation\.<\/p>\s*<\/blockquote>/);
  for (const oldUrl of ['/Blog/2026-11-18/manual-example.html', '/Blog/2026-11-18/manual-example/index.html']) {
    const redirect = read(oldUrl);
    assert.ok(redirect.includes(`href="${url}"`), oldUrl);
    assert.ok(redirect.includes('destination.hash = location.hash;'), oldUrl);
  }
  const feed = read('Blog/feed.xml');
  assert.match(feed, /<id>https:\/\/sakur7a\.github\.io\/Blog\/2026-11-18\/manual-example\.html<\/id>/);
  const codeBlocks = Object.fromEntries(
    [...article.matchAll(/<pre\b[^>]*data-language="([^"]+)"[^>]*>([\s\S]*?)<\/pre>/g)]
      .map(([, language, code]) => [language, code])
  );
  assert.match(codeBlocks['generic-code'], /<span style="[^"]*">\s*0111\.\.\.1111<\/span>/);
  assert.match(codeBlocks.c, /<span style="[^"]*">return<\/span>/);
  const plain = codeBlocks.text ?? codeBlocks.plaintext;
  assert.match(plain, />Tmax = 0111\.\.\.1111</);
  for (const file of ['Blog/index.html', 'Blog/archive/index.html', 'Blog/search.json', 'Blog/feed.xml', 'Blog/sitemap.xml', 'sitemap.xml']) {
    assert.ok(read(file).includes(url), file);
  }
});
