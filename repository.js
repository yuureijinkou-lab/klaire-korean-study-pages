import { createState, exportBackup, validateState, withSeeds } from './core.js';

const namespace = 'korean-study-notebook.v1';
export const STORAGE_KEYS = {
  guest: namespace + '.guest',
  account: id => namespace + '.account.' + encodeURIComponent(id),
  recovery: scope => scope + '.before-restore',
};

export class BrowserRepository {
  constructor(storage, accountId) {
    this.storage = storage;
    this.key = accountId ? STORAGE_KEYS.account(accountId) : STORAGE_KEYS.guest;
    this.recoveryKey = STORAGE_KEYS.recovery(this.key);
  }

  raw() { return this.storage.getItem(this.key); }

  load() {
    const raw = this.raw();
    return raw === null ? createState() : withSeeds(JSON.parse(raw));
  }

  save(state) {
    const cleaned = validateState(state);
    this.storage.setItem(this.key, JSON.stringify(cleaned));
    return cleaned;
  }

  previousRaw() { return this.storage.getItem(this.recoveryKey); }
  backupOf(state) { return exportBackup(state); }

  replaceWithBackup(state, expectedRaw) {
    if (this.raw() !== expectedRaw) throw new Error('学习记录刚在另一个标签页更新。请重新打开备份后再恢复。');
    const next = validateState(state);
    this.storage.setItem(this.recoveryKey, expectedRaw ?? JSON.stringify(createState()));
    this.storage.setItem(this.key, JSON.stringify(next));
    return next;
  }

  previousBackup() {
    const raw = this.previousRaw();
    return raw === null ? null : exportBackup(withSeeds(JSON.parse(raw)));
  }
}
