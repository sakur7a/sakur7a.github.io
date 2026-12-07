import type { Root, RootContent } from 'hast';
import { fromHtml } from 'hast-util-from-html';
import { originalImageLinkClass } from './body-images.js';

const excluded = new Set(['script', 'style', 'template', 'noscript', 'svg', 'annotation']);
const blocks = new Set(['address', 'article', 'aside', 'blockquote', 'br', 'dd', 'div', 'dt', 'figcaption', 'figure',
  'footer', 'header', 'li', 'main', 'p', 'pre', 'section', 'td', 'th']);
const previewBlocks = new Set(['p', 'ul', 'ol', 'blockquote']);
const previewExcluded = new Set(['pre', 'table', 'script', 'style', 'template', 'annotation']);
const compact = (text: string) => text.replace(/\s+/gu, ' ').trim();

type RenderedPost = { html: string };
const publishedText = new WeakMap<RenderedPost, ReturnType<typeof extractPostText>>();
const emptyPost = { excerpt: '', headings: [] as string[], passages: [] as string[] };

export function getPostText(rendered?: RenderedPost) {
  if (!rendered) return emptyPost;
  const existing = publishedText.get(rendered);
  if (existing) return existing;

  const text = extractPostText(fromHtml(rendered.html, { fragment: true }));
  publishedText.set(rendered, text);
  return text;
}

function isOriginalImageLink(className: unknown) {
  return Array.isArray(className) && className.includes(originalImageLinkClass);
}

function previewText(node: RootContent): string {
  if (node.type === 'text') return node.value;
  if (node.type !== 'element' || previewExcluded.has(node.tagName) || node.properties.ariaHidden === 'true'
      || isOriginalImageLink(node.properties.className)) return '';
  if (node.tagName === 'br') return ' ';
  const text = node.children.map(previewText).join('');
  return node.tagName === 'li' || previewBlocks.has(node.tagName) ? ` ${text} ` : text;
}

function postExcerpt({ children }: Root) {
  const limit = 480;
  const paragraphs = [];
  let length = 0;
  for (const node of children) {
    if (node.type !== 'element' || !(previewBlocks.has(node.tagName) || node.properties.role === 'note')) continue;
    const text = compact(previewText(node));
    if (!text) continue;
    paragraphs.push(text);
    length += text.length + 1;
    if (length > limit) break;
  }
  const text = paragraphs.join(' ');
  const characters = Array.from(text);
  return characters.length > limit ? `${characters.slice(0, limit).join('').trimEnd()}…` : text;
}

function extractPostText(tree: Root) {
  const headings: string[] = [];
  const passages: string[] = [];
  let buffer = '';

  function flush(heading: boolean) {
    const text = compact(buffer);
    if (text) (heading ? headings : passages).push(text);
    buffer = '';
  }

  function visit(node: Root | RootContent, heading = false) {
    if (node.type === 'text') buffer += node.value;
    if (node.type === 'root') node.children.forEach(child => visit(child, heading));
    if (node.type !== 'element' || excluded.has(node.tagName)) return;

    const { ariaHidden, className, dataLatex, alt } = node.properties;
    if (ariaHidden === true || ariaHidden === 'true' || isOriginalImageLink(className)) return;
    const isHeading = /^h[1-6]$/.test(node.tagName);
    const isBlock = isHeading || blocks.has(node.tagName);
    if (isBlock) flush(heading);
    if (typeof dataLatex === 'string') buffer += dataLatex;
    else if (node.tagName === 'img' && typeof alt === 'string' && alt) buffer += ` ${alt} `;
    else node.children.forEach(child => visit(child, heading || isHeading));
    if (isBlock) flush(heading || isHeading);
  }

  visit(tree);
  flush(false);
  return { excerpt: postExcerpt(tree), headings, passages };
}
