import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { startEditor } from '../tools/blog-editor/server.js';

test('the writing desk edits standalone Markdown pages and detects stale saves', async t => {
  const temporary = fs.realpathSync(os.tmpdir());
  const root = fs.mkdtempSync(path.join(temporary, 'sakura-page-editor-'));
  const postsDirectory = path.join(root, '_posts');
  const pagesDirectory = path.join(root, 'pages');
  fs.mkdirSync(postsDirectory);
  fs.mkdirSync(pagesDirectory);
  let server;
  t.after(async () => {
    if (server) await new Promise(resolve => server.close(resolve));
    assert.equal(path.dirname(fs.realpathSync(root)), temporary);
    fs.rmSync(root, { recursive: true, force: true });
  });

  const filename = path.join(pagesDirectory, 'about.md');
  const header = ['---', 'title: About # Page title', 'layout: page', 'header_image: /Blog/assets/images/site/about.png', '---', ''].join('\r\n');
  fs.writeFileSync(filename, header + '\r\nOriginal body.\r\n');
  fs.writeFileSync(path.join(pagesDirectory, 'links.md'), '---\ntitle: Links\n---\n\nPublic links.\n');

  server = await startEditor({ port: 0, postsDirectory, pagesDirectory });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const save = page => fetch(origin + '/api/page', {
    method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(page),
  });
  const library = await (await fetch(origin + '/api/posts')).json();
  assert.deepEqual(library.pages.map(({ file }) => file), ['about.md', 'links.md']);
  assert.deepEqual(library.posts, []);

  const about = await (await fetch(origin + '/api/page?file=about.md')).json();
  const body = "Edited **About**. It's 'quoted' x'' 中文‘引号’ don’t\n";
  const savedBody = await save({ ...about, body });
  assert.equal(savedBody.status, 200);
  assert.equal(fs.readFileSync(filename, 'utf8'), header + '\r\n' + body.replaceAll('\n', '\r\n'));
  const preview = await fetch(origin + '/api/preview', {
    method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ body }),
  });
  assert.equal((await preview.json()).html.trim(), "<p>Edited <strong>About</strong>. It's 'quoted' x'' 中文‘引号’ don’t</p>");
  const saved = await savedBody.json();
  assert.equal(saved.body, body);
  assert.notEqual(saved.version, about.version);

  const savedMetadata = await save({ ...saved, title: 'About Sakura', summary: 'Personal profile' });
  assert.equal(savedMetadata.status, 200);
  const updated = await savedMetadata.json();
  assert.equal(updated.title, 'About Sakura');
  assert.equal(updated.summary, 'Personal profile');
  assert.equal(updated.file, 'about.md');
  assert.equal(updated.body, body);
  const content = fs.readFileSync(filename, 'utf8');
  assert.ok(content.includes('# Page title'));
  assert.ok(content.includes('layout: page'));
  assert.ok(content.includes('/Blog/assets/images/site/about.png'));

  assert.equal((await save({ ...about, body: 'Stale change.' })).status, 409);
  assert.equal(fs.readFileSync(filename, 'utf8'), content);
  assert.equal((await save({ ...updated, file: 'new.md' })).status, 404);
});
