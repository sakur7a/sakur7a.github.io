import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { isMap, parseDocument, stringify } from 'yaml';
import { blogDateLabel, canonicalPostPermalink, postPermalink, postPermalinkKey, postPermalinkPattern, postSlugPattern } from '../../src/config/site.js';

const defaultCategory = '随笔';
const versionOf = text => createHash('sha256').update(text).digest('hex');
const categoriesFrom = text => [...new Set(text.split(/[,，]/).map(value => value.trim()).filter(Boolean))];
const yamlOptions = { lineWidth: 0, defaultStringType: 'QUOTE_DOUBLE', defaultKeyType: 'PLAIN' };

export function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

function validateSlug(slug) {
  if (typeof slug !== 'string' || slug.length > 80 || !postSlugPattern.test(slug)) {
    fail(400, '网址尾段请使用文字、数字和连字符，最多 80 个字符。');
  }
}

export function createPostStore(directory, trashDirectory = path.join(path.dirname(directory), '.blog-editor-trash')) {
  const root = fs.realpathSync(directory);

  function read(file, folder = root) {
    if (typeof file !== 'string' || !/^[^\\/:\r\n\0]+\.md$/i.test(file)) fail(400, '文章文件名无效。');
    const target = path.join(folder, file);
    if (!fs.lstatSync(target, { throwIfNoEntry: false })?.isFile()) fail(404, '找不到这篇文章。');
    const text = fs.readFileSync(target, 'utf8');
    const match = text.match(/^(\uFEFF?)---(\r?\n)([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)([\s\S]*)/);
    if (!match) fail(422, '文章缺少有效的 YAML 元数据。');
    const yaml = parseDocument(match[3]);
    if (yaml.errors.length || !isMap(yaml.contents)) fail(422, '文章的 YAML 元数据无法读取。');
    const values = yaml.toJS();
    if (values.visibility != null && values.visibility !== 'public') fail(422, '这篇文章的可见性不是公开。');
    const dateValue = new Date(values.date);
    const date = Number.isNaN(dateValue.getTime()) ? '' : blogDateLabel(dateValue);
    const frontmatterSlug = String(values.slug ?? '');
    const permalink = values.permalink && postPermalinkPattern.test(values.permalink)
      ? canonicalPostPermalink(values.permalink)
      : date && postSlugPattern.test(frontmatterSlug) ? postPermalink(date, frontmatterSlug) : '';
    const previousPermalinks = values.previous_permalinks ?? [];
    const categories = values.categories ?? [defaultCategory];
    if (!date || !permalink) fail(422, '文章缺少有效的发布日期或链接。');
    if (!Array.isArray(previousPermalinks) || previousPermalinks.some(url => typeof url !== 'string' || !postPermalinkPattern.test(url))) {
      fail(422, '文章包含无效的历史网址。');
    }
    const [, , routeDate, slug] = permalink.split('/');
    return {
      text, match, yaml,
      post: {
        file, date, routeDate, slug, permalink, previousPermalinks: previousPermalinks.map(canonicalPostPermalink), version: versionOf(text),
        title: values.title || slug.replaceAll('-', ' '),
        categories: [categories].flat().join('，'),
        summary: values.summary || '',
        cover: values.cover || '',
        coverPosition: values.cover_position || '',
        headerImage: values.header_image || '',
        headerPosition: values.header_position || '',
        showCover: values.show_cover === true,
        body: match[4].replace(/^\r?\n/, '').replaceAll('\r\n', '\n'),
      },
    };
  }

  function list() {
    const posts = [];
    const unavailable = [];
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
      try {
        const { file, title, date, permalink, previousPermalinks } = read(entry.name).post;
        posts.push({ file, title, date, permalink, previousPermalinks });
      } catch (error) {
        if (!error.status) throw error;
        unavailable.push(entry.name);
      }
    }
    posts.sort((left, right) => right.date.localeCompare(left.date) || left.title.localeCompare(right.title, 'zh'));
    return { posts, unavailable, today: blogDateLabel(new Date()) };
  }

  function assertUrlsAvailable(urls, except) {
    const keys = new Set(urls.map(postPermalinkKey));
    if (list().posts.some(post => post.file !== except
      && [post.permalink, ...post.previousPermalinks].some(url => keys.has(postPermalinkKey(url))))) {
      fail(409, '已有文章使用这个网址或将它保留为旧链接。');
    }
  }

  function checkedPost(file, version) {
    const record = read(file);
    if (version !== record.post.version) fail(409, '磁盘上的文章已修改。请先复制当前编辑内容，再重新打开文章。');
    return record;
  }

  function save(input) {
    const { file, version, date, slug } = input;
    for (const field of ['title', 'categories', 'summary', 'body']) {
      if (typeof input[field] !== 'string') fail(400, '文章字段无效。');
    }
    const { body } = input;
    const title = input.title.trim();
    const summary = input.summary.trim();
    const categories = categoriesFrom(input.categories);
    if (!title || !body.trim()) fail(400, '请填写文章标题和正文。');
    if (!categories.length) categories.push(defaultCategory);

    const record = file ? checkedPost(file, version) : null;
    const cover = input.cover === undefined ? record?.post.cover ?? '' : input.cover;
    const showCover = input.showCover === undefined ? record?.post.showCover ?? false : input.showCover;
    if (typeof cover !== 'string' || typeof showCover !== 'boolean') fail(400, '封面设置无效。');
    const coverPath = cover.trim();
    const coverChanged = coverPath !== (record?.post.cover ?? '');
    if (coverChanged && coverPath && !coverPath.startsWith('/Blog/assets/images/') && !/^https?:\/\/[^/\s]+/i.test(coverPath)) {
      fail(400, '请填写博客图片路径或 HTTP(S) 图片地址。');
    }
    if (showCover && !coverPath && !record?.post.headerImage) fail(400, '请先填写封面地址。');

    let filename = file;
    let content;
    if (record) {
      const { post, match, yaml } = record;
      const urlChanged = slug !== post.slug;
      if (urlChanged) {
        validateSlug(slug);
        const permalink = postPermalink(post.routeDate, slug);
        const previous = [...new Set([...post.previousPermalinks, post.permalink])];
        if (previous.some(url => url !== permalink && postPermalinkKey(url) === postPermalinkKey(permalink))) {
          fail(409, '新网址与本篇的旧网址仅大小写或字符形式不同，无法同时保留。');
        }
        assertUrlsAvailable([permalink], file);
        yaml.set('slug', slug);
        yaml.set('permalink', permalink);
        yaml.set('previous_permalinks', previous);
      }
      if (title !== post.title) yaml.set('title', title);
      if (input.categories !== post.categories) yaml.set('categories', categories);
      if (summary !== post.summary) {
        if (summary) yaml.set('summary', summary);
        else yaml.delete('summary');
      }
      if (coverChanged) {
        if (coverPath) yaml.set('cover', coverPath);
        else yaml.delete('cover');
      }
      if (showCover !== post.showCover) yaml.set('show_cover', showCover);
      const ending = match[2];
      const metadataChanged = urlChanged || title !== post.title || input.categories !== post.categories || summary !== post.summary
        || coverChanged || showCover !== post.showCover;
      if (!metadataChanged && body === post.body) return post;
      const header = metadataChanged
        ? match[1] + '---' + ending + yaml.toString(yamlOptions).replaceAll('\n', ending) + '---' + ending
        : record.text.slice(0, record.text.length - match[4].length);
      const rawBody = body === post.body ? match[4] : ending + body.replace(/\r?\n/g, ending);
      content = header + rawBody;
    } else {
      if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) fail(400, '请选择有效的发布日期。');
      const parsedDate = new Date(date);
      if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) fail(400, '请选择有效的发布日期。');
      validateSlug(slug);
      assertUrlsAvailable([postPermalink(date, slug)]);
      filename = date + '-' + slug + '.md';
      const metadata = { title, date, slug, categories };
      if (summary) metadata.summary = summary;
      if (coverPath) metadata.cover = coverPath;
      if (showCover) metadata.show_cover = true;
      content = '---\n' + stringify(metadata, yamlOptions) + '---\n\n' + body.replace(/\r\n/g, '\n');
    }

    if (!record && !content.endsWith('\n')) content += '\n';
    const target = path.join(root, filename);
    const temporary = path.join(root, '.' + randomUUID() + '.tmp');
    try {
      fs.writeFileSync(temporary, content, { flag: 'wx' });
      if (record) {
        checkedPost(filename, version);
        fs.renameSync(temporary, target);
      } else {
        fs.linkSync(temporary, target);
      }
    } catch (error) {
      if (error.code === 'EEXIST') fail(409, '文章文件已存在，请换一个网址尾段。');
      throw error;
    } finally {
      fs.rmSync(temporary, { force: true });
    }
    return read(filename).post;
  }

  function getTrashDirectory(create = false) {
    if (create) fs.mkdirSync(trashDirectory, { recursive: true });
    const stat = fs.lstatSync(trashDirectory, { throwIfNoEntry: false });
    if (!stat) return null;
    if (!stat.isDirectory()) fail(409, '本地回收站目录无效。');
    return trashDirectory;
  }

  const isTrashId = id => typeof id === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id);

  function trashEntry(id) {
    if (!isTrashId(id)) fail(400, '回收站编号无效。');
    const trash = getTrashDirectory();
    if (!trash) fail(404, '回收站里没有这篇文章。');
    const folder = path.join(trash, id);
    const stat = fs.lstatSync(folder, { throwIfNoEntry: false });
    if (!stat?.isDirectory()) fail(404, '回收站里没有这篇文章。');
    const file = fs.readdirSync(folder, { withFileTypes: true }).find(entry => entry.isFile() && entry.name.endsWith('.md'));
    if (!file) fail(404, '回收站里没有这篇文章。');
    return { folder, post: read(file.name, folder).post, deletedAt: stat.birthtime.toISOString() };
  }

  function listTrash() {
    const trash = getTrashDirectory();
    if (!trash) return [];
    return fs.readdirSync(trash, { withFileTypes: true })
      .filter(entry => entry.isDirectory() && isTrashId(entry.name))
      .flatMap(entry => {
        try {
          const { post, deletedAt } = trashEntry(entry.name);
          return [{ id: entry.name, title: post.title, date: post.date, deletedAt }];
        } catch (error) {
          if (error.status !== 404) throw error;
          return [];
        }
      }).sort((left, right) => right.deletedAt.localeCompare(left.deletedAt));
  }

  function remove({ file, version }) {
    checkedPost(file, version);
    const folder = path.join(getTrashDirectory(true), randomUUID());
    fs.mkdirSync(folder);
    try {
      checkedPost(file, version);
      fs.renameSync(path.join(root, file), path.join(folder, file));
    } catch (error) {
      fs.rmdirSync(folder);
      throw error;
    }
    return listTrash();
  }

  function restore({ id }) {
    const { folder, post } = trashEntry(id);
    assertUrlsAvailable([post.permalink, ...post.previousPermalinks]);
    const active = path.join(root, post.file);
    const discarded = path.join(folder, post.file);
    try {
      fs.linkSync(discarded, active);
    } catch (error) {
      if (error.code === 'EEXIST') fail(409, '已有同名文件，无法恢复这篇文章。');
      throw error;
    }
    try {
      fs.unlinkSync(discarded);
    } catch (error) {
      fs.unlinkSync(active);
      throw error;
    }
    fs.rmdirSync(folder);
    return read(post.file).post;
  }

  return { list, get: file => read(file).post, save, remove, restore, listTrash };
}
