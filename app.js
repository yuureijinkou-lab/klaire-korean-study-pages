import {
  MODULES, checkSpelling, createState, exportBackup, filterEntries, practicePlan, newWordId,
  normalizeEntry, parseWordImport, partOfSpeech, prepareRestore, recentlyStuck, recordReview, recordSpelling, reviewKey, reviewProgress,
} from './core.js?v=library-search-1';
import { BrowserRepository } from './repository.js';
import { createAccount, importGuestRecords } from './cloud.js';
import { KoreanSpeech, pronunciationUrl } from './speech.js';
import { icon } from './icons.js';
import * as views from './views.js?v=library-search-1';

const app = document.querySelector('#app');
const dialog = document.querySelector('#dialog');
const notice = document.querySelector('#notice');
const backupFile = document.querySelector('#backup-file');
const storage = {
  getItem: key => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value),
};
const guest = new BrowserRepository(storage);
let repo = guest;
const speech = new KoreanSpeech({ show: notify });
const filters = Object.fromEntries(MODULES.map(module => [module, {
  query: '', category: '', status: '', favorite: false, groups: new Map(),
}]));
Object.assign(filters.grammar, { level: '', visible: false });
filters.words.book = '';
const topPages = new Set(['home', ...MODULES, 'settings']);
const composing = new WeakSet();
const confirmingComposition = new WeakSet();

let state = createState();
let storageIssue = '';
let current = { name: 'home' };
let parents = [];
let pendingRestore = null;
let noticeTimer;
let dialogOwner = null;

const account = createAccount({
  storage, guest, repository: () => repo, notice: notify,
  canSync: () => !dialog.open && !['review', 'spelling'].includes(current.name) && !storageIssue,
  switchRepository(repository) {
    if (dialog.open) closeDialog();
    repo = repository;
    state = createState();
    reload();
    parents = [];
    if (current.name !== 'settings') current = { name: 'home' };
    setReviewWakeup();
    render();
  },
  refreshRecords() {
    reload();
    setReviewWakeup();
    if (current.name === 'detail' || current.name === 'settings') render();
    else refreshSchedule();
  },
});

function reload() {
  try {
    state = repo.load();
    storageIssue = '';
  } catch {
    storageIssue = '本机学习记录无法读取。请到设置下载当前原始记录，或从一份完整备份恢复。';
  }
}

function commit(change, report = notify) {
  try {
    const next = repo.load();
    change(next);
    state = repo.save(next);
    storageIssue = '';
    account.schedule();
    return true;
  } catch (error) {
    report(error.name === 'QuotaExceededError' ? '本机空间不足。请先下载现有备份再重试。'
      : error instanceof SyntaxError || error.name === 'SecurityError' ? '浏览器无法读取或保存本机记录。'
      : error.message || '本机记录没有保存。');
    return false;
  }
}

function notify(message) {
  clearTimeout(noticeTimer);
  notice.textContent = message;
  notice.hidden = false;
  noticeTimer = setTimeout(() => { notice.hidden = true; }, 4200);
}

function selected(module = current.name) {
  return filterEntries(state, module, filters[module]);
}

function entryFor(id, source = state) {
  const entry = source.entries.find(item => item.id === id && !item.deletedAt);
  if (!entry) throw new Error('这张词卡已移除或不存在。');
  return entry;
}

function activeNav() {
  if (topPages.has(current.name)) return current.name;
  return [...parents].reverse().find(frame => topPages.has(frame.view.name))?.view.name ?? 'home';
}

function render() {
  const practice = current.practice;
  const entry = current.id && state.entries.find(item => item.id === current.id && !item.deletedAt);
  let content;
  if (MODULES.includes(current.name)) content = views.library(state, current.name, filters[current.name]);
  else if (current.name === 'grammar-guide') content = views.grammarGuide(state, current);
  else if (current.name === 'detail') content = entry ? views.detail(state, entry, current.notesOpen) :
    `<div class="page-back">${views.button('返回', { action: 'back', glyph: 'back' })}</div><p class="empty card">这张词卡已移除。</p>`;
  else if (current.name === 'settings') {
    let hasRecovery = false;
    let canReadRaw = false;
    try {
      hasRecovery = repo.previousRaw() !== null;
      canReadRaw = repo.raw() !== null;
    } catch {
      // The main alert already tells the user that storage is unavailable.
    }
    content = views.settings(state, hasRecovery, speech.voice(), account.markup());
    if (storageIssue && canReadRaw) {
      content += `<div class="button-row">${views.button('下载当前原始记录', { action: 'raw-backup', glyph: 'download' })}</div>`;
    }
  } else if (current.name === 'review' || current.name === 'spelling') {
    const card = state.entries.find(item => item.id === practice.ids[practice.index] && !item.deletedAt);
    content = card ? views[current.name](card, practice) :
      `<div class="page-back">${views.button('返回原页', { action: 'back', glyph: 'back' })}</div><p class="empty card">这张词卡已移除。请返回原页重新开始。</p>`;
  } else if (current.name === 'result') content = views.results(state, practice);
  else content = views[current.name](state);

  app.innerHTML = views.shell(current, activeNav(), content, storageIssue);
  account.publish();
  if (!wakeup || Date.now() >= wakeup) setReviewWakeup();
}

let wakeup = 0;
let wakeupTimer;

function setReviewWakeup() {
  clearTimeout(wakeupTimer);
  const now = Date.now();
  const date = new Date(now);
  date.setHours(24, 0, 0, 0);
  wakeup = Object.values(state.progress).reduce((next, progress) =>
    progress.dueAt > now ? Math.min(next, progress.dueAt) : next, date.getTime());
  wakeupTimer = setTimeout(() => {
    refreshSchedule();
    setReviewWakeup();
  }, Math.max(1, wakeup - now));
}

function showNewView(scroll = 0) {
  speech.stop();
  render();
  document.querySelector('#main').focus({ preventScroll: true });
  window.scrollTo(0, scroll);
  account.schedule();
}

function top(page) {
  if (current.name === page && !parents.length) return;
  reload();
  parents = [];
  current = { name: page };
  showNewView();
}

function open(page, data = {}) {
  parents.push({ view: current, scroll: window.scrollY });
  current = { name: page, ...data };
  showNewView();
}

function back() {
  const frame = parents.pop();
  if (!frame) {
    top('home');
    return;
  }
  reload();
  current = frame.view;
  showNewView(frame.scroll);
}

function refreshLibrary() {
  const module = current.name;
  const content = views.libraryContent(state, module, filters[module]);
  document.querySelector('#library-review-controls').innerHTML = content.controls;
  document.querySelector('#library-results').innerHTML = content.results;
  document.querySelector('#library-count').textContent = content.count + ' 条';
  app.querySelector('[data-action="clear-library-filters"]').hidden = !content.matching;
  if (module === 'grammar') document.querySelector('#grammar-filter-count').textContent = views.grammarFilterCount(filters.grammar);
}

function refreshSchedule() {
  if (dialog.open) return;
  if (MODULES.includes(current.name)) refreshLibrary();
  else if (['home', 'focus', 'stuck'].includes(current.name)) render();
}

function updateFilter(element) {
  if (!MODULES.includes(current.name) || !element.dataset.filter) return;
  const field = element.dataset.filter;
  const value = element.type === 'checkbox' ? element.checked : element.value;
  const scope = filters[current.name];
  if (scope[field] === value) return;
  scope[field] = value;
  scope.groups?.clear();
  if (field === 'book') {
    scope.category = '';
    render();
    app.querySelector('[data-filter="book"][aria-pressed="true"]').focus({ preventScroll: true });
    return;
  }
  refreshLibrary();
}

function clearLibraryFilters() {
  const scope = filters[current.name];
  for (const control of app.querySelectorAll('input[data-filter], select[data-filter]')) {
    if (control.type === 'checkbox') control.checked = scope[control.dataset.filter] = false;
    else control.value = scope[control.dataset.filter] = '';
  }
  scope.groups.clear();
  refreshLibrary();
  app.querySelector('[data-filter="query"]').focus({ preventScroll: true });
}

function toggleDisclosure(button) {
  const open = button.getAttribute('aria-expanded') === 'false';
  const target = document.getElementById(button.getAttribute('aria-controls'));
  if (target) target.hidden = !open;
  button.setAttribute('aria-expanded', String(open));
  return open;
}

function chooseGuide(button, field) {
  if (current.name !== 'grammar-guide') return;
  current[field] = button.dataset[field];
  render();
  app.querySelector(`[data-action="${button.dataset.action}"][aria-pressed="true"]`)?.focus({ preventScroll: true });
}

function openPractice(type, ids, mode, scope = '') {
  if (!ids.length) {
    refreshSchedule();
    notify(type === 'spelling' ? '当前范围没有可练习的单词。' : '当前范围没有可复习的卡片。');
    return;
  }
  const lastReviewed = mode === 'early' ? new Map(ids.map(id => [id, reviewProgress(state, entryFor(id))?.lastReviewedAt])) : null;
  open(type, { practice: { type, ids, mode, scope, lastReviewed, index: 0, completed: [],
    direction: state.settings.direction, revealed: false, outcome: null } });
}

function nextCard() {
  const practice = current.practice;
  if (practice.index + 1 >= practice.ids.length) {
    current = { name: 'result', practice };
  } else {
    practice.index++;
    practice.revealed = false;
    practice.outcome = null;
  }
  showNewView();
}

function beginFrom({ action, module, category, mode }) {
  reload();
  const now = Date.now();
  const home = action === 'home-practice';
  let rows;
  let scope = '';
  if (action === 'focus-practice') {
    scope = state.settings.focus;
    rows = filterEntries(state, 'grammar', { category: scope }, now);
  } else if (action === 'stuck-practice') {
    scope = views.LABELS.stuck;
    rows = recentlyStuck(state).map(row => row.entry);
  } else if (!home) {
    rows = selected().filter(entry => !category || entry.category === category);
    scope = views.practiceScope(filters[current.name], category);
  }
  if (action === 'spelling') {
    const unique = [...new Map(rows.map(entry => [reviewKey(entry), entry.id])).values()];
    for (let i = unique.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [unique[i], unique[j]] = [unique[j], unique[i]];
    }
    openPractice('spelling', unique.slice(0, 10), undefined, scope);
    return;
  }
  const plan = practicePlan(state, { module: module || undefined, ids: rows?.map(entry => entry.id), now, home });
  openPractice('review', plan[mode], mode, scope);
}

function rate(rating) {
  const practice = current.practice;
  if (current.name !== 'review' || (practice.mode !== 'new' && !practice.revealed)) return;
  const id = practice.ids[practice.index];
  if (commit(next => {
    const card = entryFor(id, next);
    const allowed = practice.mode === 'early'
      ? reviewProgress(next, card)?.lastReviewedAt === practice.lastReviewed.get(id)
      : practicePlan(next, { module: card.module, ids: [id] })[practice.mode].length;
    if (!allowed) throw new Error('这张卡的安排已更新。请退出后重新开始。');
    recordReview(next, id, rating);
  })) {
    practice.completed.push({ id, rating });
    setReviewWakeup();
    nextCard();
  }
}

function handleSpelling(form) {
  const input = form.elements.answer;
  if (composing.has(input) || confirmingComposition.has(input)) return;
  const value = input.value.trim();
  if (!value) {
    formError(form, '请输入韩文。');
    return;
  }
  const practice = current.practice;
  const id = practice.ids[practice.index];
  const entry = entryFor(id);
  const correct = checkSpelling(value, entry.ko);
  if (commit(next => recordSpelling(next, id, correct), message => formError(form, message))) {
    practice.outcome = { value, correct };
    practice.completed.push({ id, correct });
    render();
    document.querySelector('.spelling-outcome').setAttribute('tabindex', '-1');
    document.querySelector('.spelling-outcome').focus({ preventScroll: true });
  }
}

const dialogDismiss = views.button('取消', { action: 'close-dialog' });
const dialogSave = label => `<div class="form-actions">${dialogDismiss}<button type="submit" class="btn primary">${label}</button></div>`;
const formAlert = '<p class="form-error" role="alert" hidden></p>';

function modal(title, content, owner = document.activeElement) {
  dialogOwner = owner;
  dialog.innerHTML = `<div class="dialog-heading"><h2 id="dialog-title">${views.escape(title)}</h2>
    <button class="icon-only" type="button" data-action="close-dialog" aria-label="关闭">${icon('x')}</button></div>${content}`;
  if (!dialog.open) dialog.showModal();
}

function closeDialog() {
  pendingRestore = null;
  dialog.close();
  if (dialogOwner?.isConnected) dialogOwner.focus({ preventScroll: true });
  account.schedule();
}

function formError(form, message) {
  const target = form.querySelector('.form-error');
  target.textContent = message;
  target.hidden = false;
}

const field = (label, name, value, attrs = '') => `<label>${label}<input name="${name}" value="${views.escape(value)}" ${attrs}></label>`;
const area = (label, name, value, attrs = '') => `<label>${label}<textarea name="${name}" ${attrs}>${views.escape(value)}</textarea></label>`;

function openWord(entry) {
  const id = entry?.id ?? '';
  const categories = [...new Set(filterEntries(state, 'words').map(item => item.category))];
  modal(entry ? '编辑单词' : '添加单词', `<form id="word-form" data-id="${id}" class="dialog-form">
    <div class="form-grid">${field('韩文', 'ko', entry?.ko, 'lang="ko" required maxlength="250" autofocus')}
      ${field('中文释义', 'zh', entry?.zh, 'required maxlength="400"')}</div>
    <div class="form-grid">${field('词性', 'pos', entry?.pos, 'maxlength="40" placeholder="例如 名词"')}
      ${field('分类', 'category', entry?.category, 'list="word-categories" maxlength="80" placeholder="未分类"')}</div>
    <datalist id="word-categories">${categories.map(category => `<option value="${views.escape(category)}"></option>`).join('')}</datalist>
    ${field('韩文例句', 'example', entry?.example, 'lang="ko" maxlength="1000"')}
    ${field('例句中文', 'exampleZh', entry?.exampleZh, 'maxlength="1000"')}
    ${field('相关词（最多 5 个，用分号隔开）', 'related', entry?.related.join('；'), 'lang="ko" maxlength="604"')}
    ${field('资料来源', 'source', entry?.source, 'maxlength="1000"')}
    ${area('个人备注', 'notes', entry?.notes, 'rows="2" maxlength="8000"')}
    ${formAlert}${dialogSave('保存单词')}</form>`);
}

function openImport() {
  modal('批量导入单词', `<form id="import-form" class="dialog-form">
    <p>每行一词。支持从表格复制，或用竖线分列。只需填写韩文和中文释义。</p>
    <p class="example-format">韩文｜中文｜词性｜韩文例句｜例句中文｜相关词｜来源｜备注</p>
    <p>相关词最多 5 个，用分号隔开。</p>
    ${field('导入分类', 'category', filters.words.category, 'maxlength="80" placeholder="未分类"')}
    ${area('单词内容', 'text', '', 'required rows="7" maxlength="1000000" autofocus placeholder="바다｜大海｜名词"')}
    ${formAlert}${dialogSave('导入单词')}</form>`);
}

function openNote(entry) {
  modal('编辑备注', `<form id="note-form" data-id="${entry.id}" class="dialog-form">
    ${area('个人备注', 'notes', entry.notes, 'rows="5" maxlength="8000" autofocus')}${formAlert}${dialogSave('保存备注')}</form>`);
}

function saveWord(form) {
  const values = Object.fromEntries(new FormData(form));
  const oldId = form.dataset.id;
  if (commit(next => {
    const original = oldId ? entryFor(oldId, next) : {};
    const entry = normalizeEntry({
      ...original, ...values, module: 'words', id: oldId || newWordId(),
      pos: partOfSpeech(values.pos), related: values.related.split(/[;；]/u).map(value => value.trim()).filter(Boolean),
    });
    if (oldId) next.entries[next.entries.indexOf(original)] = entry;
    else next.entries.push(entry);
  }, message => formError(form, message))) {
    closeDialog();
    render();
    notify('单词已保存。');
  }
}

function saveImport(form) {
  const values = Object.fromEntries(new FormData(form));
  let entries;
  if (commit(next => {
    entries = parseWordImport(values.text, values.category);
    next.entries.push(...entries);
  }, message => formError(form, message))) {
    closeDialog();
    render();
    notify('已导入 ' + entries.length + ' 条单词。');
  }
}

function saveNote(form) {
  const note = new FormData(form).get('notes').trim();
  if (commit(next => { entryFor(form.dataset.id, next).notes = note; }, message => formError(form, message))) {
    closeDialog();
    current.notesOpen = true;
    render();
    notify('备注已保存。');
  }
}

function saveFile(contents, filename) {
  const blob = new Blob([typeof contents === 'string' ? contents : JSON.stringify(contents, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.download = filename;
  link.href = url;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 45000);
  notify('已交给浏览器下载。');
}

function download(action) {
  try {
    if (action === 'backup') saveFile(exportBackup(repo.load()), '韩语学习笔记-完整备份.json');
    else if (action === 'raw-backup') saveFile(repo.raw(), '韩语学习笔记-原始记录.json');
    else {
      const raw = repo.previousRaw();
      if (raw === null) throw new Error('还没有恢复前的副本。');
      let backup;
      try { backup = repo.previousBackup(); }
      catch { backup = raw; }
      saveFile(backup, '韩语学习笔记-恢复前副本.json');
    }
  } catch (error) {
    notify(error.message || '备份无法下载。');
  }
}

async function openRestore(file) {
  if (!file) return;
  const restoreRepo = repo;
  try {
    if (file.size > 30000000) throw new Error('这个备份文件超过 30 MB。');
    const incoming = prepareRestore(JSON.parse(await file.text()));
    if (restoreRepo !== repo) throw new Error('登录账号已变更。请重新选择备份。');
    pendingRestore = { incoming, expectedRaw: repo.raw() };
    const entries = incoming.entries.filter(entry => !entry.deletedAt).length;
    modal('确认恢复韩语备份', `<form id="restore-form" class="dialog-form">
      <p>备份有 ${entries} 条学习内容和 ${incoming.activities.length} 条练习记录。</p>
      <p>恢复会替换当前记录。网页会先在浏览器中保留一份恢复前的副本。</p>
      ${formAlert}${dialogSave('先备份，再恢复')}</form>`);
  } catch (error) {
    notify(error instanceof SyntaxError ? '这个文件不是可读取的 JSON 备份。' : error.message);
  }
}

function restore(form) {
  if (!pendingRestore) return;
  try {
    state = repo.replaceWithBackup(pendingRestore.incoming, pendingRestore.expectedRaw);
    storageIssue = '';
    closeDialog();
    for (const value of Object.values(filters)) {
      Object.assign(value, { query: '', category: '', status: '', favorite: false });
      value.groups.clear();
    }
    Object.assign(filters.grammar, { level: '', visible: false });
    filters.words.book = '';
    setReviewWakeup();
    render();
    notify('完整备份已恢复。');
  } catch (error) {
    formError(form, error.name === 'QuotaExceededError' ? '本机空间不足，原有学习记录已保留。' : error.message);
  }
}

function favoriteEntry(id, element) {
  const opened = current.notesOpen || !!app.querySelector('.entry-folds details:nth-child(2)[open]');
  if (!commit(next => {
    const entry = entryFor(id, next);
    entry.favorite = !entry.favorite;
  })) return;
  current.notesOpen = opened;
  if (!MODULES.includes(current.name)) render();
  else refreshLibrary();
  const replacement = app.querySelector(`[data-action="favorite"][data-id="${id}"]`);
  if (element === document.activeElement || document.activeElement === document.body) replacement?.focus({ preventScroll: true });
}

function removeWord(id) {
  if (!id.startsWith('ko-user-')) return;
  if (commit(next => { entryFor(id, next).deletedAt = Date.now(); })) {
    back();
    notify('已移到回收站。');
  }
}

function playSpeech(button) {
  const actions = button.closest('.voice-actions');
  const feedback = actions.querySelector('.speech-feedback');
  feedback.hidden = true;
  speech.play(button.dataset.speech, button.dataset.slow === 'true', message => {
    if (!actions.isConnected) return;
    feedback.textContent = message;
    feedback.hidden = false;
    for (const fallback of actions.querySelectorAll('[data-action="speech-fallback"]')) fallback.hidden = false;
  }, isPlaying => button.toggleAttribute('data-speech-playing', isPlaying));
}

function act(element) {
  const { action, page, id, rating, category } = element.dataset;
  if (page) {
    if (topPages.has(page)) top(page);
    else if (page === 'grammar-guide') open(page, { guide: element.dataset.guide });
    else open(page);
    return;
  }
  switch (action) {
    case 'back': back(); break;
    case 'detail': open('detail', { id, module: entryFor(id).module }); break;
    case 'home-practice': case 'library-practice': case 'group-practice': case 'focus-practice': case 'stuck-practice': case 'spelling':
      beginFrom(element.dataset); break;
    case 'choose-focus':
      if (commit(next => { next.settings.focus = category; })) render();
      break;
    case 'catalog-group': {
      const groupId = element.getAttribute('aria-controls');
      filters[current.name].groups.set(category, element.getAttribute('aria-expanded') === 'false');
      refreshLibrary();
      app.querySelector(`[aria-controls="${groupId}"]`)?.focus({ preventScroll: true });
      break;
    }
    case 'word-book': updateFilter(element); break;
    case 'clear-library-filters': clearLibraryFilters(); break;
    case 'grammar-filters': filters.grammar.visible = toggleDisclosure(element); break;
    case 'guide-view': chooseGuide(element, 'guide'); break;
    case 'guide-topic': chooseGuide(element, 'topic'); break;
    case 'guide-time': chooseGuide(element, 'item'); break;
    case 'direction': {
      const practice = current.practice;
      const direction = practice.direction === 'ko-zh' ? 'zh-ko' : 'ko-zh';
      if (commit(next => { next.settings.direction = direction; })) {
        practice.direction = direction;
        practice.revealed = false;
        render();
      }
      break;
    }
    case 'reveal':
      current.practice.revealed = true;
      render();
      app.querySelector('.ratings button').focus({ preventScroll: true });
      break;
    case 'rate': rate(rating); break;
    case 'next-spelling': nextCard(); break;
    case 'favorite': favoriteEntry(id, element); break;
    case 'speak': playSpeech(element); break;
    case 'speech-fallback': {
      const url = pronunciationUrl(element.dataset.speech, element.dataset.provider);
      if (url) window.open(url, '_blank', 'noopener,noreferrer');
      else notify('这条内容没有可查询的韩文。');
      break;
    }
    case 'add': openWord(); break;
    case 'edit': openWord(entryFor(id)); break;
    case 'note': openNote(entryFor(id)); break;
    case 'import': openImport(); break;
    case 'close-dialog': closeDialog(); break;
    case 'remove': removeWord(id); break;
    case 'undo-remove':
      if (commit(next => {
        const entry = next.entries.find(item => item.id === id);
        if (entry) entry.deletedAt = 0;
      })) {
        render();
        notify('单词已恢复。');
      }
      break;
    case 'backup': case 'previous-backup': case 'raw-backup': download(action); break;
    case 'choose-backup': backupFile.click(); break;
    case 'cloud-sync': account.sync(); break;
    case 'cloud-view':
      top('settings');
      (app.querySelector('[data-cloud-conflict]:not([hidden]) [data-cloud-conflict-details]') ??
        app.querySelector('[data-cloud-status]'))?.focus();
      break;
    case 'cloud-sign-out': account.signOut(); break;
    case 'cloud-resolve': account.sync(element.dataset.value); break;
    case 'cloud-backup': {
      const value = account.conflictBackup(element.dataset.value);
      const label = element.dataset.value === 'cloud' ? '云端' : '本机';
      if (value) saveFile(value, '韩语学习笔记-冲突前' + label + '备份.json');
      break;
    }
    case 'cloud-import':
      if (account.signedIn() && commit(next => Object.assign(next, importGuestRecords(next, guest.load())))) {
        notify('访客记录已复制到当前账号。');
        render();
      }
      break;
  }
}

document.addEventListener('click', event => {
  const element = event.target.closest('button[data-action], button[data-page]');
  if (!element) return;
  try { act(element); }
  catch (error) { notify(error.message); }
});

document.addEventListener('compositionstart', event => composing.add(event.target));
document.addEventListener('compositionend', event => {
  composing.delete(event.target);
  if (event.target.dataset.filter === 'query') updateFilter(event.target);
});
document.addEventListener('keydown', event => {
  if (event.target.id !== 'spelling-input' || event.key !== 'Enter') return;
  if (event.isComposing || event.keyCode === 229 || composing.has(event.target)) {
    confirmingComposition.add(event.target);
    setTimeout(() => confirmingComposition.delete(event.target), 0);
  } else {
    confirmingComposition.delete(event.target);
  }
});
document.addEventListener('keyup', event => {
  if (event.target.id === 'spelling-input' && event.key === 'Enter') confirmingComposition.delete(event.target);
});
document.addEventListener('input', event => {
  if (event.target.dataset.filter === 'query' && !event.isComposing && !composing.has(event.target)) updateFilter(event.target);
});
document.addEventListener('change', event => {
  const { target } = event;
  if (target.dataset.filter && target.dataset.filter !== 'query') updateFilter(target);
  const setting = target.dataset.setting;
  if (setting) {
    const value = setting === 'newPerDay' && target.value !== 'unlimited' ? Number(target.value) : target.value;
    if (!commit(next => { next.settings[setting] = value; })) render();
  }
});

const formActions = { 'word-form': saveWord, 'import-form': saveImport, 'note-form': saveNote, 'spelling-form': handleSpelling,
  'restore-form': restore, 'cloud-login-form': account.authenticate };
document.addEventListener('submit', event => {
  const handle = formActions[event.target.id];
  if (!handle) return;
  event.preventDefault();
  try { handle(event.target); }
  catch (error) { formError(event.target, error.message); }
});

dialog.addEventListener('cancel', event => { event.preventDefault(); closeDialog(); });
backupFile.addEventListener('change', () => {
  const [file] = backupFile.files;
  backupFile.value = '';
  openRestore(file);
});

window.speechSynthesis?.addEventListener('voiceschanged', () => {
  const status = document.querySelector('#voice-state');
  if (status) status.textContent = speech.voice() ? '已发现本机韩语语音。' : '目前未发现本机韩语语音。';
});
window.addEventListener('storage', event => {
  if (event.key !== repo.key && event.key !== null) return;
  reload();
  setReviewWakeup();
  refreshSchedule();
  account.schedule();
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    refreshSchedule();
    account.schedule(0);
  }
});
window.addEventListener('pagehide', () => speech.stop());

reload();
render();
account.start();
