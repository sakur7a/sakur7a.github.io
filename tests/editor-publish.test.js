import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import sharp from 'sharp';
import { startEditor } from '../tools/blog-editor/server.js';
import { git } from '../tools/obsidian-publisher/lib/transaction.js';

test('the writing desk publishes only the selected file and its new images', async t => {
  const temp = fs.realpathSync(os.tmpdir());
  const fixture = fs.mkdtempSync(path.join(temp, 'sakura-editor-publish-'));
  const root = path.join(fixture, 'local');
  const remote = path.join(fixture, 'remote.git');
  fs.mkdirSync(root);
  let server;
  t.after(async () => {
    if (server) await new Promise(resolve => server.close(resolve));
    assert.equal(path.dirname(fs.realpathSync(fixture)), temp);
    fs.rmSync(fixture, { recursive: true, force: true });
  });
  const write = (relative, text) => {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  };
  const about = 'content/pages/about.md';
  const post = '_posts/2026-11-18-example.md';
  const pageText = body => `---\ntitle: About\n---\n\n${body}\n`;
  write(about, pageText('Original About.'));
  write(post, '---\ntitle: Example\ndate: 2026-11-18\nslug: example\n---\n\nOriginal article.\n');
  write('src/content.config.ts', '// unified site fixture\n');
  git(root, ['init', '-b', 'main']);
  git(root, ['config', 'user.name', 'Writing desk test']);
  git(root, ['config', 'user.email', 'test@example.com']);
  git(root, ['add', '.']);
  git(root, ['commit', '-m', 'Initial site']);
  git(root, ['init', '--bare', '-b', 'main', remote]);
  git(root, ['remote', 'add', 'origin', remote]);
  git(root, ['push', '-u', 'origin', 'main']);
  git(root, ['switch', '-c', 'codex/local-work']);
  const head = git(root, ['rev-parse', 'HEAD']);

  write(about, pageText('First About revision.'));
  write('unrelated-staged.txt', 'local-only');
  git(root, ['add', 'unrelated-staged.txt']);
  write('public/Blog/assets/images/site/unrelated.webp', Buffer.from('unrelated figure'));
  server = await startEditor({ port: 0, root });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const upload = (body, source = origin) => fetch(origin + '/api/image', {
    method: 'POST', headers: { origin: source, 'content-type': 'application/octet-stream' }, body,
  });
  const png = await sharp({ create: { width: 4, height: 3, channels: 3, background: 'red' } }).png().toBuffer();
  assert.equal((await upload(png, 'https://example.org')).status, 403);
  assert.equal((await upload(Buffer.from('not an image'))).status, 422);
  const { url } = await (await upload(png)).json();
  const image = 'public' + url;
  const pdf = Buffer.from('%PDF-1.7\n% local publish fixture\n%%EOF\n');
  const { url: pdfUrl } = await (await upload(pdf)).json();
  assert.match(pdfUrl, /\.pdf$/);
  assert.deepEqual(Buffer.from(await (await fetch(origin + pdfUrl)).arrayBuffer()), pdf);
  write(post, git(root, ['show', `HEAD:${post}`]) + `\nLocal article edit.\n\n![](${url})\n\n[查看 PDF 原件](${pdfUrl}#page=2)\n`);
  const read = async (kind, file) => (await fetch(`${origin}/api/${kind}?file=${encodeURIComponent(path.basename(file))}`)).json();
  const publish = (kind, { file, version }) => fetch(origin + '/api/publish', {
    method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ kind, file, version }),
  });
  const changed = () => git(remote, ['diff-tree', '--no-commit-id', '--name-only', '-r', 'main']).split('\n').sort();
  const originalStatus = git(root, ['status', '--porcelain']);

  const first = await read('page', about);
  assert.equal((await (await publish('page', first)).json()).pushed, true);
  assert.deepEqual(changed(), [about]);
  assert.equal(git(root, ['status', '--porcelain']), originalStatus);
  assert.equal(git(root, ['rev-parse', 'HEAD']), head);

  const postEntry = await read('post', post);
  assert.equal((await (await publish('post', postEntry)).json()).pushed, true);
  assert.deepEqual(changed(), [post, image, 'public' + pdfUrl].sort());
  assert.equal(git(remote, ['rev-parse', 'main:public' + pdfUrl]), git(root, ['hash-object', 'public' + pdfUrl]));
  const lastPush = git(remote, ['rev-parse', 'main']);
  assert.equal((await (await publish('post', postEntry)).json()).pushed, false);
  assert.equal(git(remote, ['rev-parse', 'main']), lastPush);

  write(about, pageText('Second About revision.'));
  assert.equal((await publish('page', first)).status, 409);
  assert.equal((await (await publish('page', await read('page', about))).json()).pushed, true);
  assert.match(git(remote, ['show', `main:${about}`]), /Second About revision/);

  const other = path.join(fixture, 'other');
  git(root, ['clone', remote, other]);
  fs.writeFileSync(path.join(other, about), pageText('Updated elsewhere.'));
  git(other, ['add', about]);
  git(other, ['-c', 'user.name=Other editor', '-c', 'user.email=other@example.com', 'commit', '-m', 'Concurrent edit']);
  git(other, ['push', 'origin', 'main']);
  write(about, pageText('Unpublished local edit.'));
  assert.equal((await publish('page', await read('page', about))).status, 409);
  assert.match(git(remote, ['show', `main:${about}`]), /Updated elsewhere/);
  assert.match(fs.readFileSync(path.join(root, about), 'utf8'), /Unpublished local edit/);
  assert.equal(git(root, ['worktree', 'list', '--porcelain']).match(/^worktree /gm).length, 1);
});
