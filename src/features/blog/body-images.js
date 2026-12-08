import { isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { BLOG_ASSETS } from '../../config/site.js';

const imagePrefix = `${BLOG_ASSETS}/images/`;
const imageDirectory = fileURLToPath(new URL(`../../../public${imagePrefix}`, import.meta.url));
const portraitRatio = 1.6;
const responsiveFormats = new Set(['jpeg', 'png', 'webp']);
export const originalImageLinkClass = 'post-image-original';
export const responsiveImageWidths = [480, 840];

export function supportsResponsiveVariants(metadata) {
  return metadata.autoOrient?.width > responsiveImageWidths.at(-1) && responsiveFormats.has(metadata.format)
    && (metadata.pages ?? 1) === 1 && !metadata.delay?.length;
}

function imageCanBeSized({ image }) {
  const { src, className = [], style, width, height, srcSet } = image.properties;
  return typeof src === 'string' && src.startsWith(imagePrefix) && !style && !width && !height && !srcSet
    && !className.includes('emoji') && !className.includes('no-zoom');
}

async function formatBodyImage({ paragraph, image }, reserveSpace, lazy) {
  const standalone = paragraph?.children.every(child => child === image || (child.type === 'text' && !child.value.trim()));
  if (!reserveSpace && !standalone) return;
  const { properties } = image;
  const { src, className = [] } = properties;
  let metadata;
  try {
    const pathname = decodeURIComponent(src.slice(imagePrefix.length).split(/[?#]/, 1)[0]);
    const filename = resolve(imageDirectory, pathname);
    const fromRoot = relative(imageDirectory, filename);
    if (isAbsolute(fromRoot) || fromRoot === '..' || fromRoot.startsWith(`..${sep}`)) return;
    metadata = await sharp(filename).metadata();
  } catch {
    return;
  }

  const dimensions = metadata.autoOrient;
  if (!dimensions?.width || !dimensions.height) return;
  const tall = dimensions.height >= dimensions.width * portraitRatio;
  const portrait = standalone && tall;
  if (!reserveSpace && !portrait) return;
  if (reserveSpace && !tall && supportsResponsiveVariants(metadata)
      && className.every(name => name === 'post-cover') && !properties.sizes
      && !Object.keys(properties).some(name => name.startsWith('data'))) {
    properties.dataBlogResize = 'true';
  }
  properties.width = dimensions.width;
  properties.height = dimensions.height;
  if (lazy) {
    properties.loading ??= 'lazy';
    properties.decoding ??= 'async';
  }
  if (!portrait) return;

  properties.className = [...className, 'post-image-portrait'];
  properties.style = `--post-image-ratio: ${dimensions.width / dimensions.height}`;

  const fullSizeSrc = properties.dataPswpSrc || src;
  paragraph.children.push({
    type: 'element', tagName: 'a',
    properties: { className: [originalImageLinkClass], href: fullSizeSrc },
    children: [{ type: 'text', value: '查看原图' }],
  });
}

export async function formatBodyImages(images, isPost) {
  await Promise.all(images.filter(imageCanBeSized).map((image, index) => formatBodyImage(image, isPost, isPost && index > 0)));
}
