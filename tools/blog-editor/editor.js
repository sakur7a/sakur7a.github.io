import { coverImage } from '/editor-content.js';

const get = id => document.getElementById(id);
const form = get('editor');
const fields = Object.fromEntries(['title', 'date', 'slug', 'categories', 'summary', 'cover', 'body'].map(id => [id, get(id)]));
const showCover = get('show-cover');
const save = get('save');
const publish = get('publish');
const status = get('status');
const deployment = get('deployment-status');
const list = get('posts');
const pages = get('pages');
const draft = get('draft');
const settings = get('settings');
const postOnly = settings.querySelectorAll('[data-post-only]');
const panels = get('panes');
const preview = get('preview');
const formatters = {
  heading: text => '## ' + (text || '小标题') + '\n',
  callout: text => '> [!note] 提示标题\n>\n' + (text || '提示内容').split('\n').map(line => line ? '> ' + line : '>').join('\n') + '\n',
  math: text => '$$\n' + (text || 'x^2') + '\n$$\n',
};

let state = { posts: [], pages: [], today: '', unavailable: [], unavailablePages: [], trash: [] };
let current = null;
let baseline = '';
let busy = true;
let previewTimer;
let previewVersion = 0;
const publications = new Map();

const values = () => ({ ...Object.fromEntries(Object.entries(fields).map(([key, input]) => [key, input.value])), showCover: showCover.checked });
const dirty = () => JSON.stringify(values()) !== baseline;
const entryKind = entry => entry?.kind ?? 'post';
const entryKey = entry => entry && `${entryKind(entry)}:${entry.file}`;
const automaticSlug = title => title.normalize('NFKC').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).join('-').slice(0, 80).replace(/-$/, '');

function setStatus(message, error = false) {
  status.textContent = message;
  status.toggleAttribute('data-error', error);
}

async function request(url, data) {
  const options = data === undefined ? {} : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  };
  const response = await fetch(url, options);
  const result = await response.json();
  if (!response.ok) throw new Error(result.message);
  return result;
}

function showDeployment() {
  const currentPublication = publications.get(entryKey(current));
  deployment.hidden = !currentPublication;
  deployment.textContent = currentPublication?.message ?? '';
  deployment.toggleAttribute('data-error', currentPublication?.state === 'failed');
}

async function watchDeployment(entry, result) {
  const key = entryKey(entry);
  const publication = { state: 'queued', message: '已提交，等待 GitHub Pages 部署。' };
  if (!result.workflow) publication.message = '已推送到远端。';
  publications.set(key, publication);
  showDeployment();
  if (!result.workflow) return;

  for (let attempt = 0; attempt < 24; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 10000));
    if (publications.get(key) !== publication) return;
    try {
      const update = await request(`/api/deployment?commit=${result.commit}`);
      if (publications.get(key) !== publication) return;
      Object.assign(publication, update);
      showDeployment();
      if (update.state === 'deployed' || update.state === 'failed') return;
    } catch {
      publication.message = '已提交，暂时无法读取部署状态。';
      showDeployment();
    }
  }
  publication.message = '已提交，请在 GitHub Actions 查看最终结果。';
  showDeployment();
}

function setBusy(value) {
  busy = value;
  for (const [key, field] of Object.entries(fields)) {
    field.readOnly = value || Boolean(current && key === 'date');
  }
  get('new-post').disabled = value;
  get('delete-post').disabled = value;
  updateCoverControl();
  save.disabled = value || !dirty();
  publish.disabled = value || (!current && !dirty());
}

function updateCoverControl() {
  const hasCover = Boolean(fields.cover.value.trim() || current?.headerImage);
  showCover.disabled = busy || !hasCover;
  if (!hasCover) showCover.checked = false;
}

function libraryButton(entry) {
  const kind = entryKind(entry);
  const item = document.createElement('button');
  item.type = 'button';
  item.className = 'post-item';
  item.dataset.file = entry.file;
  item.dataset.kind = kind;
  if (entry.file === current?.file && kind === entryKind(current)) item.setAttribute('aria-current', 'true');
  const detail = document.createElement(kind === 'page' ? 'span' : 'time');
  if (kind === 'page') {
    detail.className = 'page-filename';
    detail.textContent = entry.file;
  } else {
    detail.dateTime = entry.date;
    detail.textContent = entry.date;
  }
  item.append(entry.title, detail);
  return item;
}

function refreshList() {
  get('count').textContent = state.posts.length;
  draft.hidden = Boolean(current);
  draft.textContent = fields.title.value.trim() || '新文章';
  draft.setAttribute('aria-current', String(!current));
  const warnings = get('library-status');
  warnings.hidden = !state.unavailable.length;
  warnings.textContent = state.unavailable.length ? '有无法打开的文章文件：' + state.unavailable.join('、') : '';
  list.replaceChildren(...state.posts.map(libraryButton));
  pages.replaceChildren(...state.pages.map(libraryButton));
  get('pages-empty').hidden = state.pages.length > 0 || state.unavailablePages.length > 0;
  const pageWarnings = get('pages-status');
  pageWarnings.hidden = !state.unavailablePages.length;
  pageWarnings.textContent = pageWarnings.hidden ? '' : '有无法打开的页面文件：' + state.unavailablePages.join('、');
  get('trash-count').textContent = state.trash.length;
  get('trash-empty').hidden = Boolean(state.trash.length);
  get('trash-list').replaceChildren(...state.trash.map(post => {
    const item = document.createElement('li');
    const label = document.createElement('span');
    const button = document.createElement('button');
    label.textContent = post.title;
    label.title = post.date;
    button.type = 'button';
    button.dataset.trashId = post.id;
    button.textContent = '恢复';
    button.setAttribute('aria-label', '恢复：' + post.title);
    item.append(label, button);
    return item;
  }));
}

function updateLibrary(entry) {
  const key = entryKind(entry) === 'page' ? 'pages' : 'posts';
  state[key] = [...state[key].filter(item => item.file !== entry.file), entry]
    .sort((left, right) => (right.date ?? '').localeCompare(left.date ?? '') || left.title.localeCompare(right.title, 'zh'));
}

function setView(view) {
  panels.dataset.view = view;
  for (const button of panels.querySelectorAll('button[data-view]')) {
    button.setAttribute('aria-pressed', String(button.dataset.view === view));
  }
}

function drawPreview(html, title = '') {
  const heading = document.createElement('h1');
  heading.textContent = title;
  const policy = "default-src 'none'; style-src " + location.origin + " 'unsafe-inline'; img-src " + location.origin + " data:; font-src " + location.origin + "; base-uri 'none'; form-action 'none'";
  const cover = coverImage({
    cover: fields.cover.value.trim(), cover_position: current?.coverPosition,
    header_image: current?.headerImage, header_position: current?.headerPosition,
  });
  const image = document.createElement('template').content.ownerDocument.createElement('img');
  if (showCover.checked && cover.source.startsWith('/Blog/assets/images/')) {
    image.className = 'post-cover';
    image.src = cover.source;
    image.alt = '';
    image.style.objectPosition = cover.position;
  }
  preview.srcdoc = '<!doctype html><html lang="zh-CN" data-theme="light"><meta charset="utf-8">'
    + '<meta http-equiv="Content-Security-Policy" content="' + policy + '">'
    + '<link rel="stylesheet" href="/preview.css"><article class="preview-content">'
    + (title ? heading.outerHTML : '') + (image.hasAttribute('src') ? image.outerHTML : '')
    + '<div class="prose">' + html + '</div></article></html>';
}

function updatePreview() {
  clearTimeout(previewTimer);
  const version = ++previewVersion;
  const { title, body } = values();
  if (!body.trim()) {
    drawPreview('<p class="preview-empty">写下正文后，这里会显示预览。</p>', title);
    return;
  }
  previewTimer = setTimeout(async () => {
    try {
      const result = await request('/api/preview', {
        body, permalink: current?.permalink, previousPermalinks: current?.previousPermalinks,
      });
      if (version === previewVersion) drawPreview(result.html, title);
    } catch {
      if (version === previewVersion) drawPreview('<p class="preview-empty">预览失败，正文仍在编辑区。</p>', title);
    }
  }, 230);
}

function update() {
  const { date, slug, title } = values();
  const routeSlug = slug.trim() || (current ? '' : automaticSlug(title));
  const routeDate = current?.routeDate || date;
  get('path').textContent = entryKind(current) === 'page'
    ? current.file
    : routeDate && routeSlug ? '/Blog/' + routeDate + '/' + routeSlug + '/' : '';
  if (!current) draft.textContent = title.trim() || '新文章';
  updateCoverControl();
  save.disabled = busy || !dirty();
  publish.disabled = busy || (!current && !dirty());
  if (!busy) setStatus(dirty() ? '有未保存的修改' : current ? '已读取本地文件' : '新文章');
  updatePreview();
}

function show(entry) {
  const kind = entryKind(entry);
  if (kind !== entryKind(current)) settings.open = false;
  current = entry;
  const page = kind === 'page';
  const data = entry ?? { date: state.today, categories: '随笔' };
  for (const [key, field] of Object.entries(fields)) field.value = data[key] ?? '';
  for (const section of postOnly) section.hidden = page;
  settings.toggleAttribute('data-page', page);
  get('title-label').textContent = page ? '页面标题' : '文章标题';
  fields.title.placeholder = page ? '页面标题' : '给文章起个标题';
  get('settings-label').textContent = page ? '页面设置' : '文章设置';
  get('summary-label').textContent = page ? '分享描述' : '摘要';
  fields.date.disabled = page;
  fields.body.required = !page;
  fields.cover.placeholder = data.headerImage || '/Blog/assets/images/…';
  showCover.checked = Boolean(data.showCover && (data.cover || data.headerImage));
  baseline = JSON.stringify(values());
  get('settings-actions').hidden = !entry || page;
  refreshList();
  showDeployment();
  setView('write');
  update();
}

function canSwitch() {
  return !busy && (!dirty() || window.confirm('当前修改还未保存。放弃修改并切换文章？'));
}

get('new-post').addEventListener('click', () => {
  if (!canSwitch()) return;
  show(null);
  setBusy(false);
  fields.title.focus();
});

draft.addEventListener('click', () => fields.title.focus());

get('library').addEventListener('click', async event => {
  const item = event.target.closest('button[data-file]');
  if (!item) return;
  const { file, kind } = item.dataset;
  if ((file === current?.file && kind === entryKind(current)) || !canSwitch()) return;
  setBusy(true);
  setStatus(kind === 'page' ? '正在打开页面…' : '正在打开文章…');
  try {
    show(await request(`/api/${kind}?file=${encodeURIComponent(file)}`));
    setStatus('已读取本地文件');
  } catch (error) {
    setStatus(error.message, true);
  } finally {
    setBusy(false);
  }
});

form.addEventListener('input', update);
form.addEventListener('invalid', event => {
  if (event.target === fields.body) setView('write');
  if (event.target === fields.date) get('settings').open = true;
}, true);

form.addEventListener('submit', async event => {
  event.preventDefault();
  const shouldPublish = event.submitter === publish;
  const needsSave = dirty();
  if (busy || (!needsSave && (!shouldPublish || !current))) return;
  const { title, summary, body, ...postSettings } = values();
  const kind = entryKind(current);
  const payload = { title, summary, body, file: current?.file, version: current?.version };
  if (kind === 'post') {
    postSettings.slug = postSettings.slug.trim() || (current ? '' : automaticSlug(title));
    Object.assign(payload, postSettings);
  }
  setBusy(true);
  setStatus(needsSave ? '正在保存…' : '正在发布…');
  try {
    if (needsSave) {
      const entry = await request(`/api/${kind}`, payload);
      updateLibrary(entry);
      const view = panels.dataset.view;
      show(entry);
      setView(view);
      setStatus('已保存 · ' + entry.file);
    }
    if (shouldPublish) {
      const { file, version } = current;
      setStatus('正在发布 · ' + file);
      const result = await request('/api/publish', { kind, file, version });
      setStatus(result.pushed ? '已保存 · ' + file : '远端已有此版本');
      if (result.pushed) void watchDeployment(current, result);
    }
  } catch (error) {
    setStatus(error.message, true);
  } finally {
    setBusy(false);
  }
});

const deleteDialog = get('delete-dialog');
get('delete-post').addEventListener('click', () => {
  if (busy || !current) return;
  get('delete-description').textContent = '将《' + current.title + '》移到本地回收站。' + (dirty() ? '当前未保存的修改会丢失。' : '你可以随时从回收站恢复。');
  deleteDialog.showModal();
});
get('cancel-delete').addEventListener('click', () => deleteDialog.close());
get('confirm-delete').addEventListener('click', async () => {
  if (busy || !current) return;
  deleteDialog.close();
  const { file, version } = current;
  setBusy(true);
  try {
    const { trash } = await request('/api/trash', { file, version });
    state.trash = trash;
    state.posts = state.posts.filter(post => post.file !== file);
    show(null);
    get('settings').open = false;
    setStatus('文章已移到回收站');
  } catch (error) {
    setStatus(error.message, true);
  } finally {
    setBusy(false);
  }
});
get('trash-list').addEventListener('click', async event => {
  const id = event.target.closest('[data-trash-id]')?.dataset.trashId;
  if (busy || !id) return;
  setBusy(true);
  try {
    const { post, trash } = await request('/api/restore', { id });
    state.trash = trash;
    updateLibrary(post);
    if (dirty()) refreshList();
    else show(post);
    setStatus('已恢复 · ' + post.title);
  } catch (error) {
    setStatus(error.message, true);
  } finally {
    setBusy(false);
  }
});

panels.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  if (button.dataset.view) setView(button.dataset.view);
  const insert = formatters[button.dataset.template];
  if (!insert || busy) return;
  setView('write');
  const body = fields.body;
  const { selectionStart, selectionEnd, value } = body;
  const selection = value.slice(selectionStart, selectionEnd);
  const before = value.slice(0, selectionStart);
  const gap = before && !before.endsWith('\n\n') ? before.endsWith('\n') ? '\n' : '\n\n' : '';
  body.setRangeText(gap + insert(selection), selectionStart, selectionEnd, 'end');
  body.focus();
  update();
});

window.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
    event.preventDefault();
    if (!save.disabled) form.requestSubmit(save);
  }
});
window.addEventListener('beforeunload', event => {
  if (baseline && dirty()) {
    event.preventDefault();
    event.returnValue = '';
  }
});
window.editorHasUnsavedChanges = () => Boolean(baseline && dirty());

try {
  state = await request('/api/posts');
  show(null);
  setBusy(false);
  setStatus('新文章');
} catch (error) {
  setStatus(error.message, true);
}
