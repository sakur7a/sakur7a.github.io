import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fromHtml } from 'hast-util-from-html';
import { PAGES_DIRECTORY, POSTS_DIRECTORY } from '../../src/config/content.js';
import { BLOG_ASSETS, SITE_ORIGIN, postPermalinkKey } from '../../src/config/site.js';
import { inside } from '../obsidian-publisher/lib/repository.js';
import { actionsUrl, git, transact } from '../obsidian-publisher/lib/transaction.js';
import { fail, readMarkdownFile } from './markdown-files.js';
import { createPageStore } from './pages.js';
import { createPostStore } from './posts.js';

const imagePrefix = `${BLOG_ASSETS}/images/`;
const publishImageTypes = /\.(?:png|jpe?g|gif|webp|avif|svg|pdf)$/i;
const normalizeLines = text => text.replaceAll('\r\n', '\n');

function fileBlob(root, commit, relative) {
  const result = git(root, ['--literal-pathspecs', 'ls-tree', '--full-tree', commit, '--', relative]);
  if (!result) return '';
  const blob = /^100(?:644|755) blob ([0-9a-f]+)\t/.exec(result)?.[1];
  if (!blob) fail(409, '远端对象不是 Markdown 文件。');
  return blob;
}

function imageUrls(html, metadata) {
  const urls = [metadata.cover, metadata.header_image, metadata.image];
  function visit(node) {
    if (node.tagName === 'img') urls.push(node.properties.src);
    if (node.tagName === 'a' && /\.pdf(?:[?#]|$)/i.test(node.properties.href)) urls.push(node.properties.href);
    node.children?.forEach(visit);
  }
  visit(fromHtml(html, { fragment: true }));
  const paths = new Set();
  for (const source of urls) {
    if (typeof source !== 'string') continue;
    const url = URL.parse(source, SITE_ORIGIN);
    if (url?.origin !== SITE_ORIGIN || !url.pathname.startsWith(imagePrefix)) continue;
    const relative = 'public' + decodeURIComponent(url.pathname);
    if (publishImageTypes.test(relative)) paths.add(relative);
  }
  return paths;
}

function createParent(root, target) {
  let directory = root;
  for (const segment of path.relative(root, path.dirname(target)).split(path.sep)) {
    directory = path.join(directory, segment);
    const existing = fs.lstatSync(directory, { throwIfNoEntry: false });
    if (existing && !existing.isDirectory()) fail(409, '发布目录与远端文件冲突。');
    if (!existing) fs.mkdirSync(directory);
  }
}

function collectMissingImages(root, worktree, images, paths) {
  const prefix = 'public' + imagePrefix;
  for (const relative of images) {
    const target = inside(worktree, relative, prefix);
    if (fs.lstatSync(target, { throwIfNoEntry: false })?.isFile()) continue;
    const source = inside(root, relative, prefix);
    if (!fs.lstatSync(source, { throwIfNoEntry: false })?.isFile()) {
      fail(422, `找不到图片 ${relative.slice(prefix.length)}。请先把图片放入博客图片目录。`);
    }
    inside(root, path.relative(root, fs.realpathSync(source)), prefix);
    createParent(worktree, target);
    fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL);
    paths.push(relative);
  }
}

function checkPostUrls(directory, entry) {
  if (!fs.existsSync(directory)) return;
  const keys = new Set([entry.permalink, ...entry.previousPermalinks].map(postPermalinkKey));
  const conflict = createPostStore(directory).list().posts.find(post => post.file !== entry.file
    && [post.permalink, ...post.previousPermalinks].some(url => keys.has(postPermalinkKey(url))));
  if (conflict) fail(409, `远端文章《${conflict.title}》已使用这个网址或旧链接。`);
}

export async function publishEntry(root, { kind, file, version }, renderer) {
  if (kind !== 'post' && kind !== 'page') fail(400, '请选择要发布的文章或页面。');
  const page = kind === 'page';
  const directory = page ? PAGES_DIRECTORY : POSTS_DIRECTORY;
  const local = path.join(root, directory);
  const record = readMarkdownFile(local, file, page ? '页面' : '文章');
  if (Object.hasOwn(record.data, 'visibility') && record.data.visibility !== 'public') fail(422, '只能发布公开内容。');
  if (version !== record.version) fail(409, '磁盘文件已修改。请重新打开后再发布。');
  const entry = (page ? createPageStore(local) : createPostStore(local)).get(file);
  if (entry.version !== record.version) fail(409, '磁盘文件已修改。请重新打开后再发布。');

  const relative = `${directory}/${file}`;
  const baseRef = `refs/sakura-editor/${createHash('sha256').update(relative).digest('hex')}`;
  const localHead = git(root, ['rev-parse', 'HEAD']);
  const lastPublished = git(root, ['for-each-ref', '--format=%(objectname)', baseRef]);
  const workflow = actionsUrl(root);
  const rendered = await renderer.render(record.body, { frontmatter: record.data });
  const images = imageUrls(rendered.code, record.data);

  const result = await transact(root, worktree => {
    const target = inside(worktree, relative, directory + '/');
    const remoteHead = git(worktree, ['rev-parse', 'HEAD']);
    const remote = fileBlob(worktree, remoteHead, relative);
    const alreadyCurrent = remote && normalizeLines(fs.readFileSync(target, 'utf8')) === normalizeLines(record.text);
    if (!alreadyCurrent) {
      const common = git(worktree, ['merge-base', localHead, remoteHead]);
      const publishedAfterCommon = lastPublished && git(worktree, ['merge-base', common, lastPublished]) !== lastPublished;
      const base = publishedAfterCommon ? lastPublished : common;
      if (remote !== fileBlob(worktree, base, relative)) {
        fail(409, '远端已修改这份内容。请先核对 GitHub 上的版本并合并改动，再重新发布。');
      }
    }
    if (!page) checkPostUrls(path.join(worktree, directory), entry);

    const paths = [];
    if (!alreadyCurrent) {
      createParent(worktree, target);
      fs.writeFileSync(target, record.text);
      paths.push(relative);
    }
    collectMissingImages(root, worktree, images, paths);
    return { paths, remoteHead };
  }, { message: `Publish ${page ? 'page' : 'post'}: ${entry.title.replace(/\s+/g, ' ').slice(0, 100)}` });

  // Keep the published revision available as a base for later edits in this checkout.
  const revision = result.commit ?? result.remoteHead;
  try { git(root, ['update-ref', baseRef, revision, lastPublished || '0'.repeat(revision.length)]); }
  catch (error) { console.warn('Could not record the writing desk publish baseline.', error.message); }
  return { pushed: result.pushed, commit: result.commit, workflow };
}
