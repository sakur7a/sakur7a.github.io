import legacy from './legacy-headings.json' with { type: 'json' };
import { legacyPostPermalink } from '../../config/site.js';
import { coverImage, POSTS_DIRECTORY } from '../../config/content.js';
import { formatBodyImages } from './body-images.js';

export const textOf = node => node.value ?? (node.children || []).map(textOf).join('');
const normalized = text => text.replace(/\s+/g, ' ').trim();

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
    title.splice(0, title.length, { type: 'text', value: type === 'discussion' ? '讨论' : type[0].toUpperCase() + type.slice(1) });
  }

  node.tagName = 'div';
  node.properties = { className: ['callout', `callout-${type}`], role: 'note' };
  if (!paragraph.children.length) node.children.splice(node.children.indexOf(paragraph), 1);
  node.children.unshift({ type: 'element', tagName: 'p', properties: { className: ['callout-title'] }, children: title });
}

const localPdf = /^\/Blog\/assets\/images\/[^?#]+\.pdf(?:#page=[1-9]\d*)?$/i;

// Only an explicit caption next to a standalone figure consumes a paragraph.
function takeCaption(siblings, index) {
  const paragraph = siblings[index];
  const media = paragraph.children[0];
  if (media?.tagName !== 'img' && !(media?.tagName === 'a' && localPdf.test(media.properties.href))) return;
  if (media.properties.className?.includes('post-cover')) return;
  let next = index + 1;
  while (siblings[next]?.type === 'text' && !siblings[next].value.trim()) next++;
  const inline = paragraph.children.length > 1;
  if (!inline && siblings[next]?.tagName !== 'p') return;
  const parts = inline ? paragraph.children.slice(1) : siblings[next].children;
  if (parts[0]?.type !== 'text' || (inline && !parts[0].value.startsWith('\n'))) return;
  const marker = /^\s*图注[：:]\s*/.exec(parts[0].value);
  if (!marker || !parts.map(textOf).join('').slice(marker[0].length).trim()) return;
  parts[0].value = parts[0].value.slice(marker[0].length);
  if (inline) paragraph.children.length = 1;
  else siblings.splice(index + 1, next - index);
  return parts;
}

export function rehypeCompatibility() {
  return async (tree, file) => {
    const frontmatter = file.data.astro?.frontmatter ?? {};
    const { permalink, previous_permalinks: previous = [] } = frontmatter;
    const isPost = file.path?.split(/[\\/]/).at(-2) === POSTS_DIRECTORY;
    if (isPost && frontmatter.show_cover === true) {
      const { source } = coverImage(frontmatter);
      if (source) {
        tree.children.unshift({
          type: 'element', tagName: 'p', properties: {},
          children: [{
            type: 'element', tagName: 'img', properties: { src: source, alt: '', className: ['post-cover'] }, children: [],
          }],
        });
      }
    }
    const routes = [...(Array.isArray(previous) ? previous : []), permalink];
    const headings = routes.map(route => typeof route === 'string' && legacy[legacyPostPermalink(route)]).find(Boolean) || [];
    const used = new Set();
    const images = [];
    let figureNumber = 0;
    function walk(parent) {
      for (let index = 0; index < (parent.children || []).length; index++) {
        const node = parent.children[index];
        if (node.type !== 'element') continue;
        const source = node.tagName === 'img' ? node.properties.src : node.tagName === 'a' ? node.properties.href : null;
        const caption = node.tagName === 'p' && takeCaption(parent.children, index);
        if (caption) {
          const number = { type: 'element', tagName: 'strong', properties: {}, children: [{ type: 'text', value: '图 ' + ++figureNumber }] };
          const label = { type: 'element', tagName: 'figcaption', properties: {}, children: [number, { type: 'text', value: ' ' }, ...caption] };
          parent.children[index] = { type: 'element', tagName: 'figure', properties: { className: ['post-figure'] }, children: [node, label] };
        }
        if (typeof source === 'string' && localPdf.test(source)
            && parent.tagName === 'p' && parent.children.length === 1) {
          const label = node.properties.alt || textOf(node) || '查看 PDF 原件';
          node.tagName = 'a';
          node.properties = { href: source, className: ['pdf-figure'], target: '_blank', rel: ['noopener'] };
          node.children = [{ type: 'text', value: label }];
        }
        if (node.tagName === 'img') images.push({ image: node, paragraph: parent.tagName === 'p' ? parent : undefined });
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
    await formatBodyImages(images, isPost);
  };
}
