import { isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { BLOG_ASSETS } from '../../config/site.js';

const imagePrefix = `${BLOG_ASSETS}/images/`;
const imageDirectory = fileURLToPath(new URL(`../../../public${imagePrefix}`, import.meta.url));
const portraitRatio = 1.6;
export const originalImageLinkClass = 'post-image-original';

export async function formatBodyImage(paragraph) {
  const children = paragraph.children.filter(child => child.type !== 'text' || child.value.trim());
  const [image] = children;
  if (children.length !== 1 || image.tagName !== 'img') return;

  const { properties } = image;
  const { src, className = [], style, width, height, srcSet } = properties;
  if (typeof src !== 'string' || !src.startsWith(imagePrefix) || style || width || height || srcSet
      || className.includes('emoji') || className.includes('no-zoom')) return;

  let dimensions;
  try {
    const pathname = decodeURIComponent(src.slice(imagePrefix.length).split(/[?#]/, 1)[0]);
    const filename = resolve(imageDirectory, pathname);
    const fromRoot = relative(imageDirectory, filename);
    if (isAbsolute(fromRoot) || fromRoot === '..' || fromRoot.startsWith(`..${sep}`)) return;
    dimensions = (await sharp(filename).metadata()).autoOrient;
  } catch {
    return;
  }

  if (!dimensions.width || dimensions.height < dimensions.width * portraitRatio) return;
  properties.className = [...className, 'post-image-portrait'];
  properties.width = dimensions.width;
  properties.height = dimensions.height;
  properties.style = `--post-image-ratio: ${dimensions.width / dimensions.height}`;

  const fullSizeSrc = properties.dataPswpSrc || src;
  paragraph.children.push({
    type: 'element', tagName: 'a',
    properties: { className: [originalImageLinkClass], href: fullSizeSrc },
    children: [{ type: 'text', value: '查看原图' }],
  });
}
