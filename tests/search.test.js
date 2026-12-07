import test from 'node:test';
import assert from 'node:assert/strict';
import { createSearchIndex } from '../src/features/blog/search-index.ts';
import { getPostText } from '../src/features/blog/search-text.ts';

function entry(url, fields = {}) {
  return {
    url,
    title: '',
    date: '2026-01-01',
    summary: '',
    categories: [],
    headings: [],
    passages: [],
    ...fields,
  };
}

test('quoted phrases match contiguous text while unquoted Chinese words can match across fields', () => {
  const search = createSearchIndex([
    entry('/split', { title: '补码', passages: ['这里给出原理和证明。'] }),
    entry('/phrase', { passages: ['这是补码原理证明的完整写法。'] }),
    entry('/cross', { passages: ['列出补码原理', '证明如下。'] }),
    entry('/unrelated', { passages: ['修补程序和编写代码', '给出原理证明。'] }),
  ]);

  for (const query of ['"补码原理证明"', '“补码原理证明”', '「补码原理证明」', '『补码原理证明』']) {
    assert.deepEqual(search(query).map(hit => hit.url), ['/phrase']);
  }
  const matches = search('补码原理证明').map(hit => hit.url);
  assert.equal(matches[0], '/phrase');
  assert.deepEqual(new Set(matches), new Set(['/phrase', '/split', '/cross']));
  assert.deepEqual(search('补码 "原理和证明"').map(hit => hit.url), ['/split']);
});

test('exact title, relevant fields and publication date provide stable rankings', () => {
  const search = createSearchIndex([
    entry('/older', { date: '2026-01-01', passages: ['Data Lab'] }),
    entry('/newer', { date: '2026-03-01', passages: ['Data Lab'] }),
    entry('/heading', { headings: ['Notes on Data Lab'] }),
    entry('/title', { title: 'Data Lab' }),
    entry('/substring', { passages: ['Metadata and laboratory labels'] }),
    entry('/mixed', { title: 'Ｑｗｅｎ图层整理' }),
  ]);
  assert.deepEqual(search('Data Lab').map(hit => hit.url), ['/title', '/heading', '/newer', '/older']);
  assert.deepEqual(search('Data La').map(hit => hit.url), ['/title', '/heading', '/newer', '/older']);
  assert.equal(search('ｑｗｅｎ图层').at(0).url, '/mixed');
  assert.equal(search('  '), null);
});

test('snippet shows the original spelling around a full-text hit', () => {
  const leadingText = '一段与检索词无关的文字。'.repeat(20);
  const search = createSearchIndex([entry('/one', { passages: [leadingText + '最后才提到 Ｑｗｅｎ 的用法。'] })]);
  const [{ snippet }] = search('qwen');
  assert.equal(snippet[0].text, '…');
  assert.deepEqual(snippet.filter(part => part.match).map(part => part.text), ['Ｑｗｅｎ']);
  assert.match(snippet.map(part => part.text).join(''), /最后才提到 Ｑｗｅｎ/);
});

test('search text preserves visible headings, body, code and image alt text', () => {
  const rendered = { html: `<h2>二、<em>方法</em></h2><p>读 <strong>论文</strong>。</p>
    <table><tr><td>值</td></tr></table><pre><code>printf("example");</code></pre>
    <p><img alt="流程图"><a class="post-image-original" href="image">查看原图</a></p>
    <p><span aria-hidden="true">隐藏文本</span><span data-latex="x+y"><span>排版副本</span></span></p>
    <script>表外信息</script>` };
  const output = getPostText(rendered);
  assert.equal(output.excerpt, '读 论文。 排版副本');
  assert.deepEqual(output.headings, ['二、方法']);
  assert.deepEqual(output.passages, ['读 论文。', '值', 'printf("example");', '流程图', 'x+y']);
  assert.strictEqual(getPostText(rendered), output);
  assert.deepEqual(getPostText({ html: '<p>更新后的正文</p>' }).passages, ['更新后的正文']);
});
