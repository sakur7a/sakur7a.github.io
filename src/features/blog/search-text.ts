import type { Root, RootContent } from 'hast';
import { fromHtml } from 'hast-util-from-html';
import { originalImageLinkClass } from './body-images.js';

const excluded = new Set(['script', 'style', 'template', 'noscript', 'svg', 'annotation']);
const blocks = new Set(['address', 'article', 'aside', 'blockquote', 'br', 'dd', 'div', 'dt', 'figcaption', 'figure',
  'footer', 'header', 'li', 'main', 'p', 'pre', 'section', 'td', 'th']);

export function extractSearchText(html = '') {
  const headings: string[] = [];
  const passages: string[] = [];
  let buffer = '';

  function flush(heading: boolean) {
    const text = buffer.replace(/\s+/gu, ' ').trim();
    if (text) (heading ? headings : passages).push(text);
    buffer = '';
  }

  function visit(node: Root | RootContent, heading = false) {
    if (node.type === 'text') buffer += node.value;
    if (node.type === 'root') node.children.forEach(child => visit(child, heading));
    if (node.type !== 'element' || excluded.has(node.tagName)) return;

    const { ariaHidden, className, dataLatex, alt } = node.properties;
    if (ariaHidden === true || ariaHidden === 'true' || (Array.isArray(className) && className.includes(originalImageLinkClass))) return;
    const isHeading = /^h[1-6]$/.test(node.tagName);
    const isBlock = isHeading || blocks.has(node.tagName);
    if (isBlock) flush(heading);
    if (typeof dataLatex === 'string') buffer += dataLatex;
    else if (node.tagName === 'img' && typeof alt === 'string' && alt) buffer += ` ${alt} `;
    else node.children.forEach(child => visit(child, heading || isHeading));
    if (isBlock) flush(heading || isHeading);
  }

  visit(fromHtml(html, { fragment: true }));
  flush(false);
  return { headings, passages };
}
