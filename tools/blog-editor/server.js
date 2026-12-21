import fs from 'node:fs';
import { createHash } from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PAGES_DIRECTORY, POSTS_DIRECTORY } from '../../src/config/content.js';
import { deploymentStatus } from '../obsidian-publisher/deployment-status.js';
import { fail } from './markdown-files.js';
import { createPageStore } from './pages.js';
import { createPostStore } from './posts.js';

const project = fileURLToPath(new URL('../../', import.meta.url));
const images = '/Blog/assets/images/';
const katex = path.join(path.dirname(fileURLToPath(import.meta.resolve('katex/package.json'))), 'dist');
const styleDirectory = path.join(project, 'src/features/blog/styles');
const pdfBuild = path.dirname(fileURLToPath(import.meta.resolve('pdfjs-dist/build/pdf.mjs')));
const files = {
  '/pdf-figures.js': [path.join(project, 'src/features/blog/client/pdf-figures.js'), 'text/javascript'],
  '/Blog/pdfjs/pdf.js': [path.join(pdfBuild, 'pdf.min.mjs'), 'text/javascript'],
  '/Blog/pdfjs/pdf.worker.js': [path.join(pdfBuild, 'pdf.worker.min.mjs'), 'text/javascript'],
  '/': [path.join(import.meta.dirname, 'index.html'), 'text/html; charset=utf-8'],
  '/editor.js': [path.join(import.meta.dirname, 'editor.js'), 'text/javascript; charset=utf-8'],
  '/editor-content.js': [path.join(project, 'src/config/content.js'), 'text/javascript; charset=utf-8'],
  '/editor.css': [path.join(import.meta.dirname, 'editor.css'), 'text/css; charset=utf-8'],
  '/preview.css': [path.join(import.meta.dirname, 'preview.css'), 'text/css; charset=utf-8'],
  '/preview-shell.css': [path.join(styleDirectory, 'shell.css'), 'text/css; charset=utf-8'],
  '/preview-article.css': [path.join(styleDirectory, 'article.css'), 'text/css; charset=utf-8'],
  '/preview-callouts.css': [path.join(styleDirectory, 'code-and-callouts.css'), 'text/css; charset=utf-8'],
  '/katex.css': [path.join(katex, 'katex.min.css'), 'text/css; charset=utf-8'],
};
const imageTypes = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.svg': 'image/svg+xml' };

function send(response, status, body, contentType = 'application/json; charset=utf-8') {
  response.writeHead(status, { 'Content-Type': contentType });
  response.end(contentType.startsWith('application/json') ? JSON.stringify(body) : body);
}

function serveFile(response, filename, contentType) {
  send(response, 200, fs.readFileSync(filename), contentType);
}

async function readBody(request, origin, type, limit, message) {
  if (request.headers.origin !== origin) fail(403, '请从博客编辑器页面操作。');
  if (request.headers['content-type']?.split(';')[0].trim().toLowerCase() !== type) fail(415, '请求格式无效。');
  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) {
      request.resume();
      fail(413, message);
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function readJson(request, origin) {
  const bytes = await readBody(request, origin, 'application/json', 2 * 1024 * 1024, '文章超过 2 MB。');
  let data;
  try { data = JSON.parse(bytes); } catch { fail(400, '无法读取请求。'); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail(400, '请求格式无效。');
  return data;
}

async function saveImage(request, origin, root) {
  const bytes = await readBody(request, origin, 'application/octet-stream', 20 * 1024 * 1024, '单个文件不能超过 20 MB。');
  if (bytes.subarray(0, 5).toString() === '%PDF-') {
    if (!bytes.subarray(-2048).includes('%%EOF')) fail(422, 'PDF 文件不完整。');
    return storeImage(root, bytes, 'pdf');
  }
  const { default: sharp } = await import('sharp');
  let metadata;
  try { metadata = await sharp(bytes).metadata(); }
  catch { fail(422, '无法读取图片，请重新截图或选择图片文件。'); }
  const extension = metadata.format === 'heif' && metadata.compression === 'av1' ? 'avif' : metadata.format;
  if (!['png', 'jpeg', 'webp', 'gif', 'avif'].includes(extension)) fail(415, '支持 PNG、JPEG、WebP、GIF 和 AVIF 图片。');
  return storeImage(root, bytes, extension);
}

function storeImage(root, bytes, extension) {
  const name = createHash('sha256').update(bytes).digest('hex').slice(0, 32) + '.' + extension;
  let folder = root;
  for (const part of ['public', 'Blog', 'assets', 'images', 'posts', 'pasted']) {
    folder = path.join(folder, part);
    if (!fs.lstatSync(folder, { throwIfNoEntry: false })) fs.mkdirSync(folder);
    if (!fs.lstatSync(folder).isDirectory()) fail(409, '图片目录无效。');
  }
  const file = path.join(folder, name);
  try { fs.writeFileSync(file, bytes, { flag: 'wx' }); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    if (!fs.lstatSync(file).isFile() || !fs.readFileSync(file).equals(bytes)) fail(409, '本地图片文件冲突。');
  }
  return { url: images + 'posts/pasted/' + name };
}

function serveImage(response, pathname, projectRoot) {
  const root = fs.realpathSync(path.join(projectRoot, 'public', images));
  const file = path.resolve(root, decodeURIComponent(pathname.slice(images.length)));
  const type = imageTypes[path.extname(file).toLowerCase()];
  if (!Object.hasOwn(imageTypes, path.extname(file).toLowerCase()) || !fs.existsSync(file)) fail(404, '找不到图片。');
  const real = fs.realpathSync(file);
  const relative = path.relative(root, real);
  if (path.isAbsolute(relative) || relative === '..' || relative.startsWith('..' + path.sep) || !fs.statSync(real).isFile()) fail(404, '找不到图片。');
  response.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  serveFile(response, real, type);
}

export async function startEditor({ port = 4318, root = project, postsDirectory = path.join(root, POSTS_DIRECTORY), pagesDirectory = path.join(root, PAGES_DIRECTORY), trashDirectory } = {}) {
  const store = createPostStore(postsDirectory, trashDirectory);
  const pages = createPageStore(pagesDirectory);
  // Keep the desktop readiness handshake independent of Astro and its plugins.
  let rendererPromise;
  function getRenderer() {
    return rendererPromise ??= import('../../astro.config.mjs')
      .then(({ default: { markdown } }) => markdown.processor.createRenderer(markdown))
      .catch(error => {
        rendererPromise = undefined;
        throw error;
      });
  }
  let publishing = false;
  const server = http.createServer(async (request, response) => {
    const host = '127.0.0.1:' + server.address().port;
    const origin = 'http://' + host;
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
    try {
      if (request.headers.host !== host) fail(403, '请使用本地编辑器地址。');
      const url = new URL(request.url, origin);
      if (request.method === 'GET') {
        if (url.pathname === '/api/posts') return send(response, 200, { ...store.list(), ...pages.list(), trash: store.listTrash() });
        if (url.pathname === '/api/post') return send(response, 200, store.get(url.searchParams.get('file')));
        if (url.pathname === '/api/page') return send(response, 200, pages.get(url.searchParams.get('file')));
        if (url.pathname === '/api/deployment') {
          const commit = url.searchParams.get('commit');
          if (!/^[a-f0-9]{40}$/i.test(commit ?? '')) fail(400, '部署编号无效。');
          try { return send(response, 200, await deploymentStatus(root, commit)); }
          catch { fail(502, '暂时无法读取 GitHub 部署状态。'); }
        }
        if (Object.hasOwn(files, url.pathname)) return serveFile(response, ...files[url.pathname]);
        if (url.pathname.startsWith(images)) return serveImage(response, url.pathname, root);
        if (/^\/fonts\/KaTeX_[\w-]+\.woff2?$/.test(url.pathname)) {
          return serveFile(response, path.join(katex, url.pathname), url.pathname.endsWith('2') ? 'font/woff2' : 'font/woff');
        }
      }
      if (request.method === 'POST' && url.pathname === '/api/image') {
        return send(response, 200, await saveImage(request, origin, root));
      }
      if (request.method === 'POST' && ['/api/post', '/api/page', '/api/preview', '/api/trash', '/api/restore', '/api/publish'].includes(url.pathname)) {
        const payload = await readJson(request, origin);
        if (url.pathname === '/api/post') return send(response, 200, store.save(payload));
        if (url.pathname === '/api/page') return send(response, 200, pages.save(payload));
        if (url.pathname === '/api/trash') return send(response, 200, { trash: store.remove(payload) });
        if (url.pathname === '/api/restore') return send(response, 200, { post: store.restore(payload), trash: store.listTrash() });
        if (url.pathname === '/api/publish') {
          if (publishing) fail(409, '正在发布另一份内容，请稍后再试。');
          publishing = true;
          try {
            const [{ publishEntry }, renderer] = await Promise.all([import('./publish.js'), getRenderer()]);
            return send(response, 200, await publishEntry(root, payload, renderer));
          }
          catch (error) {
            if (error.status) throw error;
            console.error('Writing desk publishing failed.', error.message);
            fail(502, '提交到 GitHub 失败。已保存本地文件，可以重试发布。');
          } finally { publishing = false; }
        }
        if (typeof payload.body !== 'string') fail(400, '正文格式无效。');
        const renderer = await getRenderer();
        const result = await renderer.render(payload.body, {
          frontmatter: { permalink: payload.permalink, previous_permalinks: payload.previousPermalinks },
        });
        return send(response, 200, { html: result.code });
      }
      fail(404, '页面不存在。');
    } catch (error) {
      const status = error.status ?? (error.code === 'ENOENT' ? 404 : 500);
      if (status === 500) console.error(error);
      send(response, status, { message: error.status ? error.message : '读取或保存失败，请查看终端。' });
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  return server;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const desktop = process.argv.includes('--desktop');
  const server = await startEditor({ port: desktop ? 0 : 4318 });
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  console.log(desktop ? url : 'Sakura 写作台  ' + url);
  if (desktop) {
    process.stdin.resume();
    process.stdin.once('end', () => server.close());
  }
}
