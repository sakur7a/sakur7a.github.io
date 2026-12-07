import { BLOG_ASSETS } from '../../../config/site.js';

const vendorBase = `${BLOG_ASSETS}/vendor/photoswipe/`;
const assetLoads = new Map();

function loadAsset(file) {
  if (!assetLoads.has(file)) {
    const pending = new Promise((resolve, reject) => {
      const asset = document.createElement(file.endsWith('.css') ? 'link' : 'script');
      if (asset instanceof HTMLLinkElement) {
        asset.rel = 'stylesheet';
        asset.href = vendorBase + file;
      } else {
        asset.src = vendorBase + file;
      }
      asset.onload = resolve;
      asset.onerror = () => {
        asset.remove();
        reject(new Error(`Could not load ${file}`));
      };
      document.head.append(asset);
    }).catch(error => {
      assetLoads.delete(file);
      throw error;
    });
    assetLoads.set(file, pending);
  }
  return assetLoads.get(file);
}

function createViewer(gallery, imageSelector) {
  const lightbox = new window.PhotoSwipeLightbox({
    gallery,
    children: imageSelector,
    pswpModule: window.PhotoSwipe,
    bgOpacity: 0.92,
    padding: { top: 44, bottom: 24, left: 16, right: 16 },
  });

  lightbox.addFilter('domItemData', (data, image) => {
    if (!image) return data;
    data.src = image.getAttribute('data-pswp-src') || image.currentSrc || image.src;
    data.w = Number(image.getAttribute('data-pswp-width')) || image.naturalWidth || Number(image.getAttribute('width')) || window.innerWidth;
    data.h = Number(image.getAttribute('data-pswp-height')) || image.naturalHeight || Number(image.getAttribute('height')) || window.innerHeight;
    data.msrc = image.currentSrc || image.src;
    return data;
  });

  lightbox.on('uiRegister', () => {
    const viewer = lightbox.pswp;
    viewer.ui.registerElement({
      name: 'custom-caption',
      order: 9,
      isButton: false,
      appendTo: 'root',
      onInit(element) {
        viewer.on('change', () => {
          const alt = viewer.currSlide.data.element?.getAttribute('alt');
          element.replaceChildren();
          if (!alt) return;
          const caption = document.createElement('div');
          caption.className = 'pswp-caption';
          caption.textContent = alt;
          element.append(caption);
        });
      },
    });
  });

  return lightbox;
}

export function mountImageLightbox() {
  const gallery = document.querySelector('#post-content');
  const imageSelector = 'img:not(.emoji, .no-zoom)';
  const images = Array.from(gallery?.querySelectorAll(imageSelector) ?? []);
  if (!images.length) return;

  let viewerPromise;
  let request = 0;
  gallery.addEventListener('click', async event => {
    if (event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
      || window.pswp || !(event.target instanceof Element)) return;

    const original = event.target.closest('.post-image-original');
    const image = original ? original.previousElementSibling : event.target.closest(imageSelector);
    const index = images.indexOf(image);
    if (index < 0) return;

    event.preventDefault();
    const current = ++request;
    const pointer = !original && (event.clientX || event.clientY) ? { x: event.clientX, y: event.clientY } : null;
    try {
      viewerPromise ??= Promise.all(['photoswipe.css', 'photoswipe.umd.min.js', 'photoswipe-lightbox.umd.min.js'].map(loadAsset))
        .then(() => createViewer(gallery, imageSelector))
        .catch(error => {
          viewerPromise = undefined;
          throw error;
        });
      const lightbox = await viewerPromise;
      if (current === request) lightbox.loadAndOpen(index, { gallery }, pointer);
    } catch {
      if (current !== request) return;
      const fallback = event.target.closest('a[href]')?.href || image.getAttribute('data-pswp-src') || image.currentSrc || image.src;
      window.location.assign(fallback);
    }
  });
}
