// PDF.js is only requested for an article with a PDF in view.
export async function renderPdfPage(link) {
  const url = new URL(link.dataset.pdf || link.getAttribute('href'), location.href);
  if (url.origin !== location.origin || !url.pathname.startsWith('/Blog/assets/images/') || !/\.pdf$/i.test(url.pathname)) {
    throw new Error('Invalid local PDF');
  }
  const number = Number(new URLSearchParams(url.hash.slice(1)).get('page') || 1);
  url.hash = '';
  const moduleUrl = '/Blog/pdfjs/pdf.js';
  const pdfjs = await import(/* @vite-ignore */ moduleUrl);
  pdfjs.GlobalWorkerOptions.workerSrc = '/Blog/pdfjs/pdf.worker.js';
  const task = pdfjs.getDocument({ url: url.href, isEvalSupported: false });
  try {
    const pdf = await task.promise;
    const page = await pdf.getPage(number);
    const { width, height } = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(2000 / width, 2400 / height) });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await page.render({ canvas, viewport }).promise;
    return { canvas, number, pages: pdf.numPages };
  } finally {
    await task.destroy();
  }
}

export function mountPdfFigures() {
  const links = document.querySelectorAll('.prose a.pdf-figure');
  if (!links.length) return;
  const observer = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      observer.unobserve(target);
      renderPdfPage(target).then(async ({ canvas }) => {
        const blob = await new Promise(resolve => canvas.toBlob(resolve));
        if (!blob) throw new Error('PDF page rendering failed');
        const image = new Image();
        image.src = URL.createObjectURL(blob);
        image.alt = target.dataset.label;
        image.style.setProperty('--post-image-ratio', String(canvas.width / canvas.height));
        await image.decode();
        target.setAttribute('aria-label', '放大查看' + (image.alt || '插图'));
        target.replaceChildren(image);
        target.disabled = false;
      }).catch(() => {
        target.textContent = '插图加载失败，点击重试';
        target.disabled = false;
        target.onclick = () => {
          target.onclick = null;
          target.disabled = true;
          target.textContent = '正在加载插图…';
          observer.observe(target);
        };
      });
    }
  }, { rootMargin: '500px' });
  for (const link of links) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'pdf-figure';
    button.dataset.pdf = link.getAttribute('href');
    button.dataset.label = link.textContent === '查看 PDF 原件' ? '' : link.textContent;
    button.disabled = true;
    button.textContent = '正在加载插图…';
    link.replaceWith(button);
    observer.observe(button);
  }
}
