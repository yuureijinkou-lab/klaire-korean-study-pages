import { KoreanSync, applyRecords, mergeRecords, packRecords } from './cloud-sync.js';
import { createState } from './core.js';
import { BrowserRepository } from './repository.js';

export const CLOUD_URL = 'https://xuzekwjaymklaeftcwnj.supabase.co';
const PUBLISHABLE_KEY = 'sb_publishable_b1Dl8JMQNDBhP5rgR5RhPg_5PakLs1Y';
const AUTH_KEY = 'korean-study-notebook.v1.auth';
const STATUS = {
  pending: '本机已保存，等待同步。',
  syncing: '正在检查韩语云端记录…',
  saved: '韩语学习记录已同步。',
  conflict: '有记录在两台设备上都被修改。请选择冲突字段要保留哪一边。',
  error: '暂时无法同步。韩语本机记录已保留。',
};

const cardNames = new Map(createState().entries.map(card => [card.id, card.ko + ' · ' + card.zh]));
const fieldNames = { notes: '个人备注', favorite: '收藏', deletedAt: '移除状态', newPerDay: '每日新卡',
  direction: '翻卡方向', focus: '语法复习重点' };
const escapeText = value => String(value ?? '').replace(/[&<>"']/gu, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);

function describeValue(field, value) {
  if (field === 'favorite') return value ? '已收藏' : '未收藏';
  if (field === 'deletedAt') return value ? '已移除' : '未移除';
  if (field === 'newPerDay') return value === 'unlimited' ? '不限' : value + ' 张';
  if (field === 'direction') return value === 'zh-ko' ? '中文 → 韩文' : '韩文 → 中文';
  return value || '（空白）';
}

export function conflictMarkup(differences = []) {
  if (!differences.length) return '';
  return `<ul class="conflict-differences">${differences.map(({ id, field, local, cloud }) => `
    <li><h3>${escapeText(cardNames.get(id) ?? '学习设置')} <small>${escapeText(fieldNames[field] ?? field)}</small></h3>
      <div class="conflict-values">${[['本机', local], ['云端', cloud]].map(([label, value]) => `
        <div><strong>${label}</strong><p>${escapeText(describeValue(field, value))}</p></div>`).join('')}</div>
    </li>`).join('')}</ul>`;
}

export function createTransport(session, active, fetcher = globalThis.fetch) {
  const token = session.access_token;
  async function request(path, body) {
    if (!active()) throw new Error('登录账号已变更。');
    const response = await fetcher(CLOUD_URL + '/rest/v1/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { apikey: PUBLISHABLE_KEY, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!active()) throw new Error('登录账号已变更。');
    if (!response.ok) throw new Error('无法访问韩语云端记录（' + response.status + '）。');
    return (await response.json())[0] ?? null;
  }

  const owner = encodeURIComponent(session.user.id);
  return {
    read: () => request('korean_study_states?select=revision,payload&user_id=eq.' + owner + '&limit=1'),
    write: (revision, payload) => request('rpc/save_korean_study', { expected_revision: revision, new_payload: payload }),
  };
}

export function importGuestRecords(current, guest) {
  const empty = packRecords(createState());
  const { payload } = mergeRecords(empty, packRecords(current), packRecords(guest), 'local');
  const result = applyRecords(payload, current);
  const known = new Set(result.entries.map(entry => entry.id));
  const imported = new Set();
  for (const entry of guest.entries) {
    if (known.has(entry.id)) continue;
    result.entries.push(entry);
    imported.add(entry.id);
    if (guest.progress[entry.id]) result.progress[entry.id] = guest.progress[entry.id];
  }
  result.activities.push(...guest.activities.filter(row => imported.has(row.itemId)));
  result.activities.sort((left, right) => left.at - right.at);
  return result;
}

export function createAccount(host) {
  let client;
  let session = null;
  let engine = null;
  let timer;
  let busy = false;
  let scheduleVersion = 0;

  function publish() {
    const status = document.querySelector('[data-cloud-status]');
    if (status) status.textContent = session
      ? STATUS[engine?.status ?? 'pending']
      : client ? '用英语版的邮箱和密码登录，继续同步韩语记录。' : '登录暂不可用。';
    for (const el of document.querySelectorAll('[data-cloud-conflict]')) el.hidden = engine?.status !== 'conflict';
    const differences = document.querySelector('[data-cloud-conflict-details]');
    if (differences) {
      const markup = conflictMarkup(engine?.conflict?.differences);
      if (differences.innerHTML !== markup) differences.innerHTML = markup;
    }
    const home = document.querySelector('[data-cloud-home]');
    if (home) {
      const issue = engine?.status === 'conflict' || engine?.status === 'error';
      home.hidden = !issue;
      home.querySelector('[data-cloud-home-message]').textContent = issue ? STATUS[engine.status] : '';
      home.querySelector('button').textContent = engine?.status === 'conflict' ? '查看差异' : '查看同步';
    }
    let archived = false;
    try { archived = !!engine && host.storage.getItem(engine.conflictKey) !== null; }
    catch {
      // Local backup access is reported by the main view.
    }
    const backups = document.querySelector('[data-cloud-backups]');
    if (backups) backups.hidden = !archived;
    for (const submit of document.querySelectorAll('[data-cloud-submit]')) submit.disabled = busy || !client;
    for (const badge of document.querySelectorAll('[data-cloud-badge]')) {
      badge.lastChild.textContent = session ? ' 账号模式' : ' 本机模式';
    }
  }

  function rebuild(next) {
    const previous = session?.user?.id;
    const id = next?.user?.id;
    if (previous === id && session?.access_token === next?.access_token) return;
    session = next;
    if (previous !== id) {
      engine = null;
      host.switchRepository(id ? new BrowserRepository(host.storage, id) : host.guest);
    }
    if (id) {
      const bound = next;
      const active = () => session === bound;
      const repo = host.repository();
      engine = new KoreanSync(repo, createTransport(bound, active), {
        active, available: host.canSync, adopted: host.refreshRecords, notify: publish,
      });
    }
    publish();
    schedule(0);
  }

  function schedule(ms = 600) {
    clearTimeout(timer);
    const scheduled = ++scheduleVersion;
    if (!engine) return;
    timer = setTimeout(async () => {
      await sync();
      if (scheduled === scheduleVersion && engine?.status === 'pending' && host.canSync()) schedule(1500);
    }, ms);
  }

  async function sync(choice) {
    const current = engine;
    if (!current) return;
    const task = () => engine === current && current.run(choice);
    if (globalThis.navigator?.locks) {
      try {
        await navigator.locks.request(current.baseKey, { ifAvailable: true }, lock => lock && task());
      } catch {
        await task();
      }
    } else {
      await task();
    }
  }

  function start() {
    if (!globalThis.supabase?.createClient) {
      publish();
      return;
    }
    client = globalThis.supabase.createClient(CLOUD_URL, PUBLISHABLE_KEY, {
      auth: { storageKey: AUTH_KEY, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
    });
    client.auth.onAuthStateChange((_event, next) => { setTimeout(() => rebuild(next), 0); });
    globalThis.addEventListener('online', () => schedule(0));
    setInterval(() => {
      if (document.visibilityState === 'visible') schedule(0);
    }, 30000);
    publish();
  }

  async function authenticate(form) {
    if (!client || busy) return;
    const values = new FormData(form);
    const alert = form.querySelector('.form-error');
    alert.hidden = true;
    busy = true;
    publish();
    try {
      const { data, error } = await client.auth.signInWithPassword({
        email: values.get('email').trim(), password: values.get('password'),
      });
      if (error) {
        const invalid = error.code === 'invalid_credentials' || error.code === 'email_not_confirmed';
        throw new Error(invalid ? '请确认英语版使用的邮箱和密码。' : '暂时无法登录，请稍后重试。');
      }
      form.reset();
      rebuild(data.session);
    } catch (error) {
      alert.textContent = error.message;
      alert.hidden = false;
    } finally {
      busy = false;
      publish();
    }
  }

  async function signOut() {
    if (!client || busy) return;
    busy = true;
    publish();
    try {
      const { error } = await client.auth.signOut({ scope: 'local' });
      if (error) throw error;
      rebuild(null);
    } catch {
      host.notice('暂时无法退出，请稍后重试。');
    } finally {
      busy = false;
      publish();
    }
  }

  function markup() {
    if (!session) return `<section class="card settings-card"><h2>账号与同步</h2>
      <p data-cloud-status>用英语版的邮箱和密码登录，继续同步韩语记录。</p>
      <form id="cloud-login-form" class="dialog-form cloud-form">
        <div class="form-grid"><label>邮箱<input type="email" name="email" autocomplete="username" required></label>
        <label>密码<input type="password" name="password" autocomplete="current-password" required></label></div>
        <p class="form-error" role="alert" hidden></p>
        <div class="button-row"><button type="submit" class="btn primary" data-cloud-submit>登录</button></div>
      </form></section>`;
    return `<section class="card settings-card"><h2>账号与同步</h2>
      <p data-cloud-status role="status" tabindex="-1"></p>
      <p>同步内置卡片的复习、拼写、收藏、备注和设置。自建词及其练习可通过完整备份保留。</p>
      <div class="button-row">
        <button type="button" class="btn primary" data-action="cloud-sync">立即同步</button>
        <button type="button" class="btn" data-action="cloud-import">导入本机访客记录</button>
        <button type="button" class="btn" data-action="cloud-sign-out" data-cloud-submit>退出韩语登录</button>
      </div>
      <div class="cloud-conflict" data-cloud-conflict hidden>
        <h3>同步差异</h3>
        <div data-cloud-conflict-details tabindex="-1"></div>
        <p>已保留两边的副本。只对上面列出的冲突应用选择，其他改动会合并。</p>
        <div class="button-row">
          <button type="button" class="btn" data-action="cloud-resolve" data-value="local">冲突字段保留本机值</button>
          <button type="button" class="btn" data-action="cloud-resolve" data-value="cloud">冲突字段保留云端值</button>
        </div>
      </div>
      <div class="button-row" data-cloud-backups hidden>
        <button type="button" class="btn" data-action="cloud-backup" data-value="local">下载冲突前本机备份</button>
        <button type="button" class="btn" data-action="cloud-backup" data-value="cloud">下载冲突前云端备份</button>
      </div>
    </section>`;
  }

  function conflictBackup(which) {
    const raw = engine && host.storage.getItem(engine.conflictKey);
    return raw ? JSON.parse(raw)[which] : null;
  }

  return { start, schedule, sync, publish, markup, authenticate, signOut, conflictBackup, signedIn: () => !!session };
}
