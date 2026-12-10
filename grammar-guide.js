import { GRAMMAR_DETAILS, GRAMMAR_TOPICS } from './grammar-curriculum.js';
import { icon } from './icons.js';

export const GRAMMAR_GUIDES = [
  ['map', '语法导图'],
  ['timeline', '时态与状态'],
  ['particles', '助词对照'],
  ['conjugation', '动词变形'],
];

const timePoints = [
  ['034', '过去', '过去发生', '어제', '用 -았/었어요 描述已经发生的动作。'],
  ['006', '现在', '现在或日常', '오늘 · 매일', '日常礼貌陈述可用 -아/어요。它也常用于说习惯或现在的状态。'],
  ['035', '将来', '将来打算', '내일', '用 -(으)ㄹ 거예요 说明打算，也可以做预测。'],
];

const actionPoints = [
  ['036', '现在', '动作进行中', '지금', '用 -고 있어요 把焦点放在动作进行的过程。'],
  ['038', '现在', '动作后的状态', '앉아 있다', '用 -아/어 있어요 说明动作之后仍然保持的状态。'],
  ['037', '过去', '曾经的经历', '예전에', '用 -(으)ㄴ 적이 있어요 把曾经有过的经历和现在联系起来。'],
];

const particles = [
  ['话题与主语', '한국어는 재미있어요. · 친구가 와요.', ['001', '002']],
  ['动作对象', '책을 읽어요.', ['003']],
  ['去向与动作地点', '학교에 가요. · 학교에서 공부해요.', ['004']],
  ['给谁或向谁', '선생님께 질문해요.', ['013']],
  ['交通方式与路线', '지하철로 가요. · 집에서 역까지 걸어요.', ['014', '016']],
  ['重复、添加与限定', '토요일마다 · 저도 · 주말에만', ['019', '010', '011']],
  ['比较与所属', '버스보다 · 동생의 책', ['017', '018']],
];

const conjugations = [
  ['먹다', '먹어요', '먹었어요', '006'],
  ['오다', '와요', '왔어요', '076'],
  ['춥다', '추워요', '추운 날', '069'],
  ['듣다', '들어요', '듣고', '070'],
  ['모르다', '몰라요', '모르고', '071'],
  ['짓다', '지어요', '짓고', '072'],
  ['쓰다', '써요', '썼어요', '073'],
  ['살다', '살아요', '삽니다', '074'],
  ['파랗다', '파래요', '파란 하늘', '075'],
];

const grammarId = key => 'ko-grammar-' + key;

function cardLink(entry, escape, style = '') {
  if (!entry) return '';
  return `<button type="button" class="${style}" data-action="detail" data-id="${escape(entry.id)}">
    <span lang="ko">${escape(entry.ko)}</span>${icon('chevron')}</button>`;
}

function overview(entries, view, escape) {
  const topic = GRAMMAR_TOPICS.find(branch => branch.id === view.topic) ?? GRAMMAR_TOPICS[0];
  const cards = entries.filter(card => card.category === topic.name);
  return `<div class="grammar-map">
    <section class="card grammar-tree" aria-label="韩语语法分支">
      <h2>韩语语法</h2>
      <div class="grammar-branches">${GRAMMAR_TOPICS.map(branch => `<button type="button" data-action="guide-topic" data-topic="${branch.id}"
        aria-pressed="${branch.id === topic.id}">${branch.name}${icon('chevron')}</button>`).join('')}</div>
    </section>
    <section class="card grammar-guide-panel" aria-labelledby="grammar-topic-title">
      <div class="section-title"><h2 id="grammar-topic-title">${topic.name}</h2><span class="muted">${cards.length} 张</span></div>
      <p class="grammar-branch-hint">${topic.hint}</p>
      ${cards.length ? `<ul class="plain-list grammar-map-cards">${cards.map(card => `<li>
        <button type="button" data-action="detail" data-id="${escape(card.id)}">
          <span class="guide-card-name"><strong lang="ko">${escape(card.ko)}</strong><span>${escape(card.zh)}</span></span>
          <span class="grammar-level">${escape(GRAMMAR_DETAILS[card.id]?.level)}</span>${icon('chevron')}
        </button></li>`).join('')}</ul>` : '<p class="muted">这个主题暂无可查看的卡片。</p>'}
    </section></div>`;
}

function timeline(byId, view, escape, voiceButtons) {
  const choices = [...timePoints, ...actionPoints];
  const selected = choices.find(([id]) => id === view.item) ?? timePoints[1];
  const [id, time, title, clue, summary] = selected;
  const current = byId.get(grammarId(id));
  const timeButton = ([key, label, name]) => `<button type="button" class="time-option" data-action="guide-time" data-item="${key}"
    aria-pressed="${id === key}"><span>${label}</span><strong>${name}</strong></button>`;
  return `<section class="card grammar-guide-panel">
    <h2>先看时间</h2>
    <div class="time-axis" role="group" aria-label="过去、现在和将来">${timePoints.map(timeButton).join('')}</div>
    <h3>再看动作处于什么状态</h3>
    <div class="time-choices" role="group" aria-label="动作过程、结果与经历">${actionPoints.map(([key, , name]) =>
      `<button type="button" class="btn" data-action="guide-time" data-item="${key}" aria-pressed="${id === key}">${name}</button>`).join('')}</div>
  </section>
  <section class="card grammar-guide-panel time-example" aria-label="${title}">
    <div class="section-title"><h2>${title}</h2><span class="grammar-level">${time}</span></div>
    <p>${summary}</p>
    <div class="grammar-time-clue"><strong>常见线索</strong><span lang="ko">${clue}</span></div>
    ${current ? `<div class="example time-sample">
      <p class="example-ko" lang="ko">${escape(current.example)}</p><p>${escape(current.exampleZh)}</p>
      ${voiceButtons(current.example, { label: '例句' })}
    </div>${cardLink(current, escape, 'btn grammar-guide-link')}` : ''}
  </section>`;
}

function particleTable(byId, escape) {
  return `<section class="card grammar-guide-panel">
    <h2>按句子成分选助词</h2>
    <table class="grammar-table particles-table">
      <thead><tr><th scope="col">要表达的意思</th><th scope="col">韩文示例</th><th scope="col">语法卡</th></tr></thead>
      <tbody>${particles.map(([label, example, ids]) => `<tr><th scope="row">${label}</th>
        <td lang="ko">${example}</td><td>${ids.map(id => cardLink(byId.get(grammarId(id)), escape, 'guide-table-link')).join('')}</td></tr>`).join('')}</tbody>
    </table>
  </section>`;
}

function conjugationTable(byId, escape) {
  return `<section class="card grammar-guide-panel">
    <h2>从词典形看词尾变化</h2>
    <table class="grammar-table conjugation-table">
      <thead><tr><th scope="col">词典形</th><th scope="col">日常礼貌</th><th scope="col">其他形式</th><th scope="col">语法卡</th></tr></thead>
      <tbody>${conjugations.map(([stem, polite, other, id]) => `<tr><th scope="row" lang="ko">${stem}</th>
        <td lang="ko">${polite}</td><td lang="ko">${other}</td><td>${cardLink(byId.get(grammarId(id)), escape, 'guide-table-link')}</td></tr>`).join('')}</tbody>
    </table>
  </section>`;
}

export function renderGrammarGuide(entries, view, { escape, voiceButtons }) {
  const byId = new Map(entries.map(entry => [entry.id, entry]));
  const content = {
    map: () => overview(entries, view, escape),
    timeline: () => timeline(byId, view, escape, voiceButtons),
    particles: () => particleTable(byId, escape),
    conjugation: () => conjugationTable(byId, escape),
  };
  const active = Object.hasOwn(content, view.guide) ? view.guide : 'map';
  return `<div class="grammar-guide-switch" role="group" aria-label="语法查阅方式">${GRAMMAR_GUIDES.map(([id, name]) =>
    `<button type="button" class="btn" data-action="guide-view" data-guide="${id}" aria-pressed="${active === id}">${name}</button>`).join('')}
    </div>${content[active]()}`;
}
