import { createCopyButton } from './clipboard.js';

function addCopyButton(formula, latex) {
  const button = createCopyButton({ className: 'math-copy-button', label: '复制 LaTeX 公式', text: latex });
  button.dataset.latex = latex;

  formula.classList.add('has-math-copy');
  formula.append(button);
}

export function mountMath(article) {
  const content = article.querySelector('.prose');
  if (!content) return;
  const formulas = Array.from(article.querySelectorAll('.math-inline, .math-display > .katex-display'), element => ({
    element,
    inlineMath: element.classList.contains('math-inline') ? element.querySelector('.katex') : null,
  }));
  if (!formulas.length) return;

  for (const formula of content.querySelectorAll('.math-display[data-latex]')) {
    addCopyButton(formula, formula.dataset.latex);
  }
  function updateScrollability() {
    const overflow = formulas.map(({ element, inlineMath }) => {
      const availableWidth = element.getBoundingClientRect().width;
      // KaTeX accents can paint slightly outside their inline box and inflate scrollWidth.
      const mathWidth = inlineMath?.getBoundingClientRect().width ?? element.scrollWidth;
      return availableWidth > 0 && mathWidth > availableWidth + 1;
    });
    formulas.forEach(({ element }, index) => {
      element.dataset.mathScrollable = String(overflow[index]);
      if (overflow[index]) element.tabIndex = 0;
      else element.removeAttribute('tabindex');
    });
  }

  updateScrollability();
  document.fonts.ready.then(updateScrollability);
  if ('ResizeObserver' in window) {
    const observer = new ResizeObserver(updateScrollability);
    observer.observe(content);
    const toc = article.querySelector('.post-toc nav');
    if (toc) observer.observe(toc);
  } else {
    window.addEventListener('resize', updateScrollability);
  }
}
