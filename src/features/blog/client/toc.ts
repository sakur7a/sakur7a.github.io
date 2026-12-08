export function mountTableOfContents() {
  const details = document.querySelector<HTMLDetailsElement>('.post-toc details');
  const nav = details?.querySelector('nav');
  if (!details || !nav) return;

  const wide = window.matchMedia('(min-width: 76rem)');
  const narrow = window.matchMedia('(max-width: 47.99rem)');
  if (wide.matches) details.open = true;

  const sections = Array.from(nav.querySelectorAll('a'), link => ({
    link,
    heading: document.getElementById(decodeURIComponent(link.hash.slice(1))),
  }));
  let current: HTMLAnchorElement | undefined;
  let scheduled = false;

  const revealCurrent = () => {
    if (!details.open || !current || nav.scrollHeight <= nav.clientHeight) return;
    const viewport = nav.getBoundingClientRect();
    const row = current.getBoundingClientRect();
    if (row.top < viewport.top) nav.scrollTop += row.top - viewport.top;
    else if (row.bottom > viewport.bottom) nav.scrollTop += row.bottom - viewport.bottom;
  };

  function updateCurrentSection() {
    scheduled = false;
    const readingLine = Math.min(128, window.innerHeight * 0.24);
    let active: HTMLAnchorElement | undefined;
    for (const { heading, link } of sections) {
      if (!heading) continue;
      if (heading.getBoundingClientRect().top > readingLine) break;
      active = link;
    }
    const pageHeight = document.documentElement.scrollHeight;
    if (pageHeight > innerHeight && scrollY + innerHeight >= pageHeight - 2) {
      active = sections.findLast(({ heading }) => heading)?.link;
    }
    if (active === current) return;

    current?.removeAttribute('aria-current');
    active?.setAttribute('aria-current', 'location');
    current = active;
    revealCurrent();
  }

  function scheduleUpdate() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(updateCurrentSection);
  }

  wide.addEventListener('change', ({ matches }) => {
    details.open = matches || nav.contains(document.activeElement);
    scheduleUpdate();
  });
  details.addEventListener('toggle', () => {
    revealCurrent();
    scheduleUpdate();
  });
  nav.addEventListener('click', event => {
    if (wide.matches || event.defaultPrevented || event.button !== 0
      || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.target instanceof Element && event.target.closest('a[href^="#"]')) details.open = false;
  });
  document.addEventListener('pointerdown', event => {
    if (narrow.matches && details.open && event.target instanceof Node && !details.contains(event.target)) {
      details.open = false;
    }
  });
  details.addEventListener('keydown', event => {
    if (narrow.matches && details.open && event.key === 'Escape') {
      details.open = false;
      details.querySelector('summary')?.focus();
    }
  });
  window.addEventListener('scroll', scheduleUpdate, { passive: true });
  window.addEventListener('resize', scheduleUpdate);
  window.addEventListener('hashchange', scheduleUpdate);
  window.addEventListener('load', scheduleUpdate, { once: true });
  document.fonts.ready.then(scheduleUpdate);
  scheduleUpdate();
}
