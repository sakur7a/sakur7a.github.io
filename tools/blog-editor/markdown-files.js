import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { isMap, parseDocument } from 'yaml';

export const yamlOptions = { lineWidth: 0, defaultStringType: 'QUOTE_DOUBLE', defaultKeyType: 'PLAIN' };

export function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

export function readMarkdownFile(folder, file, label) {
  if (typeof file !== 'string' || !/^[^\\/:\r\n\0]+\.md$/i.test(file)) fail(400, `${label}文件名无效。`);
  const target = path.join(folder, file);
  if (!fs.lstatSync(target, { throwIfNoEntry: false })?.isFile()) fail(404, `找不到${label}。`);
  const text = fs.readFileSync(target, 'utf8');
  const match = text.match(/^(\uFEFF?)---(\r?\n)([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)([\s\S]*)/);
  if (!match) fail(422, `${label}缺少有效的 YAML 元数据。`);
  const yaml = parseDocument(match[3]);
  if (yaml.errors.length || !isMap(yaml.contents)) fail(422, `${label}的 YAML 元数据无法读取。`);
  const data = yaml.toJS();
  if (data.visibility != null && data.visibility !== 'public') fail(422, `${label}的可见性不是公开。`);
  const version = createHash('sha256').update(text).digest('hex');
  const body = match[4].replace(/^\r?\n/, '').replaceAll('\r\n', '\n');
  return { text, match, yaml, data, version, body };
}

export function updateMarkdown(record, body, metadataChanged) {
  const { text, match, yaml } = record;
  const ending = match[2];
  const header = metadataChanged
    ? match[1] + '---' + ending + yaml.toString(yamlOptions).replaceAll('\n', ending) + '---' + ending
    : text.slice(0, text.length - match[4].length);
  return header + (body === record.body ? match[4] : ending + body.replace(/\r?\n/g, ending));
}

export function writeMarkdownFile(target, content, checkExisting) {
  const temporary = path.join(path.dirname(target), '.' + randomUUID() + '.tmp');
  try {
    fs.writeFileSync(temporary, content, { flag: 'wx' });
    if (checkExisting) {
      checkExisting();
      fs.renameSync(temporary, target);
    } else {
      fs.linkSync(temporary, target);
    }
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}
