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
          const image = viewer.currSlide.data.element;
          const alt = image?.closest('figure')?.querySelector('figcaption')?.textContent || image?.getAttribute('alt');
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
  const gallery = document.querySelector('#post-content') || document.querySelector('.prose:has(.pdf-figure)');
  if (!gallery) return;
  const imageSelector = gallery.id === 'post-content' ? 'img:not(.emoji, .no-zoom)' : '.pdf-figure img';

  let viewerPromise;
  let request = 0;
  gallery.addEventListener('click', async event => {
    if (event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
      || window.pswp || !(event.target instanceof Element)) return;

    const original = event.target.closest('.post-image-original');
    const image = original ? original.previousElementSibling
      : event.target.closest(imageSelector) || event.target.closest('button.pdf-figure')?.querySelector('img');
    if (!image?.matches(imageSelector)) return;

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
      // PDF pages join the gallery asynchronously, including while the viewer loads.
      const index = Array.from(gallery.querySelectorAll(imageSelector)).indexOf(image);
      if (current === request && index >= 0) lightbox.loadAndOpen(index, { gallery }, pointer);
    } catch {
      if (current !== request) return;
      const fallback = event.target.closest('a[href]')?.href || image.getAttribute('data-pswp-src') || image.currentSrc || image.src;
      window.location.assign(fallback);
    }
  });
}
