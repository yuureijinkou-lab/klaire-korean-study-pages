import { createPracticePlanner, filterEntries, practicePlan, recentlyStuck, reviewKey, reviewProgress, stats, RATINGS, NEW_CARD_OPTIONS } from './core.js?v=library-search-1';
import { CODA_EXAMPLES, LETTER_GROUPS, SOURCES } from './data.js';
import { GRAMMAR_DETAILS, GRAMMAR_LEVELS, GRAMMAR_TOPICS } from './grammar-curriculum.js';
import { GRAMMAR_GUIDES, renderGrammarGuide } from './grammar-guide.js';
import { YONSEI_BOOKS } from './yonsei-vocabulary.js';
import { icon } from './icons.js';

export const TITLE = 'Klaire’s Korean';
export const LABELS = {
  home: '首页', words: '单词', phrases: '短语', grammar: '语法', settings: '设置',
  letters: '韩文字母与发音', focus: '我的语法复习重点', stuck: '最近卡住的', trash: '回收站',
  review: '翻卡复习', spelling: '拼写练习', result: '本轮复习',
  'grammar-guide': '语法查阅',
};
const NAV = ['home', 'words', 'phrases', 'grammar', 'settings'];
const clock = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const calendar = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'short' });
const selection = (actual, expected) => actual === expected ? ' selected' : '';
const disabled = enabled => enabled ? '' : ' disabled';
const option = (value, label, selected) => `<option value="${escape(value)}"${selection(value, selected)}>${escape(label)}</option>`;
const sentence = (className, text) => `<p class="${className}" lang="ko">${escape(text)}</p>`;

export function escape(value) {
  return String(value ?? '').replace(/[&<>"']/gu, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
}

export function button(label, { action, page, glyph, kind = '', attrs = '', enabled = true } = {}) {
  const command = action ? `data-action="${action}"` : `data-page="${page}"`;
  return `<button type="button" class="btn ${kind}" ${command} ${attrs}${disabled(enabled)}>${glyph ? icon(glyph) : ''}${escape(label)}</button>`;
}

const back = (label = '返回') => button(label, { action: 'back', glyph: 'back', kind: 'back-button' });
const heading = (title, withBack = false) => `${withBack ? `<div class="page-back">${back()}</div>` : ''}<h1>${escape(title)}</h1>`;

function nav(active) {
  return NAV.map(page => `<button type="button" class="nav-item${active === page ? ' is-current' : ''}"
    data-page="${page}" ${active === page ? 'aria-current="page"' : ''}>${icon(page)}<span>${LABELS[page]}</span></button>`).join('');
}

export function shell(view, active, content, storageIssue) {
  const isHome = view.name === 'home';
  return `<aside class="sidebar">
    <button type="button" data-page="home" class="brand"><img src="./book.svg" width="42" height="42" alt=""><span>${TITLE}</span></button>
    <nav aria-label="电脑导航">${nav(active)}</nav>
    <div class="sidebar-footer"><span class="status-dot"></span>学习记录保存在本机</div>
  </aside>
  <div class="workspace">
    <header class="topbar">
      <button type="button" class="brand mobile-brand" data-page="home"><img src="./book.svg" width="33" height="33" alt=""><span>${TITLE}</span></button>
      <div class="breadcrumb" aria-hidden="true">${TITLE}${icon('chevron')}${escape(LABELS[view.name] ?? (view.module ? LABELS[view.module] : '详情'))}</div>
      <div class="top-right"><time>${calendar.format(new Date())}</time><span class="local-badge" data-cloud-badge>${icon('lock')} 本机模式</span></div>
    </header>
    <main id="main" tabindex="-1" class="${isHome ? 'dashboard' : 'inner-page'}">
      ${storageIssue ? `<p role="alert" class="storage-warning">${escape(storageIssue)}</p>` : ''}
      ${content}
    </main>
  </div>
  <nav class="mobile-nav" aria-label="手机导航">${nav(active)}</nav>`;
}

const REVIEW_MODULES = ['grammar', 'words', 'phrases'];
const MODULE_HINTS = {
  words: '查词、词卡与韩文拼写', phrases: '问候、点餐和出行表达',
  grammar: '语法导图、例句拆解与复习', letters: '元音、辅音和收音点读',
};

function titleFor(entry) {
  return `<span lang="ko">${escape(entry.ko)}</span> <span class="muted">${escape(entry.zh)}</span>`;
}

function dueText(progress) {
  if (!progress) return '新卡';
  return progress.dueAt <= Date.now() ? '已到期' : clock.format(progress.dueAt) + ' 到期';
}

export function home(state) {
  const now = Date.now();
  const counts = stats(state, now);
  const metrics = [
    ['已学习', counts.studied, ' 张', 'words'],
    ['今日完成', counts.reviewedToday, ' 张', 'check'],
    ['今日拼写', counts.spellingToday, ' 次', 'keyboard'],
  ];
  const stuck = recentlyStuck(state);
  const planFor = createPracticePlanner(state, now);
  const plans = REVIEW_MODULES.map(module => [module, planFor({ module, home: true })]);
  const due = plans.some(([, plan]) => plan.due.length);
  return `<section class="review-panel" aria-labelledby="review-title">
    <div class="section-title"><h1 id="review-title">今日学习</h1></div>
    ${due ? '' : `<p class="today-due-status">${counts.studied ? '今天的到期卡已复习完' : '今天暂无到期卡'}</p>`}
    <div class="review-grid">${plans.map(([module, plan]) => `<section class="review-group today-group" aria-label="${LABELS[module]}">
      <h2><span class="review-icon">${icon(module)}</span>${LABELS[module]}</h2>
      ${reviewControls(plan, 'home-practice', { module, label: LABELS[module] })}
    </section>`).join('')}</div>
    <div class="review-support">
      <button type="button" class="support-link" data-page="focus">
        <span class="support-icon">${icon('flag')}</span><span><strong>${LABELS.focus}</strong><small>${escape(state.settings.focus)}</small></span>${icon('chevron')}
      </button>
      <button type="button" class="support-link" data-page="stuck">
        <span class="support-icon">${icon('history')}</span><span><strong>${LABELS.stuck}</strong><small>${stuck.length ? `${stuck.length} 张 · ${escape(stuck[0].entry.ko)}` : '暂无卡片'}</small></span>${icon('chevron')}
      </button>
    </div>
  </section>
  <aside class="sync-home-notice" data-cloud-home hidden><span data-cloud-home-message role="status"></span>
    <button type="button" class="due-link" data-action="cloud-view">查看同步</button></aside>
  <section class="progress-section" aria-labelledby="progress-title">
    <h2 id="progress-title">我的学习进度</h2>
    <dl class="stats-grid">${metrics.map(([label, count, unit, glyph]) => `<div class="stat">
      <span class="stat-icon">${icon(glyph)}</span><div><dt>${label}</dt><dd><strong>${count}</strong><span>${unit}</span></dd></div>
    </div>`).join('')}</dl>
  </section>
  <section class="learning-section" aria-labelledby="learning-title">
    <div class="section-title"><h2 id="learning-title">学习模块</h2></div>
    <div class="module-grid">${['words', 'phrases', 'grammar', 'letters'].map(page => {
      const rows = filterEntries(state, page);
      const cardCount = new Set(rows.map(reviewKey)).size;
      const countLabel = page === 'letters' ? '4 组字母 · 7 种收音' : `${cardCount} 张卡`;
      return `<button type="button" data-page="${page}" class="module-card">
        <span class="module-card-top"><span class="module-icon">${icon(page)}</span>${icon('arrow')}</span>
        <strong>${LABELS[page]}</strong><small>${MODULE_HINTS[page]}</small><span class="module-count">${countLabel}</span>
      </button>`;
    }).join('')}</div>
  </section>`;
}

export function voiceButtons(text, { compact = false, label = '', kind = 'sentence', showBackup = !compact } = {}) {
  if (!text) return '';
  const attrs = `data-speech="${escape(text)}"`;
  const name = escape(label || text);
  const backup = (provider, title, description) => `<button type="button" class="voice-button" data-action="speech-fallback" data-provider="${provider}" ${attrs}
    aria-label="${title}${name}" title="${description}"${showBackup ? '' : ' hidden'}>${title}</button>`;
  return `<span class="voice-actions">
    <button type="button" class="voice-button${compact ? ' icon-only' : ''}" data-action="speak" ${attrs} aria-label="朗读${name}" title="网页内朗读">${icon('sound')}${compact ? '' : '<span>网页内朗读</span>'}</button>
    ${compact ? '' : `<button type="button" class="voice-button" data-action="speak" ${attrs} data-slow="true" aria-label="慢速朗读${name}">慢速</button>`}
    ${kind === 'word' ? backup('dictionary', '韩语词典发音', '在韩汉学习词典查询这条韩文') : ''}
    ${backup('google', 'Google 朗读', '在 Google 翻译打开这条韩文')}
    <span class="speech-feedback" role="status" hidden></span>
  </span>`;
}

function favorite(entry, compact = false) {
  const label = entry.favorite ? '已收藏' : '收藏';
  return `<button type="button" data-action="favorite" data-id="${escape(entry.id)}"
    class="favorite${entry.favorite ? ' is-favorite' : ''}${compact ? ' icon-only' : ' btn'}" aria-label="${label}" aria-pressed="${entry.favorite}" title="${label}">${icon('star')}${compact ? '' : label}</button>`;
}

function reviewControls(plan, action, { module = '', category = '', label = '', reviewOnly = false } = {}) {
  const control = (mode, title, kind) => {
    const text = `${title} · ${plan[mode].length} 张`;
    const attrs = `data-mode="${mode}" data-module="${escape(module)}" data-category="${escape(category)}"` +
      (label ? ` aria-label="${escape(label)}：${text}"` : '');
    if (action === 'home-practice' && mode === 'new') {
      return `<button type="button" class="btn primary today-new" data-action="${action}" ${attrs}${disabled(plan.new.length)}>
        <span>${title}</span><span class="today-divider" aria-hidden="true"> · </span><span>${plan.new.length} 张</span>
      </button>`;
    }
    return button(text, { action, kind, attrs, enabled: plan[mode].length });
  };
  const review = !plan.due.length && plan.early.length
    ? control('early', '提前复习', 'review-early')
    : control('due', '复习', '');
  return `<div class="button-row review-controls">
    ${reviewOnly ? '' : control('new', '学习新卡', 'primary')}${review}
  </div>${!reviewOnly && plan.newReason ? `<small class="new-card-reason">${plan.newReason}</small>` : ''}`;
}

const statuses = { new: '新卡', due: '待复习', learned: '已学习' };
export function practiceScope(filters, group) {
  return [group || filters.category || YONSEI_BOOKS[filters.book], filters.level, filters.query?.trim() && `搜索「${filters.query.trim()}」`,
    statuses[filters.status], filters.favorite && '只看收藏'].filter(Boolean).join(' · ');
}

function libraryReviewControls(plan, module, hasEntries, filters) {
  const scope = practiceScope(filters);
  return `${scope ? `<p class="practice-scope">练习范围：${escape(scope)}</p>` : ''}
    ${reviewControls(plan, 'library-practice', { module })}
    ${module === 'words' ? button('拼写练习', { action: 'spelling', glyph: 'keyboard', enabled: hasEntries }) : ''}`;
}

function groupByCategory(entries) {
  const groups = new Map();
  for (const entry of entries) {
    if (!groups.has(entry.category)) groups.set(entry.category, []);
    groups.get(entry.category).push(entry);
  }
  return groups;
}

function catalogRow(entry, grammar) {
  const level = grammar ? GRAMMAR_DETAILS[entry.id]?.level : '';
  return `<li class="catalog-row">
    <button type="button" class="catalog-main" data-action="detail" data-id="${entry.id}">
      <span class="catalog-text"><strong lang="ko">${escape(entry.ko)}</strong><span>${entry.pos ? `<span class="pos">${escape(entry.pos)}</span> ` : ''}${escape(entry.zh)}</span></span>
      ${level ? `<span class="grammar-level">${level}</span>` : ''}${icon('chevron')}
    </button>
    <span class="row-actions">${grammar ? '' : voiceButtons(entry.ko, { compact: true, kind: entry.module === 'words' ? 'word' : 'sentence' })}${favorite(entry, true)}</span>
  </li>`;
}

function libraryResults(planFor, module, entries, filters, matching) {
  if (!entries.length) return '<p class="empty card">没有找到词卡。可以调整搜索词或筛选条件。</p>';
  const groups = groupByCategory(entries);
  const grammar = module === 'grammar';
  const preferred = grammar && !filters.query?.trim() ? GRAMMAR_TOPICS : [];
  const extras = [...groups.keys()].filter(name => !preferred.some(topic => topic.name === name));
  const topics = [...preferred, ...extras.map((name, index) => ({ id: 'extra-' + index, name }))];
  return topics.map(topic => {
    const rows = groups.get(topic.name);
    if (!rows?.length) return '';
    const open = filters.groups?.get(topic.name) ?? matching;
    const id = 'category-rows-' + topic.id;
    const plan = open ? planFor({ module, ids: rows.map(entry => entry.id) }) : null;
    return `<section class="catalog-group grammar-catalog-group card">
      <h2><button type="button" class="grammar-group-toggle" data-action="catalog-group" data-category="${escape(topic.name)}"
        aria-expanded="${open}" aria-controls="${id}"><strong>${escape(topic.name)}</strong><span>${rows.length} 张</span>${icon('chevron')}</button></h2>
      <div id="${id}"${open ? '' : ' hidden'}>${plan ? `
        <div class="category-practice"><p class="practice-scope">练习范围：${escape(practiceScope(filters, topic.name))}</p>
          ${reviewControls(plan, 'group-practice', { module, category: topic.name, label: topic.name })}</div>
        <ul>${rows.map(entry => catalogRow(entry, grammar)).join('')}</ul>` : ''}
      </div>
    </section>`;
  }).join('');
}

export function libraryContent(state, module, filters) {
  const now = Date.now();
  const entries = filterEntries(state, module, filters, now);
  const planFor = createPracticePlanner(state, now);
  const plan = planFor({ module, ids: entries.map(entry => entry.id) });
  const matching = Boolean(practiceScope({ ...filters, book: '' }));
  return { count: entries.length, matching, controls: libraryReviewControls(plan, module, entries.length, filters),
    results: libraryResults(planFor, module, entries, filters, matching) };
}

function librarySummary(content) {
  return `<div class="library-summary"><p id="library-count" class="result-count" role="status">${content.count} 条</p>
    <button class="library-reset" type="button" data-action="clear-library-filters"${content.matching ? '' : ' hidden'}>清除筛选</button></div>`;
}

function searchField(query, label = '搜索韩文、中文或例句') {
  return `<label class="search-field">${icon('search')}<span class="sr-only">${label}</span><input type="search" data-filter="query" placeholder="${label}" value="${escape(query)}" autocomplete="off"></label>`;
}

function categoryField(categories, selected, isBookScope = false) {
  const label = isBookScope ? '课次' : '分类';
  return `<label class="select-field"><span class="sr-only">${label}</span><select data-filter="category">${option('', '全部' + label, selected)}${categories.map(value => option(value, isBookScope ? value.split(' · ').slice(1).join(' · ') : value, selected)).join('')}</select></label>`;
}

function commonFilters(filters) {
  return `<label class="select-field"><span class="sr-only">学习状态</span><select data-filter="status">${[['', '学习状态'], ['new', '新卡'], ['due', '待复习'], ['learned', '已学习']].map(([value, label]) => option(value, label, filters.status)).join('')}</select></label>
    <label class="check-field"><input type="checkbox" data-filter="favorite"${filters.favorite ? ' checked' : ''}>只看收藏</label>`;
}

export function grammarFilterCount(filters) {
  const count = ['level', 'category', 'status', 'favorite'].filter(key => filters[key]).length;
  return count ? ' · ' + count : '';
}

function grammarLibrary(filters, content, all) {
  const open = !!filters.visible;
  const categories = [...new Set([...GRAMMAR_TOPICS.map(topic => topic.name), ...all.map(entry => entry.category)])];
  return `<div class="grammar-heading"><h1>语法</h1><span class="grammar-level">${all.length} 张卡</span></div>
    <section class="grammar-reference" aria-label="语法查阅">
      <button type="button" class="reference-link grammar-reference-main" data-page="grammar-guide" data-guide="map">
        <span class="module-icon">${icon('grammar')}</span><span><strong>语法导图</strong><small>按主题查看语法知识点</small></span>${icon('chevron')}
      </button>
      <div class="grammar-shortcuts">${GRAMMAR_GUIDES.slice(1).map(([id, title]) => button(title, {
        page: 'grammar-guide', attrs: `data-guide="${id}"`,
      })).join('')}</div>
    </section>
    <section class="library-tools grammar-library-tools" aria-labelledby="grammar-catalog-heading">
      <h2 id="grammar-catalog-heading">语法目录</h2>
      <div class="filters grammar-search">${searchField(filters.query, '搜索句型、中文或例句')}
        <button type="button" class="btn" data-action="grammar-filters" aria-expanded="${open}" aria-controls="grammar-filter-fields">
          ${icon('settings')}<span>筛选<span id="grammar-filter-count">${grammarFilterCount(filters)}</span></span>
        </button>
      </div>
      <div id="grammar-filter-fields" class="filters"${open ? '' : ' hidden'}>
        <label class="select-field"><span class="sr-only">难度</span><select data-filter="level">${option('', '全部难度', filters.level)}${GRAMMAR_LEVELS.map(level => option(level, level, filters.level)).join('')}</select></label>
        ${categoryField(categories, filters.category)}${commonFilters(filters)}
      </div>
      <div class="library-practice" id="library-review-controls">${content.controls}</div>
    </section>
    ${librarySummary(content)}
    <div id="library-results" class="catalog">${content.results}</div>`;
}

export function library(state, module, filters) {
  const content = libraryContent(state, module, filters);
  const all = filterEntries(state, module, { book: filters.book });
  if (module === 'grammar') return grammarLibrary(filters, content, all);
  const books = module === 'words' ? `<div class="button-row" role="group" aria-label="词汇册">${[['', '全部词汇'], ...Object.entries(YONSEI_BOOKS)].map(([value, label]) => {
    const active = value === (filters.book ?? '');
    return button(label, { action: 'word-book', kind: active ? 'primary' : '', attrs: `data-filter="book" value="${value}" aria-pressed="${active}"` });
  }).join('')}</div>` : '';
  const categories = [...new Set(all.map(entry => entry.category))];
  return `${heading(LABELS[module])}
  <section class="library-tools" aria-label="${LABELS[module]}操作">
    ${searchField(filters.query)}
    ${books}
    <div class="filters">
      ${categoryField(categories, filters.category, Boolean(filters.book))}${commonFilters(filters)}
    </div>
    <div class="library-practice" id="library-review-controls">${content.controls}</div>
    ${module === 'words' ? `<details class="word-tools">
      <summary>单词工具</summary><div class="button-row">
        ${button('添加单词', { action: 'add', glyph: 'plus' })}${button('批量导入', { action: 'import', glyph: 'upload' })}
        ${button(LABELS.letters, { page: 'letters', glyph: 'letters' })}
      </div></details>` : ''}
  </section>
  ${librarySummary(content)}
  <div id="library-results" class="catalog">${content.results}</div>`;
}

export function grammarGuide(state, view) {
  const title = GRAMMAR_GUIDES.find(([id]) => id === view.guide)?.[1] ?? GRAMMAR_GUIDES[0][1];
  return heading(title, true) + renderGrammarGuide(filterEntries(state, 'grammar'), view, { escape, voiceButtons });
}

export function detail(state, entry, keepNotesOpen = false) {
  const pos = entry.pos ? `<span class="pos">${escape(entry.pos)}</span>` : '';
  const level = GRAMMAR_DETAILS[entry.id]?.level;
  return `<div class="page-back">${back()}</div>
    <article class="card entry-detail">
      <header class="entry-header">
        <div><span class="entry-category">${escape(entry.category)}${level ? ` <span class="grammar-level">${level}</span>` : ''}</span><h1 lang="ko">${escape(entry.ko)}</h1>
          <p class="entry-translation">${pos}${escape(entry.zh)}</p></div>
        <div class="button-row">${favorite(entry)}${entry.id.startsWith('ko-user-') ? button('编辑单词', { action: 'edit', attrs: `data-id="${entry.id}"` }) : ''}</div>
      </header>
      ${entry.module !== 'grammar' ? voiceButtons(entry.ko, { kind: entry.module === 'words' ? 'word' : 'sentence' }) : ''}
      <p class="entry-status">${dueText(reviewProgress(state, entry))}</p>
      ${answerDetails(entry)}
      <div class="entry-folds">
        <details><summary>资料来源</summary><p>${entry.sourceUrl
          ? `<a href="${escape(entry.sourceUrl)}" target="_blank" rel="noreferrer">${escape(entry.source || entry.sourceUrl)}</a>` : escape(entry.source || '未填写')}</p></details>
        <details${keepNotesOpen ? ' open' : ''}><summary>个人备注</summary>
          <p class="pre-line">${escape(entry.notes || '还没有备注。')}</p>
          ${button('编辑备注', { action: 'note', attrs: `data-id="${entry.id}"`, kind: 'small' })}</details>
      </div>
      ${entry.id.startsWith('ko-user-') ? button('移到回收站', { action: 'remove', attrs: `data-id="${entry.id}"`, kind: 'back-button' }) : ''}
    </article>`;
}

function answerDetails(entry, compact = false) {
  const grammar = GRAMMAR_DETAILS[entry.id];
  const withoutPunctuation = value => value.replace(/[.?!。！？]+$/u, '');
  const splitMatches = grammar && withoutPunctuation(grammar.parts.map(([part]) => part).join(' ')) === withoutPunctuation(entry.example);
  return `${entry.explanation ? `<section class="example"><h2>用法</h2><p class="pre-line">${escape(entry.explanation)}</p></section>` : ''}
    ${grammar && !compact ? `<section class="example grammar-pattern"><h2>句型结构</h2><p>${escape(grammar.pattern)}</p></section>` : ''}
    ${entry.example ? `<section class="example ${splitMatches && !compact ? 'grammar-breakdown' : ''}"><h2>${splitMatches && !compact ? '例句拆解' : '例句'}</h2>
      ${sentence('example-ko', entry.example)}
      ${entry.exampleZh ? `<p>${escape(entry.exampleZh)}</p>` : ''}${voiceButtons(entry.example, { label: '例句' })}
      ${splitMatches && !compact ? `<dl>${grammar.parts.map(([part, role]) => `<div><dt lang="ko">${escape(part)}</dt><dd>${escape(role)}</dd></div>`).join('')}</dl>` : ''}
    </section>` : ''}
    ${grammar && !compact ? `<section class="example grammar-tip"><h2>易错点与对比</h2><p>${escape(grammar.tip)}</p></section>` : ''}
    ${entry.related.length ? `<details class="example related-words"><summary>相关词 · ${entry.related.length}</summary>
      <ul class="related">${entry.related.map(text => `<li><span lang="ko">${escape(text)}</span>${voiceButtons(text, { kind: 'word' })}</li>`).join('')}</ul></details>` : ''}`;
}

export function letters() {
  const sample = (name, context) => `<div class="letter-sample"><span lang="ko">${escape(name)}</span>${voiceButtons(name, { label: context, showBackup: false })}</div>`;
  return `${heading(LABELS.letters, true)}
    ${LETTER_GROUPS.map(({ title, note, letters: rows }) => `<section class="card letter-section">
      <h2>${title}</h2><p>${note}</p><div class="letter-grid">
        ${rows.map(([char, name, example]) => `<div class="letter-card"><strong lang="ko">${char}</strong>
          ${sample(name, name)}${example ? sample(example, example) : ''}</div>`).join('')}
      </div>
    </section>`).join('')}
    <section class="card letter-section"><h2>七种收音</h2>
      <p>收音写在音节下方。听整个音节，留意最后的声音。</p>
      <div class="letter-grid">${CODA_EXAMPLES.map(([char, example]) => `<div class="letter-card"><strong lang="ko">${char}</strong>${sample(example, example)}</div>`).join('')}</div>
    </section>
    <p class="source-line">字母与收音参考 <a href="${SOURCES.sejong.url}" target="_blank" rel="noreferrer">${SOURCES.sejong.label}</a>。</p>`;
}

export function focus(state) {
  const entries = filterEntries(state, 'grammar');
  const groups = groupByCategory(entries);
  const selected = groups.get(state.settings.focus) ?? [];
  const plan = practicePlan(state, { module: 'grammar', ids: selected.map(entry => entry.id) });
  return `${heading(LABELS.focus, true)}<div class="focus-layout">
    <div class="focus-topics" aria-label="语法重点">${[...groups].map(([category, rows]) => `<button type="button"
      class="focus-topic ${category === state.settings.focus ? 'is-current' : ''}" data-action="choose-focus"
      data-category="${escape(category)}" aria-pressed="${category === state.settings.focus}">${escape(category)} <span>${rows.length} 张</span></button>`).join('')}</div>
    <section class="card focus-card"><div class="section-title"><h2>${escape(state.settings.focus)}</h2></div>
      ${reviewControls(plan, 'focus-practice', { module: 'grammar' })}
      <ul class="plain-list">${selected.map(entry => `<li><button type="button" data-action="detail" data-id="${entry.id}">${titleFor(entry)}${icon('chevron')}</button></li>`).join('')}</ul>
    </section>
  </div>`;
}

export function stuck(state) {
  const rows = recentlyStuck(state);
  const plan = practicePlan(state, { ids: rows.map(row => row.entry.id) });
  return `${heading(LABELS.stuck, true)}<section class="card focus-card">
    <div class="section-title"><h2>上次忘了或有点模糊</h2>${reviewControls(plan, 'stuck-practice', { reviewOnly: true })}</div>
    ${rows.length ? `<ul class="plain-list">${rows.map(({ entry, rating }) => `<li><button type="button" data-action="detail" data-id="${entry.id}">
      <span>${titleFor(entry)}</span><small>${RATINGS[rating]} · ${dueText(reviewProgress(state, entry))}</small>${icon('chevron')}</button></li>`).join('')}</ul>` : '<p class="muted">暂无卡片。</p>'}
  </section>`;
}

export function review(entry, practice) {
  const fresh = practice.mode === 'new';
  const title = fresh ? '学习新卡' : practice.mode === 'early' ? '提前复习' : LABELS.review;
  const inverse = practice.direction === 'zh-ko';
  const grammar = entry.module === 'grammar';
  const kind = entry.module === 'words' ? 'word' : 'sentence';
  const question = grammar ? entry.prompt : inverse ? entry.zh : entry.ko;
  const language = grammar || inverse ? 'zh-CN' : 'ko';
  return `<div class="practice">
    <div class="practice-top">${back(fresh ? '退出学习' : '退出复习')}<span class="muted">${practice.index + 1} / ${practice.ids.length}</span></div>
    <div class="practice-heading"><h1>${title}</h1>
      ${grammar || fresh ? '' : button(inverse ? '中文 → 韩文' : '韩文 → 中文', { action: 'direction', kind: 'small' })}</div>
    ${scopeLine(practice.scope)}
    <article class="card flashcard">
      <p class="entry-category">${escape(entry.category)}</p>
      <h2 class="flash-prompt" lang="${fresh ? 'ko' : language}">${escape(fresh ? entry.ko : question)}</h2>
      ${!grammar && (fresh || !inverse) ? voiceButtons(entry.ko, { kind }) : ''}
      ${fresh ? `<div class="flash-answer"><h3>${escape(entry.zh)}</h3>${answerDetails(entry, true)}</div>` : ''}
      ${!fresh && !practice.revealed ? `<div class="reveal-row">${button('查看答案', { action: 'reveal', kind: 'primary' })}</div>` : `
        ${fresh ? '' : `<div class="flash-answer"><h3 lang="${grammar || inverse ? 'ko' : 'zh-CN'}">${escape(grammar || inverse ? entry.ko : entry.zh)}</h3>
          ${grammar ? `<p>${escape(entry.zh)}</p>` : inverse ? voiceButtons(entry.ko, { kind }) : ''}
          ${answerDetails(entry)}</div>`}
        <div class="ratings" aria-label="记忆评价">${Object.entries(RATINGS).map(([rating, label]) =>
          button(label, { action: 'rate', kind: `rating-${rating}`, attrs: `data-rating="${rating}"` })).join('')}</div>`}
    </article>
  </div>`;
}

const scopeLine = scope => scope ? `<p class="practice-scope practice-context">练习范围：${escape(scope)}</p>` : '';

export function spelling(entry, practice) {
  const outcome = practice.outcome;
  return `<div class="practice">
    <div class="practice-top">${back('退出拼写')}<span class="muted">${practice.index + 1} / ${practice.ids.length}</span></div>
    <h1>${LABELS.spelling}</h1>${scopeLine(practice.scope)}
    <section class="card flashcard spelling-card">
      <p class="entry-category">写出对应的韩文</p>
      <h2 class="flash-prompt">${escape(entry.zh)}</h2>
      ${outcome ? `<div class="spelling-outcome" role="status"><strong>${outcome.correct ? '拼写正确' : '正确写法'}</strong>
        <span lang="ko">${escape(entry.ko)}</span>${voiceButtons(entry.ko, { kind: 'word' })}
        ${!outcome.correct ? `<p>你的答案 <span lang="ko">${escape(outcome.value)}</span></p>` : ''}</div>
        <div class="reveal-row">${button(practice.index + 1 === practice.ids.length ? '完成拼写' : '下一题', { action: 'next-spelling', kind: 'primary' })}</div>`
        : `<form id="spelling-form" class="spelling-form">
          <label class="sr-only" for="spelling-input">韩文拼写</label>
          <input id="spelling-input" name="answer" lang="ko" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="250" required placeholder="输入韩文">
          <button type="submit" class="btn primary">检查拼写</button>
          <p class="form-error" role="alert" hidden></p>
        </form>`}
    </section>
  </div>`;
}

export function results(state, practice) {
  const spellingMode = practice.type === 'spelling';
  const title = spellingMode ? '本轮拼写' : practice.mode === 'new' ? '本轮新卡' : LABELS.result;
  const groups = spellingMode
    ? [['拼写正确', practice.completed.filter(row => row.correct)], ['待加强', practice.completed.filter(row => !row.correct)]]
    : Object.entries(RATINGS).reverse().map(([rating, label]) => [label, practice.completed.filter(row => row.rating === rating)]);
  return `<div class="practice">${heading(title, true)}${scopeLine(practice.scope)}
    <section class="card focus-card"><h2>已完成 ${practice.completed.length} 张</h2>
    ${groups.filter(([, rows]) => rows.length).map(([label, rows]) => `<div class="review-result-group"><h3>${label} · ${rows.length} 张</h3>
      <ul class="plain-list">${rows.map(row => {
        const entry = state.entries.find(item => item.id === row.id);
        if (!entry || entry.deletedAt) return '<li>这张卡已移除。</li>';
        return `<li><button type="button" data-action="detail" data-id="${entry.id}"><span>${titleFor(entry)}</span>${spellingMode ? '' :
          `<small>${dueText(reviewProgress(state, entry))}</small>`}${icon('chevron')}</button></li>`;
      }).join('')}</ul></div>`).join('')}
    <div class="reveal-row">${button('返回原页', { action: 'back', kind: 'primary' })}</div></section>
  </div>`;
}

export function settings(state, hasRecovery, nativeVoice, accountSection) {
  const newOptions = NEW_CARD_OPTIONS.map(n => option(String(n), n === 'unlimited' ? '无限制' : `${n} 张`, String(state.settings.newPerDay))).join('');
  return `${heading(LABELS.settings)}
  ${accountSection}
  <section class="card settings-card"><h2>学习偏好</h2>
    <div class="setting-row"><div><label for="quota">每日新卡</label><p>单词、短语和语法各有同样的每日额度。</p></div><select id="quota" data-setting="newPerDay">${newOptions}</select></div>
    <div class="setting-row"><label for="direction">翻卡方向</label><select id="direction" data-setting="direction">${option('ko-zh', '韩文 → 中文', state.settings.direction)}${option('zh-ko', '中文 → 韩文', state.settings.direction)}</select></div>
  </section>
  <section class="card settings-card"><h2>备份与恢复</h2>
    <p>完整备份包含自建词、收藏、备注、学习历史和设置。换设备时可用这份文件恢复。</p>
    <div class="button-row">${button('下载完整备份', { action: 'backup', glyph: 'download', kind: 'primary' })}${button('从备份恢复', { action: 'choose-backup', glyph: 'upload' })}
      ${hasRecovery ? button('下载上次恢复前的副本', { action: 'previous-backup', glyph: 'download' }) : ''}</div>
  </section>
  <section class="card settings-card"><h2>韩语朗读</h2>
    <p>网页内朗读优先播放随网页提供的音频。没有预录音频时使用设备上的本机韩语语音。点韩语词典发音或 Google 朗读时，才会把选中的词或例句发送到对应服务。</p>
    <p id="voice-state" role="status">${nativeVoice ? '已发现本机韩语语音。' : '目前未发现本机韩语语音。'}</p>
    ${voiceButtons('안녕하세요.', { label: '韩语示范' })}
  </section>
  ${state.entries.some(entry => entry.deletedAt) ? `<section class="card settings-card"><h2>回收站</h2>${button('查看已移除的单词', { page: 'trash' })}</section>` : ''}`;
}

export function trash(state) {
  const rows = state.entries.filter(entry => entry.deletedAt);
  return `${heading(LABELS.trash, true)}<section class="card focus-card">${rows.length ? `<ul class="plain-list">
    ${rows.map(entry => `<li class="trash-row"><span>${titleFor(entry)}</span>${button('恢复', { action: 'undo-remove', attrs: `data-id="${entry.id}"` })}</li>`).join('')}
    </ul>` : '<p class="muted">回收站为空。</p>'}</section>`;
}
