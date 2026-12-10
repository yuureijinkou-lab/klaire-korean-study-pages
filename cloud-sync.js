import { createState, reviewKey, validateState } from './core.js';

const builtins = createState().entries;
const ids = new Set(builtins.map(entry => entry.id));
const keys = new Set(builtins.flatMap(entry => [entry.id, reviewKey(entry)]));
const personal = ['notes', 'favorite', 'deletedAt'];
const defaults = createState().settings;
const ownMap = object => object !== null && typeof object === 'object' && !Array.isArray(object);

function comparable(value) {
  if (Array.isArray(value)) return value.map(comparable);
  if (!ownMap(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, comparable(value[key])]));
}

const same = (a, b) => JSON.stringify(comparable(a)) === JSON.stringify(comparable(b));
const sortedEntries = object => Object.entries(object).sort(([a], [b]) => a.localeCompare(b));
const activityKey = row => JSON.stringify([row.itemId, row.key, row.type, row.at, row.rating, row.correct, row.isNew]);

function mergedActivities(local, remote) {
  const merged = new Map();
  for (const rows of [local, remote]) {
    const occurrences = new Map();
    for (const row of rows) {
      const key = activityKey(row);
      const n = (occurrences.get(key) ?? 0) + 1;
      occurrences.set(key, n);
      merged.set(key + ':' + n, row);
    }
  }
  return [...merged.values()].sort((a, b) => a.at - b.at || activityKey(a).localeCompare(activityKey(b)));
}

export function packRecords(state) {
  const entries = new Map(state.entries.map(entry => [entry.id, entry]));
  const cards = {};
  for (const initial of builtins) {
    const entry = entries.get(initial.id);
    if (!entry) continue;
    const fields = personal.filter(field => initial[field] !== entry[field]);
    if (fields.length) cards[entry.id] = Object.fromEntries(fields.map(field => [field, entry[field]]));
  }
  return {
    language: 'ko', format: 1, cards,
    progress: Object.fromEntries(sortedEntries(state.progress).filter(([key]) => keys.has(key))),
    activities: mergedActivities(state.activities.filter(row => ids.has(row.itemId)), []),
    settings: Object.fromEntries(Object.keys(defaults).map(key => [key, state.settings[key]])),
  };
}

const initial = packRecords(createState());

export function applyRecords(payload, state = createState()) {
  if (payload?.language !== 'ko' || payload.format !== 1 || !ownMap(payload.cards) || !ownMap(payload.progress) ||
      !ownMap(payload.settings) || !Array.isArray(payload.activities) ||
      Object.keys(payload.progress).some(key => !keys.has(key)) ||
      Object.keys(payload.settings).some(key => !Object.hasOwn(defaults, key)) ||
      payload.activities.some(row => !ids.has(row?.itemId))) {
    throw new Error('无法读取韩语云端记录。请更新网页后再试。');
  }
  for (const [id, changes] of Object.entries(payload.cards)) {
    if (!ids.has(id) || !ownMap(changes) || Object.keys(changes).some(field => !personal.includes(field)) ||
        (Object.hasOwn(changes, 'notes') && typeof changes.notes !== 'string') ||
        (Object.hasOwn(changes, 'favorite') && typeof changes.favorite !== 'boolean') ||
        (Object.hasOwn(changes, 'deletedAt') && !Number.isSafeInteger(changes.deletedAt))) {
      throw new Error('韩语云端词条记录格式无效。');
    }
  }
  const local = new Map(state.entries.map(entry => [entry.id, entry]));
  const entries = builtins.map(entry => ({
    ...(local.get(entry.id) ?? entry),
    ...Object.fromEntries(personal.map(field => [field, payload.cards[entry.id]?.[field] ?? entry[field]])),
  }));
  entries.push(...state.entries.filter(entry => !ids.has(entry.id)));
  const privateProgress = Object.entries(state.progress).filter(([key]) => !keys.has(key));
  const privateActivities = state.activities.filter(row => !ids.has(row.itemId));
  return validateState({
    ...state, entries, progress: { ...Object.fromEntries(privateProgress), ...payload.progress },
    activities: mergedActivities(payload.activities, privateActivities), settings: { ...defaults, ...payload.settings },
  });
}

export function mergeRecords(base = initial, local, remote, choice) {
  const conflicts = [];
  function pick(old, left, right, target, concurrent) {
    if (same(left, right) || same(old, right)) return left;
    if (same(old, left)) return right;
    if (concurrent) return concurrent(left, right);
    conflicts.push({ ...target, local: left, cloud: right });
    return choice === 'cloud' ? right : left;
  }
  const cards = {};
  for (const { id } of builtins) {
    const differences = {};
    for (const field of personal) {
      const value = pick(base.cards[id]?.[field], local.cards[id]?.[field], remote.cards[id]?.[field], { id, field });
      if (value !== undefined) differences[field] = value;
    }
    if (Object.keys(differences).length) cards[id] = differences;
  }
  const progress = {};
  for (const key of new Set([...Object.keys(local.progress), ...Object.keys(remote.progress)])) {
    const value = pick(base.progress[key], local.progress[key], remote.progress[key], key, (left, right) => {
      if (!left || !right) return left ?? right;
      if (left.lastReviewedAt !== right.lastReviewedAt) return left.lastReviewedAt > right.lastReviewedAt ? left : right;
      return JSON.stringify(comparable(left)) >= JSON.stringify(comparable(right)) ? left : right;
    });
    if (value) progress[key] = value;
  }
  return {
    conflicts,
    payload: {
      language: 'ko', format: 1, cards, progress,
      activities: mergedActivities(local.activities, remote.activities),
      settings: Object.fromEntries(Object.keys(defaults).map(key => [
        key, pick(base.settings[key], local.settings[key], remote.settings[key], { field: key }),
      ])),
    },
  };
}

export class KoreanSync {
  constructor(repo, transport, { active = () => true, available = () => true, notify = () => {}, adopted = () => {} } = {}) {
    Object.assign(this, { repo, transport, active, available, notify, adopted });
    this.status = 'pending';
    this.busy = false;
    this.conflict = null;
    this.baseKey = repo.key + '.sync-base';
    this.conflictKey = repo.key + '.sync-before-conflict';
  }

  base() {
    const raw = this.repo.storage.getItem(this.baseKey);
    return raw === null ? initial : packRecords(applyRecords(JSON.parse(raw)));
  }

  setStatus(status, error = '') {
    this.status = status;
    this.error = error;
    this.notify();
  }

  async run(choice) {
    if (this.busy || !this.active() || !this.available()) return;
    this.busy = true;
    this.setStatus('syncing');
    try {
      const head = await this.transport.read();
      if (!this.active() || !this.available()) return;
      if (head && (!Number.isSafeInteger(head.revision) || head.revision < 1)) throw new Error('云端版本无效。');

      const raw = this.repo.raw();
      const localState = this.repo.load();
      const local = packRecords(localState);
      const remote = head ? packRecords(applyRecords(head.payload)) : null;
      const sameConflict = this.conflict?.raw === raw && this.conflict?.revision === head?.revision;
      const accepted = (choice === 'local' || choice === 'cloud') && sameConflict;
      const result = remote ? mergeRecords(this.base(), local, remote, accepted ? choice : undefined) : { payload: local, conflicts: [] };
      if (result.conflicts.length && !accepted) {
        if (!sameConflict) {
          this.repo.storage.setItem(this.conflictKey, JSON.stringify({
            cloud: this.repo.backupOf(applyRecords(remote, localState)),
            local: this.repo.backupOf(localState),
          }));
        }
        this.conflict = { raw, revision: head.revision, differences: result.conflicts };
        this.setStatus('conflict');
        return;
      }

      const { payload } = result;
      if (!same(local, payload)) {
        this.repo.save(applyRecords(payload, localState));
        this.adopted();
      }
      if (remote) this.repo.storage.setItem(this.baseKey, JSON.stringify(remote));
      this.conflict = null;
      if (!same(remote, payload) && (remote || !same(initial, payload))) {
        const saved = await this.transport.write(head?.revision ?? 0, payload);
        if (!this.active()) return;
        if (!saved) {
          this.setStatus('pending');
          return;
        }
        const savedPayload = packRecords(applyRecords(saved.payload));
        this.repo.storage.setItem(this.baseKey, JSON.stringify(savedPayload));
      }
      this.setStatus(same(packRecords(this.repo.load()), payload) ? 'saved' : 'pending');
    } catch (error) {
      if (this.active()) this.setStatus('error', error.message);
    } finally {
      this.busy = false;
      if (this.status === 'syncing' && this.active()) this.setStatus('pending');
    }
  }
}
