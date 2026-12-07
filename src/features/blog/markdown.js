import { fromHtml } from 'hast-util-from-html';
import legacy from './legacy-headings.json' with { type: 'json' };
import { legacyPostPermalink } from '../../config/site.js';
import { formatBodyImage, originalImageLinkClass } from './body-images.js';

export const textOf = node => node.value ?? (node.children || []).map(textOf).join('');
const normalized = text => text.replace(/\s+/g, ' ').trim();

const previewBlocks = new Set(['p', 'ul', 'ol', 'blockquote']);
const previewExcludedTags = new Set(['pre', 'table', 'script', 'style', 'template', 'annotation']);

function previewText(node) {
  if (node.type === 'text') return node.value;
  if (node.type !== 'element' || previewExcludedTags.has(node.tagName) || node.properties.ariaHidden === 'true') return '';
  if (node.properties.className?.includes(originalImageLinkClass)) return '';
  if (node.tagName === 'br') return ' ';
  const text = node.children.map(previewText).join('');
  return node.tagName === 'li' || previewBlocks.has(node.tagName) ? ` ${text} ` : text;
}

export function postExcerpt(html = '') {
  const limit = 480;
  const { children } = fromHtml(html, { fragment: true });
  const paragraphs = [];
  let length = 0;
  for (const node of children) {
    if (node.type !== 'element' || !(previewBlocks.has(node.tagName) || node.properties.role === 'note')) continue;
    const text = normalized(previewText(node));
    if (!text) continue;
    paragraphs.push(text);
    length += text.length + 1;
    if (length > limit) break;
  }
  const text = paragraphs.join(' ');
  const characters = Array.from(text);
  return characters.length > limit ? `${characters.slice(0, limit).join('').trimEnd()}…` : text;
}

export const mathHandlers = {
  math: (_state, node) => ({ type: 'element', tagName: 'div', properties: { className: ['math-display'] }, children: [{ type: 'text', value: `\\[${node.value}\\]` }] }),
  inlineMath: (_state, node) => ({ type: 'element', tagName: 'span', properties: { className: ['math-inline'] }, children: [{ type: 'text', value: `\\(${node.value}\\)` }] }),
};

export function remarkDefaultCodeLanguage() {
  function visit(node) {
    if (node.type === 'code' && !node.lang) node.lang = 'generic-code';
    node.children?.forEach(visit);
  }
  return visit;
}

function formatCallout(node) {
  const paragraph = node.children.find(child => child.type !== 'text' || child.value.trim());
  if (paragraph?.tagName !== 'p') return;
  const opening = paragraph.children[0];
  const marker = opening?.type === 'text' && /^\[!([a-z][\w-]*)\](?=[ \t\n]|$)[ \t]*/i.exec(opening.value);
  if (!marker) return;

  const type = marker[1].toLowerCase();
  opening.value = opening.value.slice(marker[0].length);
  const title = [];
  while (paragraph.children.length) {
    const child = paragraph.children.shift();
    if (child.tagName === 'br') break;
    const newline = child.type === 'text' ? child.value.indexOf('\n') : -1;
    if (newline >= 0) {
      title.push({ type: 'text', value: child.value.slice(0, newline).trimEnd() });
      const body = child.value.slice(newline + 1);
      if (body) paragraph.children.unshift({ type: 'text', value: body });
      break;
    }
    title.push(child);
  }
  if (title.every(child => child.type === 'text' && !child.value.trim())) {
    title.splice(0, title.length, { type: 'text', value: type[0].toUpperCase() + type.slice(1) });
  }

  node.tagName = 'div';
  node.properties = { className: ['callout', `callout-${type}`], role: 'note' };
  if (!paragraph.children.length) node.children.splice(node.children.indexOf(paragraph), 1);
  node.children.unshift({ type: 'element', tagName: 'p', properties: { className: ['callout-title'] }, children: title });
}

export function rehypeCompatibility() {
  return async (tree, file) => {
    const { permalink, previous_permalinks: previous = [] } = file.data.astro?.frontmatter ?? {};
    const routes = [...(Array.isArray(previous) ? previous : []), permalink];
    const headings = routes.map(route => typeof route === 'string' && legacy[legacyPostPermalink(route)]).find(Boolean) || [];
    const used = new Set();
    const bodyImages = [];
    function walk(parent) {
      for (let index = 0; index < (parent.children || []).length; index++) {
        const node = parent.children[index];
        if (node.type !== 'element') continue;
        if (node.tagName === 'p') bodyImages.push(formatBodyImage(node));
        if (node.tagName === 'blockquote') formatCallout(node);
        if (/^h[1-6]$/.test(node.tagName)) {
          node.properties.tabIndex = -1;
          const record = headings.find((item, i) => !used.has(i) && item.level === Number(node.tagName[1]) && normalized(item.text) === normalized(textOf(node)));
          if (record) {
            node.properties.id = record.id;
            used.add(headings.indexOf(record));
          }
        }
        if (node.tagName === 'table') {
          parent.children[index] = {
            type: 'element',
            tagName: 'div',
            properties: { className: ['table-scroll'], tabIndex: 0, role: 'region', ariaLabel: '表格' },
            children: [node],
          };
        }
        if (node.tagName === 'pre' && node.children?.[0]?.tagName === 'code') {
          const code = node.children[0];
          const language = (code.properties.className || []).find(value => value.startsWith('language-'));
          if (language) code.properties['data-lang'] = language.slice(9);
          parent.children[index] = { type: 'element', tagName: 'div', properties: { className: ['highlighter-rouge'] }, children: [{ type: 'element', tagName: 'div', properties: { className: ['highlight'] }, children: [node] }] };
        }
        walk(node);
      }
    }
    walk(tree);
    await Promise.all(bodyImages);
  };
}
