import fs from 'node:fs';
import path from 'node:path';
import { fail, readMarkdownFile, updateMarkdown, writeMarkdownFile } from './markdown-files.js';

export function createPageStore(directory) {
  function read(file) {
    const record = readMarkdownFile(directory, file, '页面');
    const { data, version, body } = record;
    if (typeof data.title !== 'string') fail(422, '页面缺少有效的标题。');
    return {
      ...record,
      page: {
        kind: 'page', file, title: data.title, body, version,
        summary: data.summary ?? '',
      },
    };
  }

  function list() {
    const pages = [];
    const unavailablePages = [];
    if (!fs.existsSync(directory)) return { pages, unavailablePages };
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
      try {
        const { kind, file, title } = read(entry.name).page;
        pages.push({ kind, file, title });
      } catch (error) {
        if (!error.status) throw error;
        unavailablePages.push(entry.name);
      }
    }
    pages.sort((left, right) => left.title.localeCompare(right.title, 'zh'));
    return { pages, unavailablePages };
  }

  function save({ file, version, title, summary, body }) {
    if (typeof title !== 'string' || typeof summary !== 'string' || typeof body !== 'string') fail(400, '页面字段无效。');
    title = title.trim();
    summary = summary.trim();
    if (!title) fail(400, '请填写页面标题。');

    const checkExisting = () => {
      const record = read(file);
      if (record.page.version !== version) fail(409, '磁盘上的页面已修改。请先复制当前编辑内容，再重新打开页面。');
      return record;
    };
    const record = checkExisting();
    const titleChanged = title !== record.page.title;
    const summaryChanged = summary !== record.page.summary;
    if (titleChanged) record.yaml.set('title', title);
    if (summaryChanged) {
      if (summary) record.yaml.set('summary', summary);
      else record.yaml.delete('summary');
    }
    const metadataChanged = titleChanged || summaryChanged;
    if (!metadataChanged && body === record.body) return record.page;

    const target = path.join(directory, file);
    writeMarkdownFile(target, updateMarkdown(record, body, metadataChanged), checkExisting);
    return read(file).page;
  }

  return { list, get: file => read(file).page, save };
}
