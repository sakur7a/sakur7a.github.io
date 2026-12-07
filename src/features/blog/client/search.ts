import { blogPaths } from '../../../config/site.js';
import { createSearchIndex, type SearchEntry, type SnippetPart } from '../search-index';

interface PostCard {
  element: HTMLElement;
  heading: HTMLElement;
  excerpt: string;
}

function setExcerpt(card: PostCard, snippet: SnippetPart[] = []) {
  const parts = snippet.length ? snippet : [{ text: card.excerpt }];
  let excerpt = card.element.querySelector<HTMLParagraphElement>('.post-excerpt');
  if (!parts.some(part => part.text)) {
    excerpt?.remove();
    return;
  }
  if (!excerpt) {
    excerpt = document.createElement('p');
    excerpt.className = 'post-excerpt';
    card.heading.after(excerpt);
  }
  excerpt.replaceChildren(...parts.map(part => {
    if (!part.match) return part.text;
    const mark = document.createElement('mark');
    mark.textContent = part.text;
    return mark;
  }));
}

export function mountSearch() {
  const form = document.querySelector<HTMLFormElement>('#blog-search');
  const input = document.querySelector<HTMLInputElement>('#search-query');
  const status = document.getElementById('search-status');
  const list = document.querySelector('.post-list');
  if (!form || !input || !status) return;

  const cards = new Map<string, PostCard>();
  for (const element of list?.querySelectorAll<HTMLElement>('.post-list-item') ?? []) {
    const link = element.querySelector<HTMLAnchorElement>('h2 > a');
    const url = link?.getAttribute('href');
    if (!url || !link?.parentElement) continue;
    cards.set(url, { element, heading: link.parentElement, excerpt: element.querySelector('.post-excerpt')?.textContent ?? '' });
  }

  let requestId = 0;
  let indexPromise: Promise<ReturnType<typeof createSearchIndex>> | undefined;
  let index: ReturnType<typeof createSearchIndex> | undefined;

  const restore = () => {
    for (const card of cards.values()) {
      card.element.hidden = false;
      setExcerpt(card);
      list?.append(card.element);
    }
    status.textContent = '';
  };

  const update = async () => {
    const current = ++requestId;
    const query = input.value.trim();
    if (!query) {
      restore();
      return;
    }

    if (!index) {
      status.textContent = '正在载入搜索索引…';
      indexPromise ??= fetch(blogPaths.search).then(async response => {
        if (!response.ok) throw new Error('Search index unavailable');
        const entries: SearchEntry[] = await response.json();
        return createSearchIndex(entries);
      }).catch(error => {
        indexPromise = undefined;
        throw error;
      });
      try {
        index = await indexPromise;
      } catch {
        if (current === requestId) status.textContent = '暂时无法加载搜索，请重试。';
        return;
      }
    }
    if (current !== requestId) return;

    const results = index(query);
    if (!results) {
      restore();
      return;
    }
    for (const card of cards.values()) card.element.hidden = true;
    let found = 0;
    for (const { url, snippet } of results) {
      const card = cards.get(url);
      if (!card) continue;
      card.element.hidden = false;
      setExcerpt(card, snippet);
      list?.append(card.element);
      found++;
    }
    status.textContent = found ? `找到 ${found} 篇文章` : '没有找到匹配的文章。';
  };

  input.value = new URLSearchParams(location.search).get('q') ?? '';
  input.addEventListener('input', event => {
    if (!(event instanceof InputEvent && event.isComposing)) void update();
  });
  input.addEventListener('compositionend', () => { void update(); });
  form.hidden = false;
  void update();
}
