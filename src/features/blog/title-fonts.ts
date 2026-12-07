import unicodeRanges from '@fontsource/noto-serif-sc/unicode.json';

const fontUrls = import.meta.glob<string>(
  '../../../node_modules/@fontsource/noto-serif-sc/files/*-700-normal.woff2',
  { eager: true, exhaustive: true, import: 'default', query: '?url&no-inline' },
);
const subsets = Object.entries(unicodeRanges).map(([name, ranges]) => {
  const filename = `../../../node_modules/@fontsource/noto-serif-sc/files/noto-serif-sc-${name.replace(/[\[\]]/g, '')}-700-normal.woff2`;
  const url = fontUrls[filename];
  if (!url) throw new Error(`Missing Noto Serif SC font for subset ${name}`);
  const intervals = ranges.split(',').map(range => {
    const [first, last = first] = range.slice(2).split('-');
    return [parseInt(first, 16), parseInt(last, 16)];
  });
  return { url, intervals };
});

export function titleFontStyles(texts: readonly string[]) {
  const characters = [...new Set(Array.from(texts.join(''), character => character.codePointAt(0)!))];
  return subsets.flatMap(({ url, intervals }) => {
    const used = characters.filter(code => intervals.some(([first, last]) => first <= code && code <= last));
    if (!used.length) return [];
    const unicode = used.map(code => `U+${code.toString(16)}`).join(',');
    return `@font-face{font-family:"Noto Serif SC";font-style:normal;font-weight:700;font-display:swap;src:url("${url}") format("woff2");unicode-range:${unicode}}`;
  }).join('');
}
