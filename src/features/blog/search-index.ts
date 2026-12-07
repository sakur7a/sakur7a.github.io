export interface SearchEntry {
  title: string;
  url: string;
  date: string;
  summary: string;
  categories: string[];
  headings: string[];
  passages: string[];
}

export interface SnippetPart {
  text: string;
  match?: boolean;
}

interface Field {
  text: string;
  normalized: string;
  weight: number;
}

const chinese = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('zh-CN', { granularity: 'word' }) : undefined;
const fold = (text: string) => text.normalize('NFKC').toLowerCase();
const compact = (text: string) => text.replace(/\s+/gu, ' ').trim();
const asciiWord = /[a-z0-9_]/;
const chineseFillers = new Set(['的', '了', '吧', '吗', '呢', '和', '与']);

function bigrams(characters: string[]) {
  return characters.length < 2 ? characters : characters.slice(1).map((char, index) => characters[index] + char);
}

function segment(text: string) {
  return text.split(/(\p{Script=Han}+)/u).flatMap(run => {
    if (!/^\p{Script=Han}/u.test(run)) {
      return run.match(/[\p{L}\p{N}]+(?:[.'’/_][\p{L}\p{N}]+|[+#])*/gu) ?? [];
    }
    if (!chinese) return bigrams(Array.from(run));
    const words: string[] = [];
    let singles: string[] = [];
    for (const { segment } of chinese.segment(run)) {
      if (chineseFillers.has(segment)) {
        words.push(...bigrams(singles), segment);
        singles = [];
      } else if (Array.from(segment).length === 1) {
        singles.push(segment);
      } else {
        words.push(...bigrams(singles), segment);
        singles = [];
      }
    }
    return [...words, ...bigrams(singles)];
  });
}

function parseQuery(raw: string) {
  const text = compact(fold(raw));
  const terms: string[] = [];
  const phrases: string[] = [];
  for (const [, straight, curly, corner, doubleCorner, plain] of text.matchAll(/"([^"]+)"|“([^”]+)”|「([^」]+)」|『([^』]+)』|([^"“”「」『』\s]+)/gu)) {
    const phrase = compact(straight ?? curly ?? corner ?? doubleCorner ?? '');
    if (phrase) phrases.push(phrase);
    if (plain) terms.push(...segment(plain));
  }
  const meaningful = terms.filter(term => !chineseFillers.has(term));
  const keywords = meaningful.length ? meaningful : terms;
  return {
    text: compact(text.replace(/["“”「」『』]/gu, ' ')),
    terms: [...new Set(keywords)],
    lastTerm: keywords.at(-1),
    phrases: [...new Set(phrases)],
  };
}

function phrasePosition(text: string, phrase: string, from = 0, allowPrefix = false) {
  let index = text.indexOf(phrase, from);
  while (index !== -1) {
    const before = text[index - 1] ?? '';
    const after = text[index + phrase.length] ?? '';
    if (!(asciiWord.test(phrase[0]) && asciiWord.test(before)) &&
      (allowPrefix || !(asciiWord.test(phrase.at(-1) ?? '') && asciiWord.test(after)))) return index;
    index = text.indexOf(phrase, index + 1);
  }
  return -1;
}

function field(text: string, weight: number): Field {
  const cleaned = compact(text);
  return { text: cleaned, normalized: fold(cleaned), weight };
}

export function createSearchIndex(entries: SearchEntry[]) {
  const documents = entries.map(entry => {
    const title = field(entry.title, 10);
    const headings = entry.headings.map(text => field(text, 6));
    const categories = entry.categories.map(text => field(text, 5));
    const summary = field(entry.summary, 3);
    const passages = entry.passages.map(text => field(text, 1));
    return { entry, title, fields: [title, ...headings, ...categories, summary, ...passages], excerpts: [...passages, ...headings, summary] };
  });

  return (raw: string) => {
    const { text, terms, phrases, lastTerm } = parseQuery(raw);
    if (!terms.length && !phrases.length) return null;
    const matches = documents.map(document => ({
      document,
      // Fields are ordered by weight. Give each term credit for its strongest hit only.
      weights: terms.map(term => document.fields.find(part => phrasePosition(part.normalized, term) >= 0)?.weight ?? 0),
    }));
    const rarity = terms.map((_, index) => {
      const frequency = matches.filter(match => match.weights[index] > 0).length;
      return 1 + Math.log((documents.length + 1) / (frequency + 1));
    });

    const preferred = [...new Set([text, ...phrases].filter(Boolean))];
    const prefixIndex = lastTerm && asciiWord.test(lastTerm[0]) ? terms.indexOf(lastTerm) : -1;
    const results = matches.flatMap(({ document, weights }) => {
      if (phrases.some(phrase => !document.fields.some(part => phrasePosition(part.normalized, phrase) >= 0))) return [];
      const blocked = weights.some((weight, index) => weight === 0 && index !== prefixIndex);
      if (blocked) return [];
      const trailingPrefix = weights[prefixIndex] === 0 ? lastTerm : undefined;
      if (trailingPrefix) {
        const strongest = document.fields.find(part => phrasePosition(part.normalized, trailingPrefix, 0, true) >= 0);
        if (!strongest) return [];
        weights[prefixIndex] = strongest.weight;
      }
      const phraseWeights = preferred.map(phrase => document.fields.find(part => phrasePosition(part.normalized, phrase) >= 0)?.weight ?? 0);
      const phraseScore = phraseWeights.reduce((sum, weight) => sum + weight * 3, 0);
      const termScore = weights.reduce((sum, weight, index) => sum + weight * rarity[index], 0);
      const exactTitle = Number(document.title.normalized === text);
      const exactPhrase = Number((phraseWeights[0] ?? 0) > 0);
      return [{ document, exactTitle, exactPhrase, score: termScore + phraseScore, trailingPrefix }];
    });

    const exactResults = results.filter(result => !result.trailingPrefix);
    const ranked = exactResults.length ? exactResults : results;
    return ranked
      .sort((a, b) => b.exactTitle - a.exactTitle || b.exactPhrase - a.exactPhrase || b.score - a.score
        || b.document.entry.date.localeCompare(a.document.entry.date))
      .map(({ document, trailingPrefix }) => ({
        url: document.entry.url,
        snippet: chooseSnippet(document.excerpts, terms, preferred, trailingPrefix),
      }));
  };
}

function chooseSnippet(fields: Field[], terms: string[], phrases: string[], trailingPrefix?: string): SnippetPart[] {
  const termPosition = (value: string, term: string, from = 0) => phrasePosition(value, term, from, term === trailingPrefix);
  let best: { field: Field; position: number; score: number } | undefined;
  for (const candidate of fields) {
    const phraseHits = phrases.map(phrase => phrasePosition(candidate.normalized, phrase)).filter(index => index >= 0);
    const termHits = terms.map(term => termPosition(candidate.normalized, term)).filter(index => index >= 0);
    const position = phraseHits.length ? Math.min(...phraseHits) : Math.min(...termHits);
    const score = phraseHits.length * (terms.length + 2) + termHits.length;
    if (score && (!best || score > best.score)) best = { field: candidate, position, score };
  }
  if (!best) return [];

  const { text, normalized } = best.field;
  const start = Math.max(0, best.position - 26);
  const end = Math.min(normalized.length, start + 140);
  const matches = [
    ...phrases.flatMap(phrase => findRanges(normalized, phrase, start, end, phrasePosition)),
    ...terms.flatMap(term => findRanges(normalized, term, start, end, termPosition)),
  ].sort((a, b) => a.start - b.start || b.end - a.end);

  // Keep the spelling and punctuation from the article, even if normalization expanded a character.
  const offsets: number[] = [];
  for (const { 0: grapheme, index } of text.matchAll(/\P{M}\p{M}*|\p{M}+/gu)) {
    for (let offset = 0; offset < fold(grapheme).length; offset++) offsets.push(index);
  }
  const originalAt = (position: number) => offsets[position] ?? text.length;
  const parts: SnippetPart[] = [];
  const add = (from: number, to: number, match?: boolean) => {
    const chunk = text.slice(originalAt(from), originalAt(to));
    if (chunk) parts.push({ text: chunk, match });
  };

  if (start > 0) parts.push({ text: '…' });
  let cursor = start;
  for (const hit of matches) {
    if (hit.end <= cursor) continue;
    add(cursor, hit.start);
    add(Math.max(cursor, hit.start), hit.end, true);
    cursor = hit.end;
  }
  add(cursor, end);
  if (end < normalized.length) parts.push({ text: '…' });
  return parts;
}

function findRanges(text: string, value: string, start: number, end: number, position: (text: string, value: string, from: number) => number) {
  const ranges: { start: number; end: number }[] = [];
  let from = Math.max(0, start - value.length + 1);
  while (from < end) {
    const found = position(text, value, from);
    if (found < 0 || found >= end) break;
    ranges.push({ start: Math.max(start, found), end: Math.min(end, found + value.length) });
    from = found + value.length;
  }
  return ranges;
}
