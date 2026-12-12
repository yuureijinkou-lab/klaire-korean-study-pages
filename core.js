import { SEED_ENTRIES } from './data.js';
import { GRAMMAR_DETAILS, GRAMMAR_LEVELS } from './grammar-curriculum.js';

export const APP_ID = 'korean-study-notebook';
export const SCHEMA_VERSION = 1;
export const MODULES = ['words', 'phrases', 'grammar'];
export const RATINGS = { forgot: '忘了', vague: '有点模糊', remembered: '记住了' };
export const NEW_CARD_OPTIONS = [5, 10, 20, 30, 'unlimited'];
export const DEFAULT_SETTINGS = { newPerDay: 10, direction: 'ko-zh', focus: '助词' };
const GRAMMAR_CATEGORIES = new Set(SEED_ENTRIES.filter(entry => entry.module === 'grammar').map(entry => entry.category));
const DAY = 86400000;
const INTERVALS = [1, 3, 7, 14, 30];
const MAX_ENTRIES = 20000;
const ID = /^ko-(?:word-\d+|phrase-\d+|grammar-\d+|user-[a-z0-9-]{1,72})$/;
const seedsById = new Map(SEED_ENTRIES.map(entry => [entry.id, entry]));

const tidy = value => value.normalize('NFC').trim();
const fold = value => tidy(value).toLowerCase().replace(/\s+/gu, ' ');
const samePrompt = (a, b) => fold(a.ko) === fold(b.ko) && fold(a.zh) === fold(b.zh);
const plainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const timeStamp = value => Number.isSafeInteger(value) && value >= 0 && value <= 8.64e15;
const activeEntries = state => state.entries.filter(entry => !entry.deletedAt);
const hasHangul = value => /\p{Script=Hangul}/u.test(value);

export function normalizeEntry(input) {
  if (!plainObject(input) || !ID.test(input.id) || !MODULES.includes(input.module)) {
    throw new Error('词条编号或类别无效。');
  }
  const seed = seedsById.get(input.id);
  if (seed ? input.module !== seed.module : !input.id.startsWith('ko-user-') || input.module !== 'words') {
    throw new Error('词条编号与类别不匹配。');
  }
  const keys = ['ko', 'zh', 'category', 'pos', 'example', 'exampleZh', 'prompt', 'explanation', 'source', 'sourceUrl', 'notes'];
  const fields = {};
  for (const key of keys) {
    const value = input[key] ?? '';
    if (typeof value !== 'string' || value.length > 8000) throw new Error('词条内容格式无效或过长。');
    fields[key] = tidy(value);
  }
  if (!fields.ko || !hasHangul(fields.ko) || !fields.zh) throw new Error('请输入韩文和中文释义。');
  if (fields.example && !hasHangul(fields.example)) throw new Error('例句请输入韩文。');
  if (input.module === 'grammar' && (!fields.prompt || !fields.explanation)) throw new Error('语法卡缺少问题或讲解。');
  if (fields.sourceUrl && !/^https:\/\//iu.test(fields.sourceUrl)) fields.sourceUrl = '';
  const related = input.related ?? [];
  if (!Array.isArray(related) || related.length > 5 || related.some(value => typeof value !== 'string' || value.length > 120)) {
    throw new Error('每条最多填写 5 个相关词，每个最多 120 字。');
  }
  const deletedAt = input.deletedAt ?? 0;
  if (!timeStamp(deletedAt)) throw new Error('删除时间无效。');
  return {
    id: input.id, module: input.module, ...fields, category: fields.category || '未分类',
    related: [...new Set(related.map(tidy).filter(Boolean))],
    favorite: input.favorite === true, deletedAt,
  };
}

export function createState() {
  return {
    schemaVersion: SCHEMA_VERSION, entries: SEED_ENTRIES.map(normalizeEntry), progress: {},
    activities: [], settings: { ...DEFAULT_SETTINGS },
  };
}

export function reviewKey(entry) {
  const seed = seedsById.get(entry.id);
  return seed?.reviewGroup && samePrompt(seed, entry) ? seed.reviewGroup : entry.id;
}

export function reviewProgress(state, entry) {
  return state.progress[reviewKey(entry)];
}

function localDay(at) {
  const date = new Date(at);
  return [date.getFullYear(), date.getMonth(), date.getDate()].join('-');
}

export function recordReview(state, id, rating, now = Date.now()) {
  const entry = state.entries.find(card => card.id === id && !card.deletedAt);
  if (!entry || !Object.hasOwn(RATINGS, rating)) throw new Error('这张卡无法保存复习记录。');
  const key = reviewKey(entry);
  const previous = state.progress[key];
  let stage = previous?.stage ?? -1;
  if (rating === 'forgot') stage = -1;
  if (rating === 'remembered') stage = Math.min(stage + 1, INTERVALS.length - 1);
  const interval = rating === 'forgot' ? 600000 : rating === 'vague' ? DAY : INTERVALS[stage] * DAY;
  state.progress[key] = {
    stage, dueAt: now + interval, lastReviewedAt: now,
    reviewCount: (previous?.reviewCount ?? 0) + 1,
    lapses: (previous?.lapses ?? 0) + Number(rating === 'forgot'),
  };
  state.activities.push({ itemId: id, key, type: 'review', at: now, rating, isNew: !previous });
  if (entry.module === 'grammar' && GRAMMAR_CATEGORIES.has(entry.category)) state.settings.focus = entry.category;
}

export function checkSpelling(input, answer) {
  return tidy(input) === tidy(answer);
}

export function recordSpelling(state, id, correct, now = Date.now()) {
  if (!state.entries.some(entry => entry.id === id && entry.module === 'words' && !entry.deletedAt)) {
    throw new Error('这张词卡无法保存拼写记录。');
  }
  state.activities.push({ itemId: id, type: 'spelling', at: now, correct: !!correct });
}

export function filterEntries(state, module, filters = {}, now = Date.now()) {
  const query = fold(filters.query ?? '');
  const candidates = activeEntries(state).filter(entry => {
    if (entry.module !== module || (filters.category && entry.category !== filters.category)) return false;
    if (filters.book && seedsById.get(entry.id)?.book !== filters.book) return false;
    const grammar = GRAMMAR_DETAILS[entry.id];
    if (filters.level && grammar?.level !== filters.level) return false;
    if (filters.favorite && !entry.favorite) return false;
    const progress = reviewProgress(state, entry);
    if (filters.status === 'new' && progress) return false;
    if (filters.status === 'due' && (!progress || progress.dueAt > now)) return false;
    if (filters.status === 'learned' && !progress) return false;
    return true;
  });
  if (!query) return candidates;

  // Korean lookups can omit spaces between words without changing their spelling.
  const searchText = /^[\p{Script=Hangul}\s]+$/u.test(query) ? value => fold(value).replace(/\s/gu, '') : fold;
  const needle = searchText(query);
  return candidates.map(entry => ({ entry, rank: searchRank(entry, needle, searchText) }))
    .filter(match => match.rank !== Infinity)
    .sort((a, b) => a.rank - b.rank)
    .map(match => match.entry);
}

function searchRank(entry, needle, searchText) {
  const ko = searchText(entry.ko);
  const zh = searchText(entry.zh);
  if (ko === needle || zh === needle) return 0;
  if (ko.startsWith(needle) || zh.startsWith(needle)) return 1;
  if (ko.includes(needle) || zh.includes(needle)) return 2;
  const fields = [entry.category, entry.pos, entry.example, entry.exampleZh, entry.explanation, entry.notes, ...entry.related];
  const grammar = GRAMMAR_DETAILS[entry.id];
  if (grammar) fields.push(grammar.level, grammar.pattern, grammar.tip);
  return fields.some(value => searchText(value).includes(needle)) ? 3 : Infinity;
}

const commonWords = new Set(['물', '밥', '먹다', '마시다', '가다', '있다', '친구', '오늘', '어디', '지금']);
const commonPhrases = new Set(['问候', '点餐购物']);
function beginnerPriority(entry) {
  if (entry.module === 'grammar') {
    const level = GRAMMAR_LEVELS.indexOf(GRAMMAR_DETAILS[entry.id]?.level);
    return level < 0 ? GRAMMAR_LEVELS.length : level;
  }
  if (entry.module === 'words') return Number(!commonWords.has(entry.ko));
  return Number(!commonPhrases.has(entry.category));
}

export function createPracticePlanner(state, now = Date.now()) {
  const byId = new Map(state.entries.map(entry => [entry.id, entry]));
  const today = localDay(now);
  const daily = state.settings.newPerDay === 'unlimited' ? Infinity : state.settings.newPerDay;
  const remainingToday = Object.fromEntries(MODULES.map(kind => [kind, daily]));
  if (Number.isFinite(daily)) {
    const first = new Map();
    for (const activity of state.activities) {
      if (activity.type !== 'review' || !activity.isNew) continue;
      const kind = byId.get(activity.itemId)?.module;
      if (!kind) continue;
      const key = kind + ':' + activity.key;
      if (!first.has(key) || first.get(key).at > activity.at) first.set(key, { kind, at: activity.at });
    }
    for (const { kind, at } of first.values()) {
      if (localDay(at) === today) remainingToday[kind]--;
    }
  }
  return options => planPracticeScope(state, byId, remainingToday, now, options);
}

export function practicePlan(state, { now = Date.now(), ...options } = {}) {
  return createPracticePlanner(state, now)(options);
}

function planPracticeScope(state, byId, remainingToday, now, { module, ids, home = false } = {}) {
  const scope = ids ? [...new Set(ids)].map(id => byId.get(id)) : state.entries;
  const due = [];
  const early = [];
  const fresh = [];
  const queued = new Set();
  for (const entry of scope) {
    if (!entry || entry.deletedAt || (module && entry.module !== module)) continue;
    const key = reviewKey(entry);
    if (queued.has(key)) continue;
    queued.add(key);
    const progress = state.progress[key];
    if (!progress) fresh.push(entry);
    else (progress.dueAt <= now ? due : early).push(entry.id);
  }

  const dueAt = id => reviewProgress(state, byId.get(id)).dueAt;
  due.sort((a, b) => dueAt(a) - dueAt(b));
  early.sort((a, b) => dueAt(a) - dueAt(b));
  if (home) fresh.sort((a, b) => beginnerPriority(a) - beginnerPriority(b));

  const remaining = { ...remainingToday };
  const newIds = [];
  for (const entry of fresh) {
    if (remaining[entry.module] <= 0) continue;
    newIds.push(entry.id);
    remaining[entry.module]--;
  }
  return {
    new: newIds, due, early,
    newReason: newIds.length ? '' : fresh.length ? '今天的新卡额度已用完' : '当前范围没有新卡',
  };
}

export function stats(state, now = Date.now()) {
  const studied = new Set(activeEntries(state).map(reviewKey).filter(key => state.progress[key])).size;
  const reviewed = new Set();
  let spellingToday = 0;
  const today = localDay(now);
  for (const activity of state.activities) {
    if (localDay(activity.at) !== today) continue;
    if (activity.type === 'review') reviewed.add(activity.key);
    else spellingToday++;
  }
  return { studied, reviewedToday: reviewed.size, spellingToday };
}

export function recentlyStuck(state) {
  const active = activeEntries(state);
  const byId = new Map(active.map(entry => [entry.id, entry]));
  const representative = new Map(active.map(entry => [reviewKey(entry), entry]));
  const latest = new Map();
  for (const activity of state.activities) {
    if (activity.type !== 'review') continue;
    const previous = latest.get(activity.key);
    if (!previous || previous.at <= activity.at) latest.set(activity.key, activity);
  }
  return [...latest.values()].flatMap(activity => {
    const rated = byId.get(activity.itemId);
    const entry = rated && reviewKey(rated) === activity.key ? rated : representative.get(activity.key);
    return entry && activity.rating !== 'remembered' ? [{ entry, ...activity }] : [];
  }).sort((a, b) => b.at - a.at);
}

export function partOfSpeech(value) {
  const aliases = { 名词: '名', 动词: '动', 形容词: '形', 副词: '副', 代词: '代', 数词: '数', 感叹词: '叹', 助词: '助', 量词: '量', 冠形词: '定' };
  return value.split(/[、,，/·]/u).map(tidy).filter(Boolean)
    .map(part => Object.hasOwn(aliases, part) ? aliases[part] : part).join(' · ');
}

export function newWordId() {
  return 'ko-user-' + globalThis.crypto.randomUUID();
}

export function parseWordImport(text, category, idFor = newWordId) {
  const entries = [];
  for (const [index, line] of text.split(/\r?\n/u).entries()) {
    if (!line.trim()) continue;
    const separator = line.includes('\t') ? '\t' : line.includes('｜') ? '｜' : '|';
    const [ko, zh, pos = '', example, exampleZh, links = '', source, notes, ...extra] = line.split(separator);
    try {
      if (extra.length) throw new Error('每行最多 8 列。');
      entries.push(normalizeEntry({
        id: idFor(), module: 'words', category, ko, zh, pos: partOfSpeech(pos), example, exampleZh,
        related: links.split(/[;；]/u).map(tidy).filter(Boolean), source, notes,
      }));
    } catch (error) {
      throw new Error('第 ' + (index + 1) + ' 行：' + error.message);
    }
  }
  if (!entries.length) throw new Error('请输入至少一条单词。');
  return entries;
}

export function validateState(input) {
  if (!plainObject(input) || input.schemaVersion !== SCHEMA_VERSION || !Array.isArray(input.entries) ||
      input.entries.length > MAX_ENTRIES || !plainObject(input.progress) || !Array.isArray(input.activities) ||
      !plainObject(input.settings)) {
    throw new Error('韩语学习记录的格式或版本无效。');
  }
  const entries = input.entries.map(normalizeEntry);
  const byId = new Map(entries.map(entry => [entry.id, entry]));
  if (byId.size !== entries.length) throw new Error('学习记录中有重复的词条编号。');
  const validKeys = new Set(entries.map(entry => entry.id));
  for (const seed of SEED_ENTRIES) {
    if (seed.reviewGroup && byId.has(seed.id)) validKeys.add(seed.reviewGroup);
  }
  const progress = {};
  for (const [key, value] of Object.entries(input.progress)) {
    if (!validKeys.has(key) || !plainObject(value) || !Number.isInteger(value.stage) || value.stage < -1 || value.stage > 4 ||
        !timeStamp(value.dueAt) || !timeStamp(value.lastReviewedAt) || value.dueAt < value.lastReviewedAt ||
        !Number.isSafeInteger(value.reviewCount) || value.reviewCount < 1 ||
        !Number.isSafeInteger(value.lapses) || value.lapses < 0 || value.lapses > value.reviewCount) {
      throw new Error('复习进度格式无效。');
    }
    const { stage, dueAt, lastReviewedAt, reviewCount, lapses } = value;
    progress[key] = { stage, dueAt, lastReviewedAt, reviewCount, lapses };
  }
  const activities = input.activities.map(value => {
    if (!plainObject(value) || !byId.has(value.itemId) || !timeStamp(value.at)) throw new Error('学习历史格式无效。');
    const { itemId, at, type, key, rating, isNew, correct } = value;
    if (type === 'review' && (key === itemId || key === seedsById.get(itemId)?.reviewGroup) &&
        validKeys.has(key) && Object.hasOwn(RATINGS, rating) && typeof isNew === 'boolean') {
      return { itemId, at, type, key, rating, isNew };
    }
    if (type === 'spelling' && byId.get(itemId).module === 'words' && typeof correct === 'boolean') {
      return { itemId, at, type, correct };
    }
    throw new Error('学习历史格式无效。');
  });
  const { newPerDay, direction, focus } = input.settings;
  const settings = {
    newPerDay: NEW_CARD_OPTIONS.includes(newPerDay) ? newPerDay : DEFAULT_SETTINGS.newPerDay,
    direction: direction === 'zh-ko' ? direction : DEFAULT_SETTINGS.direction,
    focus: GRAMMAR_CATEGORIES.has(focus) ? focus : DEFAULT_SETTINGS.focus,
  };
  return { schemaVersion: SCHEMA_VERSION, entries, progress, activities, settings };
}

export function withSeeds(input) {
  const state = validateState(input);
  const known = new Set(state.entries.map(entry => entry.id));
  state.entries.push(...SEED_ENTRIES.filter(entry => !known.has(entry.id)).map(normalizeEntry));
  if (state.entries.length > MAX_ENTRIES) throw new Error('补充内置卡片后超过 ' + MAX_ENTRIES + ' 条。');
  return state;
}

export function exportBackup(state, now = Date.now()) {
  return { app: APP_ID, exportedAt: new Date(now).toISOString(), ...validateState(state) };
}

export function prepareRestore(input) {
  if (!plainObject(input) || input.app !== APP_ID) throw new Error('请选择这个韩语学习笔记导出的 JSON 备份。');
  return withSeeds(input);
}

