
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { doc, setDoc, getDoc, collection, onSnapshot, updateDoc, deleteDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

const $ = (id) => document.getElementById(id);
const O = () => window.OS;
const LS = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
  del: (k) => { try { localStorage.removeItem(k); } catch {} }
};
const say = (m, ty) => O()?.toast?.(m, ty);
const tsSecs = (ts) => (ts && typeof ts.seconds === 'number' ? ts.seconds : 0);

/* premium line icons used by the menu */
const SV = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
window.OSIcons = {
  install: SV('<path d="M12 3.5v11M7.5 10.5L12 15l4.5-4.5M5 20h14"/>'),
  bell: SV('<path d="M6.2 9a5.8 5.8 0 0 1 11.6 0c0 6.2 2.7 7.6 2.7 7.6h-17s2.7-1.400 2.7-7.600M10.2 20a2 2 0 0 0 3.600 0"/>'),
  heart: SV('<path d="M12 20S3.500 14.800 3.500 9A4.600 4.600 0 0 1 12 6.600 4.600 4.600 0 0 1 20.500 9C20.500 14.800 12 20 12 20z"/>'),
  backup: SV('<path d="M4 7.500h16V11H4zM5.500 11v8.500h13V11M10 15h4"/>'),
  trophy: SV('<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5v1.500A3 3 0 0 0 8 10.500M16 6h3v1.500A3 3 0 0 1 16 10.500M12 13v4M8.500 20h7M10 17h4"/>'),
  phone: SV('<rect x="7" y="2.800" width="10" height="18.400" rx="2.400"/><path d="M11 18h2"/>'),
};
const ICONS = window.OSIcons;

function addMenu(iconKey, label, fn) {
  const list = $('settingsList');
  if (!list) return;
  const li = document.createElement('li');
  li.innerHTML = `<span class="di-icon">${ICONS[iconKey] || ''}</span><span class="di-label">${label}</span><span class="chevron">&rsaquo;</span>`;
  li.onclick = () => { $('closeDrawerBtn')?.click(); fn(); };
  list.appendChild(li);
}

/* ---------- Always dark ---------- */
document.documentElement.dataset.theme = 'dark';
document.querySelector('meta[name=theme-color]')?.setAttribute('content', '#0d0b0a');
LS.del('theme');

/* ---------- Install prompt ---------- */
let installEvt;
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installEvt = e;
  addMenu('install', 'Install app', () => { installEvt?.prompt(); installEvt = null; });
});

/* ---------- PIN + biometric lock ---------- */
const sha = async (s) => {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('os:' + s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
};
const lock = document.createElement('div');
lock.id = 'lockScreen';
lock.className = 'auth-overlay';
lock.innerHTML = `<div class="auth-card"><h2>Locked 🔒</h2><p class="auth-sub">Enter your PIN</p>
  <div class="auth-inputs"><input id="lockPin" type="password" inputmode="numeric" maxlength="8" placeholder="PIN"></div>
  <button id="lockBtn" class="auth-btn" type="button">Unlock</button>
  <button id="bioBtn" class="cancel-btn" type="button" style="margin-top:10px;display:none">Use fingerprint / face</button></div>`;
document.body.appendChild(lock);

const showLock = () => {
  if (!LS.get('pinHash')) return;
  lock.classList.add('active');
  $('bioBtn').style.display = LS.get('bioId') ? 'block' : 'none';
};
const unlocked = () => { lock.classList.remove('active'); $('lockPin').value = ''; };
async function tryUnlock() {
  if (await sha($('lockPin').value) === LS.get('pinHash')) unlocked();
  else { say('Wrong PIN', 'error'); $('lockPin').value = ''; }
}
$('lockBtn').onclick = tryUnlock;
$('lockPin').onkeydown = (e) => e.key === 'Enter' && tryUnlock();
$('bioBtn').onclick = async () => {
  try {
    const id = Uint8Array.from(atob(LS.get('bioId')), (c) => c.charCodeAt(0));
    await navigator.credentials.get({
      publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        allowCredentials: [{ type: 'public-key', id }],
        userVerification: 'required'
      }
    });
    unlocked();
  } catch { say('Biometric failed — use PIN', 'error'); }
};
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hiddenAt = Date.now();
  else if (hiddenAt && Date.now() - hiddenAt > 60000) showLock();
});
showLock();

async function enableBio() {
  try {
    const c = await navigator.credentials.create({
      publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        rp: { name: 'Our Space' },
        user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'us', displayName: 'us' },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required' }
      }
    });
    LS.set('bioId', btoa(String.fromCharCode(...new Uint8Array(c.rawId))));
    say('Biometric unlock on', 'success');
  } catch { say('Biometrics not available on this device', 'error'); }
}

addMenu('bell', 'App PIN lock', async () => {
  if (LS.get('pinHash')) {
    if (confirm('Remove PIN lock?')) { LS.del('pinHash'); LS.del('bioId'); say('PIN removed', 'success'); }
    return;
  }
  const p = prompt('Choose a 4–8 digit PIN');
  if (!p) return;
  if (!/^\d{4,8}$/.test(p)) return say('PIN must be 4–8 digits', 'error');
  LS.set('pinHash', await sha(p));
  say('PIN lock on 🔒', 'success');
  if (window.PublicKeyCredential && confirm('Also enable fingerprint / face unlock?')) enableBio();
});

/* ---------- Reminders ---------- */
async function checkReminders() {
  if (LS.get('notif') !== '1' || !('Notification' in window) || Notification.permission !== 'granted') return;
  const today = O()?.today?.();
  if (!today || LS.get('notifDay') === today) return;
  const due = (O()?.todos?.() || []).filter(({ data }) => !data.completed && data.dueDate && data.dueDate <= today);
  if (!due.length) return;
  LS.set('notifDay', today);
  const opts = {
    body: due.slice(0, 3).map(({ data }) => '• ' + data.task).join('\n'),
    icon: 'icons/launchericon-192x192.png',
    badge: 'icons/launchericon-96x96.png',
    tag: 'todo-due'
  };
  const reg = await navigator.serviceWorker?.ready;
  reg ? reg.showNotification('Tasks due 📌', opts) : new Notification('Tasks due 📌', opts);
}

addMenu('bell', 'Task reminders', async () => {
  if (!('Notification' in window)) return say('Notifications not supported here', 'error');
  if (await Notification.requestPermission() === 'granted') {
    LS.set('notif', '1');
    say('Reminders on 🔔', 'success');
    checkReminders();
  } else {
    say('Notification permission denied', 'error');
  }
});

/* =========================================================
   MILESTONES + BADGES
   ========================================================= */
const HOST_NAMES = ['abhay', 'abhay1117'];
const IST_MS = 19800000;
const istDayNum = (t = Date.now()) => Math.floor((t + IST_MS) / 864e5);
const istKey = (t = Date.now()) => new Date(t + IST_MS).toISOString().slice(0, 10);
const dayNumOf = (key) => Math.floor(Date.parse(key + 'T00:00:00Z') / 864e5);
const msToIstMidnight = () => (istDayNum() + 1) * 864e5 - IST_MS - Date.now();

const BDG = [
  { id: 1, day: 1, name: 'First Spark', shape: 'circle', glyph: 'spark', c: ['#ffe2c0', '#dc8a42', '#7a3d12'] },
  { id: 2, day: 3, name: 'Silver Leaf', shape: 'hex', glyph: 'leaf', c: ['#ffffff', '#b9c3d6', '#68738a'] },
  { id: 3, day: 5, name: 'Golden Star', shape: 'seal', glyph: 'star', c: ['#fff4b8', '#f2bd2e', '#a86f08'] },
  { id: 4, day: 7, name: 'Emerald Crown', shape: 'shield', glyph: 'crown', c: ['#c4f8de', '#2fc18a', '#0c6a48'] },
  { id: 5, day: 9, name: 'Sapphire Drop', shape: 'oct', glyph: 'drop', c: ['#d2e2ff', '#4f81f2', '#1a3a9c'] },
  { id: 6, day: 11, name: 'Ruby Heart', shape: 'squircle', glyph: 'heart', c: ['#ffcbd5', '#ea3a60', '#8f1030'] },
  { id: 7, day: 13, name: 'Amethyst Gem', shape: 'pent', glyph: 'gem', c: ['#efdcff', '#a064f2', '#4d2096'] },
  { id: 8, day: 15, name: 'Rose Bloom', shape: 'scallop', glyph: 'flower', c: ['#ffd9ea', '#f26fae', '#9b2c6a'] },
  { id: 9, day: 17, name: 'Phoenix Flame', shape: 'crest', glyph: 'flame', c: ['#ffe6b0', '#ff8f2c', '#b23a06'] },
  { id: 10, day: 19, name: 'Eternal Diamond', shape: 'rhomb', glyph: 'inf', c: ['#ffffff', '#8ee3ff', '#7b6cf2'], prism: true }
];
const BDG_MAX = 19;
let gseq = 0;

const starPath = (n, r1, r2) => {
  let d = '';
  for (let i = 0; i < n * 2; i++) {
    const r = i % 2 ? r1 : r2;
    const a = i * Math.PI / n - Math.PI / 2;
    d += (i ? 'L' : 'M') + (24 + r * Math.cos(a)).toFixed(2) + ' ' + (24 + r * Math.sin(a)).toFixed(2);
  }
  return d + 'Z';
};
const SHAPE = {
  circle: 'M24 3a21 21 0 1 1 0 42a21 21 0 1 1 0-42z',
  hex: 'M24 3L42 13.5V34.5L24 45L6 34.5V13.5Z',
  seal: starPath(16, 18.5, 22),
  shield: 'M24 3L40 8.5V24C40 34 33 41 24 45C15 41 8 34 8 24V8.5Z',
  oct: 'M16 4h16l12 12v16L32 44H16L4 32V16Z',
  squircle: 'M14 4h20c7 0 10 3 10 10v20c0 7-3 10-10 10H14C7 44 4 41 4 34V14C4 7 7 4 14 4Z',
  pent: 'M24 3L44 17.5L36.5 43H11.5L4 17.5Z',
  scallop: starPath(14, 20.2, 22.5),
  crest: 'M5 12L14.5 19L24 5L33.5 19L43 12V30C43 38 35 43 24 46C13 43 5 38 5 30Z',
  rhomb: 'M24 2L45 24L24 46L3 24Z'
};
const GLYPH = {
  spark: '<path d="M12 2.500l2.200 7.300 7.300 2.200-7.300 2.200L12 21.500l-2.200-7.300L2.500 12l7.300-2.200z"/>',
  star: '<path d="M12 2.800l2.800 5.800 6.300.9-4.600 4.400 1.100 6.300L12 17.200l-5.600 3 1.100-6.300L2.900 9.500l6.300-.9z"/>',
  leaf: '<path d="M5.500 18.500C5.500 10 10.500 4.500 19 4.500c0 8.500-5 14-13.500 14z"/><path d="M5.500 18.500L14 10" fill="none"/>',
  crown: '<path d="M3.500 18.500L5 8l5.500 5L12 4.500l1.500 8.500L19 8l1.500 10.500z"/><path d="M4 20.500h16" fill="none"/>',
  drop: '<path d="M12 2.800c3.600 4.300 6.200 7.400 6.200 10.600a6.200 6.200 0 0 1-12.400 0c0-3.200 2.600-6.300 6.200-10.600z"/>',
  heart: '<path d="M12 20.500S3.800 15.600 3.800 9.800A4.500 4.500 0 0 1 12 7.300a4.500 4.500 0 0 1 8.200 2.500c0 5.800-8.200 10.700-8.200 10.700z"/>',
  gem: '<path d="M12 3l6.500 5.800L12 21 5.500 8.800z"/><path d="M5.500 8.800h13M9 8.800L12 21M15 8.800L12 21M9 8.800L12 3l3 5.800" fill="none"/>',
  flower: '<g><circle cx="12" cy="6.500" r="3.300"/><circle cx="12" cy="6.500" r="3.300" transform="rotate(72 12 12)"/><circle cx="12" cy="6.500" r="3.300" transform="rotate(144 12 12)"/><circle cx="12" cy="6.500" r="3.300" transform="rotate(216 12 12)"/><circle cx="12" cy="6.500" r="3.300" transform="rotate(288 12 12)"/><circle cx="12" cy="12" r="2.800"/></g>',
  flame: '<path d="M12.200 2.500c.9 3.600 5.500 5.600 5.500 10.500a5.700 5.700 0 0 1-11.400 0c0-2.100 1-3.700 2.100-4.800.2 1.600 1 2.500 1.900 2.700C9.800 7.800 10.500 4.800 12.200 2.500z"/>',
  inf: '<path d="M7.200 16c-2.200 0-3.700-1.600-3.700-4s1.500-4 3.700-4c3.300 0 6.300 8 9.600 8 2.200 0 3.700-1.600 3.700-4s-1.500-4-3.700-4c-3.300 0-6.300 8-9.600 8z" fill="none" stroke="#fffaf0" stroke-width="2.200" stroke-linecap="round"/>'
};
const mixW = (hex, t) => {
  const n = parseInt(hex.slice(1), 16);
  return '#' + [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(v + (255 - v) * t).toString(16).padStart(2, '0')).join('');
};

function badgeSVG(b, size) {
  const k = 'b' + (++gseq);
  const c = b.c;
  const d = SHAPE[b.shape];
  const inner = 'translate(24 24) scale(.82) translate(-24 -24)';
  const rim = b.prism
    ? '<stop offset="0" stop-color="#ff9ad5"/><stop offset=".25" stop-color="#ffe27a"/><stop offset=".5" stop-color="#8bffb0"/><stop offset=".75" stop-color="#7fd6ff"/><stop offset="1" stop-color="#b59bff"/>'
    : `<stop offset="0" stop-color="${c[0]}"/><stop offset=".5" stop-color="${c[1]}"/><stop offset="1" stop-color="${c[2]}"/>`;
  return `<svg viewBox="0 0 48 48" width="${size}" height="${size}" aria-hidden="true"><defs><linearGradient id="${k}r" x1="0" y1="0" x2="1" y2="1">${rim}</linearGradient><linearGradient id="${k}f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${mixW(c[1], .35)}"/><stop offset=".5" stop-color="${c[1]}"/><stop offset="1" stop-color="${c[2]}"/></linearGradient><linearGradient id="${k}s" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".8"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><clipPath id="${k}c"><path d="${d}"/></clipPath></defs><path d="${d}" fill="url(#${k}r)"/><path d="${d}" fill="none" stroke="rgba(255,255,255,.6)" stroke-width=".8"/><g transform="${inner}"><path d="${d}" fill="url(#${k}f)"/><path d="${d}" fill="none" stroke="rgba(255,255,255,.4)" stroke-width=".8"/></g><ellipse cx="24" cy="14.500" rx="12" ry="6" fill="rgba(255,255,255,.26)"/><g transform="translate(12 12)" fill="#fffaf0" stroke="rgba(40,20,0,.38)" stroke-width=".6" stroke-linejoin="round">${GLYPH[b.glyph]}</g><g clip-path="url(#${k}c)"><rect class="bd-sheen" x="-30" y="-6" width="20" height="60" fill="url(#${k}s)"/></g><path d="M37 7l1 3.200 3.200 1-3.200 1-1 3.200-1-3.200-3.200-1 3.200-1z" fill="#fff" opacity=".92"/></svg>`;
}

const bdgKey = (n) => String(n || '').trim().toLowerCase().replace(/^@/, '');
const bdgEsc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

const OSB = window.OSBadges = {
  byName: new Map(),
  me: null,
  pending: new Set(),
  uid: null,
  db: null,
  claimed(name) { const d = this.byName.get(bdgKey(name)); return d ? [...d.claimed] : []; },
  svg(id, size) { return BDG[id - 1] ? badgeSVG(BDG[id - 1], size) : ''; },
  nameOf(id) { return BDG[id - 1] ? BDG[id - 1].name : ''; },
  html(name) {
    const d = this.byName.get(bdgKey(name));
    if (!d || !d.claimed.length) return '';
    const ids = [...d.claimed].sort((a, b) => b - a);
    const show = ids.slice(0, 3).sort((a, b) => a - b);
    return `<span class="bdg-row" title="${ids.length} badge${ids.length > 1 ? 's' : ''} claimed">${show.map((i) => `<span class="bdg-m">${badgeSVG(BDG[i - 1], 14)}</span>`).join('')}${ids.length > 3 ? `<em class="bdg-more">+${ids.length - 3}</em>` : ''}</span>`;
  },
  addName(n) { const k = bdgKey(n); if (!k) return; this.pending.add(k); if (this.uid) saveNames(); },
  isHost() {
    const names = new Set([...(this.me?.names || []), ...this.pending]);
    return HOST_NAMES.some((h) => names.has(h));
  }
};

async function saveNames() {
  try {
    if (!OSB.uid || !OSB.db) return;
    const ref = doc(OSB.db, 'badges', OSB.uid);
    const names = new Set([...(OSB.me?.names || []), ...OSB.pending]);
    if (OSB.me && (OSB.me.names || []).length === names.size) return;
    await setDoc(ref, { names: [...names] }, { merge: true });
  } catch {}
}

function bdgDays() {
  const f = OSB.me?.first;
  const real = f ? istDayNum() - dayNumOf(f) + 1 : 1;
  return OSB.isHost() ? Math.max(real, BDG_MAX) : Math.max(real, 1);
}

let annivDate = null;
let annivDraw = null;
let midnightTimer = null;

function countdown() {
  if (!annivDate) return null;
  const d = istDayNum() - dayNumOf(annivDate);
  if (!(d >= 0)) return null;
  const yr = Math.floor(d / 365) + 1;
  const next = 365 * yr - d;
  return { d, yr, next };
}

let bdgUnsub = null;
function startBadges(authInstance) {
  onAuthStateChanged(authInstance, async (u) => {
    if (bdgUnsub) { bdgUnsub(); bdgUnsub = null; }
    OSB.uid = u ? u.uid : null;
    OSB.db = O()?.db || null;
    OSB.me = null;
    if (!u || !OSB.db) return;
    OSB.pending.add(bdgKey(O()?.name?.()));
    bdgUnsub = onSnapshot(collection(OSB.db, 'badges'), (s) => {
      OSB.byName.clear();
      s.forEach((d) => {
        const v = d.data();
        const rec = { claimed: (v.claimed || []).map(Number).filter((n) => n >= 1 && n <= BDG.length) };
        (v.names || []).forEach((n) => OSB.byName.set(bdgKey(n), rec));
        if (d.id === OSB.uid) OSB.me = { ...v, claimed: rec.claimed };
      });
      window.dispatchEvent(new Event('badges-updated'));
      msRefresh();
    }, () => {});
    try {
      const ref = doc(OSB.db, 'badges', u.uid);
      const s = await getDoc(ref);
      const v = s.exists() ? s.data() : {};
      const names = new Set([...(v.names || []), ...OSB.pending]);
      const patch = { names: [...names], name: O()?.name?.() || 'User' };
      if (!v.first) patch.first = istKey();
      await setDoc(ref, patch, { merge: true });
    } catch {}
  });

  const scheduleMidnight = () => {
    clearTimeout(midnightTimer);
    midnightTimer = setTimeout(() => {
      try { annivDraw?.(); } catch {}
      window.dispatchEvent(new Event('ist-midnight'));
      msRefresh(true);
      scheduleMidnight();
    }, msToIstMidnight() + 1500);
  };
  scheduleMidnight();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      try { annivDraw?.(); } catch {}
      msRefresh();
    }
  });
}

/* ---------- Milestones page ---------- */
let msEl = null;
let msBusy = false;

function msBuild() {
  if (msEl) return msEl;
  msEl = document.createElement('div');
  msEl.id = 'msPage';
  msEl.className = 'story-bottom-sheet td-page ms-page';
  msEl.setAttribute('aria-hidden', 'true');
  msEl.innerHTML = `<div class="td-bg"></div><header class="td-top"><button class="td-x" id="msClose" type="button" aria-label="Back"><svg class="back-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button><div class="td-ttl">Milestones</div><span class="ms-spark" aria-hidden="true">✦</span></header>
    <div class="td-scroll ms-scroll"><section class="td-hero ms-hero"><div class="td-date" id="msK">Next milestone</div><div class="td-day" id="msDay">–</div><div class="ms-sub" id="msSub"></div><div class="todo-progress-wrap"><div class="todo-progress-bar"><div id="msProg" class="todo-progress-fill"></div></div><span id="msProgT" class="todo-progress-text"></span></div></section>
    <section class="ms-chart"><div class="ms-chart-k" id="msChartK">Countdown</div><div class="ms-bars" id="msBars"></div></section>
    <div class="ms-sec">Badges <i id="msBadgeCount"></i></div>
    <div class="ms-grid" id="msGrid"></div></div>`;
  document.body.appendChild(msEl);
  msEl.querySelector('#msClose').onclick = closeMilestones;
  msEl.querySelector('#msGrid').onclick = (e) => {
    const b = e.target.closest('[data-claim]');
    if (b) openClaim(BDG[b.dataset.claim - 1], b.closest('.ms-card').querySelector('.ms-medal'));
  };
  window.OSBack?.add(msEl, closeMilestones);
  return msEl;
}

function msRefresh(force) {
  if (!msEl || !msEl.classList.contains('active')) return;
  const days = bdgDays();
  const claimed = new Set(OSB.me?.claimed || []);
  const host = OSB.isHost();
  const cd = countdown();
  const dayEl = msEl.querySelector('#msDay');
  const sub = msEl.querySelector('#msSub');
  if (cd) {
    dayEl.textContent = cd.next + ' days';
    msEl.querySelector('#msK').textContent = 'To year ' + cd.yr;
    sub.textContent = `${cd.d} days together · you are on day ${days} of badges${host ? ' · host pass ✦ every badge unlocked' : ''}`;
  } else {
    dayEl.textContent = 'Day ' + days;
    msEl.querySelector('#msK').textContent = 'Our journey';
    sub.textContent = host ? 'Host pass ✦ every badge is unlocked for you' : 'Set our anniversary to start the countdown';
  }
  const pct = cd ? Math.round(((cd.d % 365) / 365) * 100) : Math.min(100, Math.round(days / BDG_MAX * 100));
  msEl.querySelector('#msProg').style.width = pct + '%';
  msEl.querySelector('#msProgT').textContent = cd ? pct + '% of year ' + cd.yr : '';

  const bars = msEl.querySelector('#msBars');
  const sig = cd ? cd.next + ':' + istDayNum() : 'none';
  msEl.querySelector('#msChartK').textContent = cd ? 'Days to go · counts down at 12:00 am IST' : 'Countdown';
  if (force || bars.__sig !== sig) {
    bars.__sig = sig;
    if (!cd) {
      bars.innerHTML = '<div class="ms-empty">Set our anniversary from the “days together” box to see the countdown</div>';
    } else {
      const vals = [];
      for (let k = 9; k >= 0; k--) if (cd.next + k <= 365) vals.push(cd.next + k);
      const max = vals[0];
      bars.innerHTML = vals.map((v, i) => {
        const back = vals.length - 1 - i;
        const today = back === 0;
        const dt = new Date(Date.now() - back * 864e5 + IST_MS);
        const lab = String(dt.getUTCDate()).padStart(2, '0') + '/' + String(dt.getUTCMonth() + 1).padStart(2, '0');
        return `<div class="ms-b cd${today ? ' now' : ''}">${back === 1 ? '<span class="cd-minus">−1</span>' : ''}<span class="cd-n">${v}</span><div class="ms-col" style="--p:${(v / max).toFixed(3)}"><i class="ms-fill" style="height:0"></i></div><span class="ms-bd">${today ? 'Today' : lab}</span></div>`;
      }).join('');
      bars.querySelectorAll('.ms-fill').forEach((f, i) => setTimeout(() => { f.style.height = '100%'; }, 120 + i * 80));
    }
  }
  msEl.querySelector('#msBadgeCount').textContent = `${claimed.size} of ${BDG.length} claimed`;
  msEl.querySelector('#msGrid').innerHTML = BDG.map((b) => {
    const open = days >= b.day;
    const got = claimed.has(b.id);
    return `<article class="ms-card${got ? ' got' : open ? ' ready' : ' lock'}"><span class="ms-medal">${badgeSVG(b, 72)}</span><b class="ms-name">${bdgEsc(b.name)}</b><i class="ms-when">Day ${b.day}</i>${got ? '<span class="ms-tag">Claimed ✓</span>' : open ? `<button class="ms-claim" type="button" data-claim="${b.id}">Claim</button>` : `<span class="ms-tag lock">Unlocks on day ${b.day}</span>`}</article>`;
  }).join('');
}

function openMilestones() {
  msBuild();
  msEl.classList.add('active');
  msEl.setAttribute('aria-hidden', 'false');
  msRefresh(true);
}
function closeMilestones() {
  if (!msEl) return;
  msEl.classList.remove('active');
  msEl.setAttribute('aria-hidden', 'true');
}
window.OSOpenMilestones = openMilestones;

function openClaim(b, src) {
  if (msBusy || !b || !src) return;
  msBusy = true;
  const ov = document.createElement('div');
  ov.className = 'bcl';
  ov.innerHTML = `<div class="bcl-rays"></div><button class="bcl-badge" type="button" aria-label="Claim ${bdgEsc(b.name)}">${badgeSVG(b, 190)}</button><div class="bcl-name">${bdgEsc(b.name)}</div><div class="bcl-hint" id="bclHint">Tap on badge to claim</div>`;
  document.body.appendChild(ov);
  const bd = ov.querySelector('.bcl-badge');
  const hint = ov.querySelector('#bclHint');
  ov.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 380, fill: 'forwards' });
  let ready = false;
  let done = false;

  requestAnimationFrame(() => {
    const r0 = src.getBoundingClientRect();
    const r1 = bd.getBoundingClientRect();
    const dx = r0.left + r0.width / 2 - (r1.left + r1.width / 2);
    const dy = r0.top + r0.height / 2 - (r1.top + r1.height / 2);
    const s = r0.width / Math.max(1, r1.width);
    const a = bd.animate(
      [{ transform: `translate(${dx}px, ${dy}px) scale(${s})` }, { transform: 'translate(0,0) scale(1.1)', offset: .72 }, { transform: 'translate(0,0) scale(1)' }],
      { duration: 950, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'both' }
    );
    a.onfinish = () => { ready = true; ov.classList.add('shine'); };
  });

  const close = (after) => {
    const x = ov.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 380, fill: 'forwards' });
    x.onfinish = () => { ov.remove(); msBusy = false; after?.(); };
  };
  ov.onclick = (e) => { if (e.target === bd || bd.contains(e.target) || done) return; if (ready) close(); };
  bd.onclick = async () => {
    if (!ready || done) return;
    done = true;
    const ids = new Set(OSB.me?.claimed || []);
    ids.add(b.id);
    const names = [...new Set([...(OSB.me?.names || []), ...OSB.pending])];
    const rec = { claimed: [...ids] };
    OSB.me = { ...(OSB.me || {}), names, ...rec };
    names.forEach((n) => OSB.byName.set(bdgKey(n), rec));
    window.dispatchEvent(new Event('badges-updated'));
    msRefresh();
    ov.classList.add('burst');
    hint.textContent = 'Badge claimed ✨';
    bd.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.22)' }, { transform: 'scale(1)' }], { duration: 520, easing: 'ease-out' });
    for (let i = 0; i < 18; i++) {
      const p = document.createElement('i');
      p.className = 'bcl-p';
      const ang = (i / 18) * Math.PI * 2;
      const d = 120 + Math.random() * 90;
      p.style.setProperty('--x', Math.cos(ang) * d + 'px');
      p.style.setProperty('--y', Math.sin(ang) * d + 'px');
      ov.appendChild(p);
    }
    try {
      await setDoc(doc(OSB.db, 'badges', OSB.uid), { claimed: [...ids], names }, { merge: true });
    } catch {
      say('Couldn’t save the badge, check your connection', 'error');
    }
    setTimeout(() => close(), 1500);
  };
}

/* ---------- Anniversary ---------- */
async function pickAnniv() {
  const v = prompt('Date we got together (YYYY-MM-DD)', annivDate || '');
  if (!v) return;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v + 'T00:00:00Z'))) return say('Use format YYYY-MM-DD', 'error');
  try {
    await setDoc(doc(O().db, 'settings', 'couple'), { startDate: v }, { merge: true });
    say('Saved 💞', 'success');
  } catch {
    say("Couldn't save date", 'error');
  }
}
addMenu('heart', 'Set our anniversary', pickAnniv);
addMenu('trophy', 'Milestones & badges', () => openMilestones());

function initAnniv() {
  const header = document.querySelector('.app-header');
  if (!header || $('annivCard')) return;
  const c = document.createElement('div');
  c.id = 'annivCard';
  c.className = 'anniv-card';
  c.onclick = pickAnniv;
  header.after(c);
  const draw = () => {
    if (!annivDate) { c.textContent = '💞 Tap to set the day we got together'; return; }
    const d = istDayNum() - dayNumOf(annivDate);
    c.innerHTML = `<span class="anniv-num">${Math.max(d, 0)}</span><span>days together 💞</span>`;
  };
  annivDraw = draw;
  draw();
  onSnapshot(doc(O().db, 'settings', 'couple'), (s) => {
    annivDate = s.data()?.startDate || null;
    draw();
    window.dispatchEvent(new Event('ist-midnight'));
    msRefresh(true);
  }, () => draw());
}

/* ---------- On this day ---------- */
function initOnThisDay() {
  const anchor = $('bento') || $('mainPageReminder');
  if (!anchor || $('otdCard')) return;
  const c = document.createElement('div');
  c.id = 'otdCard';
  c.className = 'otd-card hidden';
  anchor.after(c);
  const draw = () => {
    const n = new Date();
    const key = n.getDate() + '/' + n.getMonth();
    const hits = (O()?.memories?.() || []).filter(({ data }) => {
      if (!data.createdAt) return false;
      const d = new Date(tsSecs(data.createdAt) * 1000);
      return d.getDate() + '/' + d.getMonth() === key && d.getFullYear() < n.getFullYear();
    });
    c.classList.toggle('hidden', !hits.length);
    if (!hits.length) return;
    c.innerHTML = '<b>🕰️ On this day</b>';
    hits.slice(0, 4).forEach(({ id, data }) => {
      const d = new Date(tsSecs(data.createdAt) * 1000);
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = `${data.mood || '💖'} ${d.getFullYear()}`;
      b.onclick = () => openMemories(id);
      c.appendChild(b);
    });
  };
  addEventListener('memories-updated', draw);
  draw();
}

/* ---------- Photo attach ---------- */
const shrink = (file, max = 720) => new Promise((res, rej) => {
  const img = new Image();
  const url = URL.createObjectURL(file);
  img.onload = () => {
    URL.revokeObjectURL(url);
    const s = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.width * s));
    c.height = Math.max(1, Math.round(img.height * s));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    res(c.toDataURL('image/jpeg', 0.7));
  };
  img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('image load failed')); };
  img.src = url;
});

function initPhoto() {
  const trigger = $('moodTriggerBtn');
  const wrap = trigger?.parentElement;
  if (!wrap) return;
  let data = '';
  wrap.classList.add('compose-tools');
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'mood-trigger-btn';
  b.textContent = '📷 Photo';
  const f = document.createElement('input');
  f.type = 'file';
  f.accept = 'image/*';
  f.hidden = true;
  const pv = document.createElement('div');
  pv.className = 'photo-preview hidden';
  wrap.append(b, f);
  wrap.after(pv);
  const clear = () => { data = ''; pv.classList.add('hidden'); pv.innerHTML = ''; };
  b.onclick = () => f.click();
  f.onchange = async () => {
    const file = f.files[0];
    if (!file) return;
    try {
      data = await shrink(file);
      pv.innerHTML = `<img src="${data}" alt=""><button type="button" aria-label="Remove photo">×</button>`;
      pv.classList.remove('hidden');
      pv.querySelector('button').onclick = clear;
    } catch {
      say('Could not read photo', 'error');
    }
    f.value = '';
  };
  O().photo = () => data;
  O().clearPhoto = clear;
}

/* =========================================================
   OUR MEMORIES timeline
   ========================================================= */
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const mn = { el: $('memNotes'), list: $('mnList'), scroll: $('mnScroll'), cache: new Map() };
const secs = (m) => tsSecs(m.data.createdAt) || Date.now() / 1000;
const sortedMemories = () => [...(O()?.memories?.() || [])].sort((a, b) => secs(b) - secs(a));
const sigOf = ({ data: d }) => [
  window.OSBadges ? window.OSBadges.html(d.author).length : 0,
  d.text, d.mood, d.badge, !!d.pinned, !!d.photo, d.author, tsSecs(d.createdAt), tsSecs(d.editedAt)
].join('|');

const ACT = {
  pin: SV('<path d="M12 3.500l2.600 5.300 5.800.800-4.200 4.100 1 5.800L12 16.800 6.800 19.500l1-5.800L3.600 9.600l5.800-.8z"/>'),
  edit: SV('<path d="M4 20h4L19 9l-4-4L4 16zM13.500 6.500l4 4"/>'),
  del: SV('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12.200A1.500 1.500 0 0 0 8.500 20.500h7a1.500 1.500 0 0 0 1.500-1.300L18 7M9 7V4.500h6V7"/>')
};

const dayName = (d) => {
  const diff = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 864e5);
  return diff === 0 ? 'Today' : diff === 1 ? 'Yesterday' : d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
};

function buildCard(item) {
  const { id, data } = item;
  const el = document.createElement('article');
  el.className = 'mc';
  el.dataset.id = id;
  el.dataset.sig = sigOf(item);
  const d = data.createdAt ? new Date(tsSecs(data.createdAt) * 1000) : new Date();
  el.innerHTML = '<i class="mc-shine"></i><div class="mc-top"><div class="mc-mood"></div><div class="mc-meta"><b class="mc-by"></b><span class="mc-time"></span></div><span class="mc-pin" aria-hidden="true"></span></div><div class="mc-photo"></div><p class="mc-text"></p><div class="mc-foot"><span class="bcl-badge"></span><div class="mc-acts"></div></div>';
  el.querySelector('.mc-mood').textContent = data.mood || '💖';
  el.querySelector('.mc-by').innerHTML = bdgEsc(data.author || 'Someone') + (window.OSBadges ? window.OSBadges.html(data.author) : '');
  el.querySelector('.mc-time').textContent = d.toLocaleDateString([], { day: 'numeric', month: 'short' }) + ' · ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + (data.editedAt ? ' · edited' : '');
  el.querySelector('.mc-text').textContent = data.text || '';
  const bd = el.querySelector('.bcl-badge');
  if (data.badge) bd.textContent = data.badge; else bd.remove();
  if (typeof data.photo === 'string' && data.photo.startsWith('data:image/')) {
    const im = new Image();
    im.src = data.photo;
    im.alt = '';
    im.draggable = false;
    im.decoding = 'async';
    el.querySelector('.mc-photo').appendChild(im);
    el.classList.add('has-photo');
  } else {
    el.querySelector('.mc-photo').remove();
  }
  if (data.pinned) { el.classList.add('pinned'); el.querySelector('.mc-pin').innerHTML = ACT.pin; }
  else el.querySelector('.mc-pin').remove();

  const acts = el.querySelector('.mc-acts');
  const ref = () => doc(O().db, 'memories', id);
  const mk = (cls, label, svg, fn) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.setAttribute('aria-label', label);
    b.innerHTML = svg;
    b.onclick = (e) => { e.stopPropagation(); fn(); };
    acts.appendChild(b);
  };
  mk('pin' + (data.pinned ? ' on' : ''), data.pinned ? 'Unpin' : 'Pin', ACT.pin, () => updateDoc(ref(), { pinned: !data.pinned }).catch(() => say("Couldn't update", 'error')));
  if (data.author === O()?.name?.()) {
    mk('edit', 'Edit', ACT.edit, async () => {
      const v = prompt('Edit memory', data.text);
      if (v && v.trim()) {
        try { await updateDoc(ref(), { text: v.trim(), editedAt: serverTimestamp() }); say('Updated', 'success'); }
        catch { say("Couldn't update", 'error'); }
      }
    });
    mk('del', 'Delete', ACT.del, async () => {
      if (confirm('Delete this memory?')) {
        try { await deleteDoc(ref()); say('Deleted', 'info'); }
        catch { say("Couldn't delete", 'error'); }
      }
    });
  }
  el.addEventListener('click', (e) => { if (e.target.closest('button')) return; el.classList.toggle('open'); });
  return el;
}

function render(focusId) {
  if (!mn.el || !mn.list) return;
  const list = sortedMemories();
  const n = list.length;
  const seen = new Set();
  if ($('mnCount')) $('mnCount').textContent = String(n);
  if ($('mnHeroN')) $('mnHeroN').textContent = String(n);
  if ($('mnHeroS')) $('mnHeroS').textContent = n === 1 ? 'memory shared' : 'memories shared · newest first';
  const frag = document.createDocumentFragment();
  if (!n) {
    frag.appendChild(Object.assign(document.createElement('div'), {
      className: 'mn-none',
      innerHTML: '<span>💖</span><b>No memories yet</b><i>Share your first one and it will appear here.</i>'
    }));
  } else {
    let last = '';
    let i = 0;
    for (const it of list) {
      seen.add(it.id);
      const t = it.data.createdAt ? new Date(tsSecs(it.data.createdAt) * 1000) : new Date();
      const day = dayName(t);
      if (day !== last) {
        last = day;
        const h = document.createElement('div');
        h.className = 'mn-day';
        h.innerHTML = '<span></span><i></i>';
        h.firstChild.textContent = day;
        frag.appendChild(h);
      }
      let el = mn.cache.get(it.id);
      if (!el || el.dataset.sig !== sigOf(it)) {
        el = buildCard(it);
        mn.cache.set(it.id, el);
      }
      el.style.setProperty('--i', String(Math.min(i, 14)));
      el.classList.toggle('lit', i < 8 && !reduceMotion);
      frag.appendChild(el);
      i++;
    }
  }
  mn.cache.forEach((_, id) => { if (!seen.has(id)) mn.cache.delete(id); });
  mn.list.replaceChildren(frag);
  if (focusId) {
    const el = mn.cache.get(focusId);
    if (el) {
      setTimeout(() => {
        el.scrollIntoView({ block: 'center', behavior: reduceMotion ? 'auto' : 'smooth' });
        el.classList.remove('flash');
        void el.offsetWidth;
        el.classList.add('flash');
        setTimeout(() => el.classList.remove('flash'), 1800);
      }, 380);
    }
  }
}

function openMemories(id) {
  if (typeof id !== 'string') id = undefined;
  if (!mn.el) return;
  if (mn.scroll) mn.scroll.scrollTop = 0;
  mn.list?.classList.add('fresh');
  setTimeout(() => mn.list?.classList.remove('fresh'), 1600);
  mn.el.classList.add('active');
  mn.el.setAttribute('aria-hidden', 'false');
  render(id);
}
function closeMemories() {
  if (!mn.el) return;
  mn.el.classList.remove('active');
  mn.el.setAttribute('aria-hidden', 'true');
}
if (O()) O().openMemories = openMemories;
$('mnClose')?.addEventListener('click', closeMemories);
addEventListener('memories-updated', () => { if (mn.el?.classList.contains('active')) render(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && mn.el?.classList.contains('active')) closeMemories(); });

/* ---------- Start once logged in (safe against load-order races) ---------- */
let started = false;
function bootFeatures(tries = 0) {
  const os = O();
  if (!os?.auth || !os?.db) {
    if (tries < 20) setTimeout(() => bootFeatures(tries + 1), 200);
    return;
  }
  os.openMemories = openMemories;
  onAuthStateChanged(os.auth, (u) => {
    if (!u || started) return;
    started = true;
    startBadges(os.auth);
    initAnniv();
    initOnThisDay();
    initPhoto();
    setTimeout(checkReminders, 4000);
    setInterval(checkReminders, 15 * 60 * 1000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) checkReminders(); });

    const q = new URLSearchParams(location.search);
    const open = q.get('open');
    const prefill = (t) => setTimeout(() => {
      const i = document.getElementById('todoInput');
      if (i && t) { i.value = String(t).slice(0, 200); i.focus(); }
    }, 1100);
    if (open === 'todo' || open === 'note') setTimeout(() => O()?.openTodo?.(), 700);
    if (open === 'chats') setTimeout(() => document.getElementById('bnChat')?.click(), 900);
    if (q.get('share')) {
      const t = [q.get('title'), q.get('text'), q.get('url')].filter(Boolean).join(' — ');
      if (t) { setTimeout(() => O()?.openTodo?.(), 700); prefill(t); }
    }
    if (q.get('uri')) {
      const t = decodeURIComponent(q.get('uri')).replace(/^web\+ourspace:/i, '');
      if (t) { setTimeout(() => O()?.openTodo?.(), 700); prefill(t); }
    }
    if ('launchQueue' in window) {
      launchQueue.setConsumer(async (p) => {
        if (!p.files?.length) return;
        try {
          const t = (await (await p.files[0].getFile()).text()).trim().split('\n')[0];
          if (t) { setTimeout(() => O()?.openTodo?.(), 700); prefill(t); }
        } catch {}
      });
    }
  });
}
bootFeatures();

/* =========================================================
   SPECIAL DAYS + "OUR SPACE" WELCOME
   ========================================================= */
const SPECIAL = [
  { k: 'birth', m: 11, d: 19, theme: 'gold', icon: '🌟', small: 'The birth of our website', title: 'Today’s the birth of Our Space', msg: 'Today our little website came to life: a corner of the internet made only for us, for our memories, our stories and everything we’ll keep. Here’s to many more days inside it.' },
  { k: 'xmas', m: 12, d: 25, theme: 'xmas', icon: '🎄', small: 'Merry Christmas', title: 'Happy Christmas', msg: 'May your day glow with warmth, wonder and everything you love the most. Wishing you a Christmas as magical as you are.' },
  { k: 'newyear', m: 1, d: 1, theme: 'ny', icon: '🎆', small: 'A brand-new chapter', title: 'Happy New Year', msg: 'A fresh page, a new beginning. May this year be filled with love, light and moments worth remembering, together.' },
  { k: 'rose', m: 2, d: 7, theme: 'val', icon: '🌹', small: 'Valentine’s Week · Rose Day', title: 'Happy Rose Day', msg: 'A single rose says what words cannot. You are the most beautiful thing that ever bloomed in my life.' },
  { k: 'propose', m: 2, d: 8, theme: 'val', icon: '💍', small: 'Valentine’s Week · Propose Day', title: 'Happy Propose Day', msg: 'If I could choose again, a thousand times over, I would still choose you. Today and always, my heart says yes to us.' },
  { k: 'choco', m: 2, d: 9, theme: 'val', icon: '🍫', small: 'Valentine’s Week · Chocolate Day', title: 'Happy Chocolate Day', msg: 'Life is sweeter with you in it. Every moment with you tastes better than the finest chocolate.' },
  { k: 'teddy', m: 2, d: 10, theme: 'val', icon: '🧸', small: 'Valentine’s Week · Teddy Day', title: 'Happy Teddy Day', msg: 'Soft, warm and always there, just like you. Sending you the tightest teddy hug today.' },
  { k: 'promise', m: 2, d: 11, theme: 'val', icon: '🤝', small: 'Valentine’s Week · Promise Day', title: 'Happy Promise Day', msg: 'I promise to hold your hand through every season, to choose you every day, and to keep this love alive, always.' },
  { k: 'hug', m: 2, d: 12, theme: 'val', icon: '🤗', small: 'Valentine’s Week · Hug Day', title: 'Happy Hug Day', msg: 'Some places feel like home, and your arms are one of them. Here is a hug that lasts all day.' },
  { k: 'kiss', m: 2, d: 13, theme: 'val', icon: '💋', small: 'Valentine’s Week · Kiss Day', title: 'Happy Kiss Day', msg: 'A small kiss, a big feeling. Every moment with you is a love story I never want to end.' },
  { k: 'valentine', m: 2, d: 14, theme: 'val', icon: '❤️', small: 'The day of love', title: 'Happy Valentine’s Day', msg: 'You are my favourite hello and my hardest goodbye. Today and every day, my heart is yours.' }
];
const fxParam = (() => { try { return new URLSearchParams(location.search).get('fx'); } catch { return null; } })();
function activeSpecial() {
  const pv = fxParam && SPECIAL.find((s) => s.k === fxParam);
  if (pv) return pv;
  const n = new Date();
  const m = n.getMonth() + 1;
  const d = n.getDate();
  return SPECIAL.find((s) => s.m === m && s.d === d) || null;
}

const FX = { cv: null, ctx: null, dpr: 1, w: 0, h: 0, raf: 0, on: false, key: null, hitAt: 0, spawnAt: 0, last: 0, chkAt: 0, comets: [], dust: [], amb: [], tgt: null, blk: false, dirty: false, spr: null, pool: [] };
const BLOCKERS = '#auraPage.active,#osStart,#menuDrawer.active,#todoBottomSheet.active,#todoHistoryBottomSheet.active,#storyBottomSheet.active,#memNotes.active,#osWelcome.active,#frPage.active,#postPage.active,#chatApp.active,#authOverlay.active';

function fxSprites() {
  if (FX.spr) return FX.spr;
  const mk = (draw) => { const c = document.createElement('canvas'); c.width = c.height = 64; draw(c.getContext('2d')); return c; };
  const star = mk((g) => {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(255,248,214,.9)'); r.addColorStop(.22, 'rgba(255,214,120,.42)'); r.addColorStop(1, 'rgba(255,190,70,0)');
    g.fillStyle = r; g.fillRect(0, 0, 64, 64);
    g.fillStyle = '#fff8dc'; g.beginPath(); g.moveTo(32, 3); g.quadraticCurveTo(34, 30, 61, 32); g.quadraticCurveTo(34, 34, 32, 61); g.quadraticCurveTo(30, 34, 3, 32); g.quadraticCurveTo(30, 30, 32, 3); g.fill();
  });
  const dot = mk((g) => {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(255,244,200,1)'); r.addColorStop(.3, 'rgba(255,205,100,.55)'); r.addColorStop(1, 'rgba(255,180,60,0)');
    g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  });
  return (FX.spr = { star, dot });
}
function fxResize() {
  if (!FX.cv) return;
  FX.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  FX.w = innerWidth; FX.h = innerHeight;
  FX.cv.width = Math.round(FX.w * FX.dpr);
  FX.cv.height = Math.round(FX.h * FX.dpr);
  FX.ctx.setTransform(FX.dpr, 0, 0, FX.dpr, 0, 0);
}
function fxCanvas() {
  if (FX.cv) return FX.cv;
  const c = document.createElement('canvas');
  c.id = 'fxCanvas'; c.setAttribute('aria-hidden', 'true');
  c.style.cssText = 'position:fixed;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:120';
  document.body.appendChild(c);
  FX.cv = c; FX.ctx = c.getContext('2d'); fxResize();
  addEventListener('resize', fxResize);
  return c;
}
function fxTarget() {
  const t = $('bnTitle'); if (!t) return null;
  const r = t.getBoundingClientRect();
  if (!r.width || r.bottom < 40 || r.top > innerHeight - 90) return null;
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}
const fxNew = () => FX.pool.pop() || {};
function fxDust(x, y, vx, vy, life, size, star, grav) {
  if (FX.dust.length > 240) return;
  const p = fxNew();
  p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.life = p.max = life; p.s = size; p.star = star; p.g = grav; p.rot = Math.random() * 6.28;
  FX.dust.push(p);
}
function hitTitle(t) {
  const el = $('bnTitle'), now = performance.now();
  if (!el || now - FX.hitAt < 260) return;
  FX.hitAt = now;
  el.classList.remove('fx-hit'); void el.offsetWidth; el.classList.add('fx-hit');
  fxDust(t.x, t.y, 0, 0, .4, 90, false, 0);
  for (let k = 0; k < 14; k++) {
    const a = Math.random() * 6.283, v = 50 + Math.random() * 120;
    fxDust(t.x, t.y, Math.cos(a) * v, Math.sin(a) * v, .6 + Math.random() * .5, 7 + Math.random() * 9, Math.random() < .55, 30);
  }
}
function spawnComet(now) {
  const W = FX.w, H = FX.h, r = Math.random();
  let x0, y0;
  if (r < .38) { x0 = -30; y0 = H * (.2 + Math.random() * .7); }
  else if (r < .76) { x0 = W + 30; y0 = H * (.2 + Math.random() * .7); }
  else { x0 = W * Math.random(); y0 = H + 30; }
  const c = fxNew();
  c.x0 = x0; c.y0 = y0;
  c.c1x = W * Math.random(); c.c1y = H * (.25 + Math.random() * .6);
  c.c2x = W * Math.random(); c.c2y = H * (.05 + Math.random() * .5);
  c.t0 = now; c.dur = 3200 + Math.random() * 2400; c.ph = Math.random() * 6.28; c.amp = 12 + Math.random() * 22; c.size = 14 + Math.random() * 14; c.last = 0;
  FX.comets.push(c);
}
function fxClear() {
  FX.pool.push(...FX.comets, ...FX.dust, ...FX.amb);
  FX.comets.length = FX.dust.length = FX.amb.length = 0;
  if (FX.ctx && FX.dirty) { FX.ctx.clearRect(0, 0, FX.w, FX.h); FX.dirty = false; }
}
function fxFrame(now) {
  FX.raf = requestAnimationFrame(fxFrame);
  if (now - FX.chkAt > 150) { FX.chkAt = now; FX.blk = document.hidden || !!document.querySelector(BLOCKERS); FX.tgt = FX.blk ? null : fxTarget(); }
  const t = FX.tgt;
  if (!t) { fxClear(); FX.last = now; return; }
  const dt = Math.min(.05, (now - FX.last) / 1000); FX.last = now;
  const ctx = FX.ctx, spr = FX.spr;
  if (now > FX.spawnAt && FX.comets.length < (reduceMotion ? 5 : 15)) {
    spawnComet(now);
    if (!reduceMotion && Math.random() < .4) spawnComet(now);
    FX.spawnAt = now + (reduceMotion ? 900 : 230 + Math.random() * 260);
  }
  if (!reduceMotion && FX.amb.length < 16 && Math.random() < .12) {
    const a = fxNew();
    a.x = Math.random() * FX.w; a.y = FX.h * (.12 + Math.random() * .78); a.life = a.max = 1.6 + Math.random() * 1.6; a.s = 8 + Math.random() * 14;
    FX.amb.push(a);
  }
  ctx.clearRect(0, 0, FX.w, FX.h); ctx.globalCompositeOperation = 'lighter'; FX.dirty = true;
  for (let i = FX.amb.length - 1; i >= 0; i--) {
    const a = FX.amb[i]; a.life -= dt;
    if (a.life <= 0) { FX.pool.push(a); FX.amb[i] = FX.amb[FX.amb.length - 1]; FX.amb.pop(); continue; }
    ctx.globalAlpha = Math.sin(Math.PI * (1 - a.life / a.max)) * .85;
    ctx.drawImage(spr.star, a.x - a.s / 2, a.y - a.s / 2, a.s, a.s);
  }
  for (let i = FX.comets.length - 1; i >= 0; i--) {
    const b = FX.comets[i], u = (now - b.t0) / b.dur;
    if (u >= 1) { FX.pool.push(b); FX.comets[i] = FX.comets[FX.comets.length - 1]; FX.comets.pop(); hitTitle(t); continue; }
    const e = u * u * (3 - 2 * u) * .35 + u * .65, iu = 1 - e;
    let x = iu ** 3 * b.x0 + 3 * iu * iu * e * b.c1x + 3 * iu * e * e * b.c2x + e ** 3 * t.x;
    let y = iu ** 3 * b.y0 + 3 * iu * iu * e * b.c1y + 3 * iu * e * e * b.c2y + e ** 3 * t.y;
    const dx = 3 * iu * iu * (b.c1x - b.x0) + 6 * iu * e * (b.c2x - b.c1x) + 3 * e * e * (t.x - b.c2x);
    const dy = 3 * iu * iu * (b.c1y - b.y0) + 6 * iu * e * (b.c2y - b.c1y) + 3 * e * e * (t.y - b.c2y);
    const len = Math.hypot(dx, dy) || 1, wob = Math.sin(u * 12 + b.ph) * b.amp * (1 - u * .85);
    x += (-dy / len) * wob; y += (dx / len) * wob;
    const sc = u > .9 ? Math.max(.2, 1 - (u - .9) * 8) : 1, op = u < .05 ? u / .05 : u > .94 ? (1 - u) / .06 : 1;
    const s = b.size * sc * (.85 + .25 * Math.sin(now * .018 + b.ph));
    ctx.globalAlpha = op * .55; ctx.drawImage(spr.dot, x - s, y - s, s * 2, s * 2);
    ctx.globalAlpha = op; ctx.drawImage(spr.star, x - s / 2, y - s / 2, s, s);
    if (now - b.last > 42) {
      b.last = now;
      fxDust(x + (Math.random() - .5) * 6, y + (Math.random() - .5) * 6, (Math.random() - .5) * 20, 6 + Math.random() * 16, .7 + Math.random() * .5, 5 + Math.random() * 7, Math.random() < .3, 14);
    }
  }
  for (let i = FX.dust.length - 1; i >= 0; i--) {
    const p = FX.dust[i]; p.life -= dt;
    if (p.life <= 0) { FX.pool.push(p); FX.dust[i] = FX.dust[FX.dust.length - 1]; FX.dust.pop(); continue; }
    p.x += p.vx * dt; p.y += p.vy * dt; p.vy += p.g * dt; p.vx *= .985;
    const k = p.life / p.max, s = p.s * (.4 + .6 * k);
    ctx.globalAlpha = k * k * .95;
    ctx.drawImage(p.star ? spr.star : spr.dot, p.x - s / 2, p.y - s / 2, s, s);
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
}
function syncFx() {
  const sp = activeSpecial(), t = $('bnTitle');
  t?.classList.toggle('fx-on', !!sp);
  if (sp && !FX.on) { FX.on = true; fxCanvas(); fxSprites(); FX.last = performance.now(); FX.raf = requestAnimationFrame(fxFrame); }
  if (!sp && FX.on) { FX.on = false; cancelAnimationFrame(FX.raf); fxClear(); t?.classList.remove('fx-hit'); }
  FX.key = sp ? sp.k : null;
}
syncFx();
setInterval(syncFx, 15000);
document.addEventListener('visibilitychange', syncFx);
setTimeout(syncFx, 1500);
setTimeout(syncFx, 4000);

/* ---------- Opening animation ---------- */
(() => {
  const st = $('osStart'); if (!st) return;
  const t0 = performance.now();
  const done = () => { st.remove(); };
  st.addEventListener('click', () => {
    if (performance.now() - t0 > 1200) {
      st.style.transition = 'opacity .4s ease';
      st.style.opacity = '0';
      st.style.pointerEvents = 'none';
      setTimeout(done, 450);
    }
  });
  setTimeout(done, 5700);
})();

/* ---------- Our Space welcome ---------- */
const ow = $('osWelcome');
const OW_GLYPHS = { gold: ['✦', '·', '✧'], xmas: ['❄', '❅', '✦'], ny: ['✦', '✧', '★'], val: ['❤', '✿', '♥'] };
let owOpen = false, owTok = 0, owTimers = [], fwTimer = 0, owSpecial = null;
const owLater = (fn, ms) => { const id = setTimeout(fn, ms); owTimers.push(id); };

function owDustBuild(theme, icon) {
  const g = (OW_GLYPHS[theme] || OW_GLYPHS.gold).slice();
  if (icon && theme === 'val') g.push(icon);
  $('owDust').innerHTML = Array.from({ length: reduceMotion ? 10 : 34 }, () => {
    const c = g[(Math.random() * g.length) | 0];
    return `<i style="--x:${(Math.random() * 100).toFixed(1)}%;--s:${(8 + Math.random() * 14).toFixed(0)}px;--t:${(7 + Math.random() * 8).toFixed(1)}s;--dl:${(-Math.random() * 12).toFixed(1)}s;--sw:${((Math.random() - .5) * 60).toFixed(0)}px">${c}</i>`;
  }).join('');
}
function owBurst(x, y, n, r) {
  const box = $('owFw'), c = document.createElement('div');
  c.className = 'fw'; c.style.left = x + '%'; c.style.top = y + '%';
  c.innerHTML = Array.from({ length: n }, (_, i) => `<b style="--a:${(360 / n) * i}deg;--r:${r * (.7 + Math.random() * .5)}px;--c:${['#ffe7a8', '#f6c85a', '#fff', '#ffb8cf'][(Math.random() * 4) | 0]}"></b>`).join('');
  box.appendChild(c);
  setTimeout(() => c.remove(), 1400);
}
function owReveal() {
  if (!owOpen || !ow.classList.contains('stage') || ow.classList.contains('revealed')) return;
  ow.classList.add('revealed');
  navigator.vibrate?.(14);
  owBurst(50, 46, 22, 150);
  if (!reduceMotion) {
    owLater(() => owBurst(26, 30, 14, 90), 350);
    owLater(() => owBurst(76, 36, 14, 90), 600);
    if (owSpecial && (owSpecial.theme === 'ny' || owSpecial.theme === 'gold')) {
      fwTimer = setInterval(() => owBurst(12 + Math.random() * 76, 12 + Math.random() * 50, 16, 80 + Math.random() * 60), 900);
    }
  }
}
function openSpace() {
  if (owOpen || !ow) return;
  owOpen = true;
  const tok = ++owTok;
  owSpecial = activeSpecial();
  ow.className = 'ow t-' + (owSpecial ? owSpecial.theme : 'gold');
  owDustBuild(owSpecial ? owSpecial.theme : 'gold', owSpecial?.icon);
  if (owSpecial) {
    $('owGiftIc').textContent = owSpecial.icon;
    $('owEmoji').textContent = owSpecial.icon;
    $('owSmall').textContent = owSpecial.small;
    $('owWishTitle').textContent = owSpecial.title;
    $('owMsg').textContent = owSpecial.msg;
    $('owDate').textContent = new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    ow.classList.add('has-wish');
  }
  ow.classList.add('active');
  ow.setAttribute('aria-hidden', 'false');
  document.documentElement.style.overflow = 'hidden';
  void ow.offsetWidth;
  ow.classList.add('play');
  owLater(() => { if (tok === owTok) ow.classList.add('stage'); }, reduceMotion ? 500 : 4300);
}
function closeSpace() {
  if (!owOpen) return;
  owOpen = false;
  owTok++;
  owTimers.forEach(clearTimeout);
  owTimers = [];
  clearInterval(fwTimer);
  ow.classList.remove('active');
  ow.setAttribute('aria-hidden', 'true');
  document.documentElement.style.overflow = '';
  setTimeout(() => { if (!owOpen) { $('owFw').innerHTML = ''; $('owDust').innerHTML = ''; ow.classList.remove('play', 'stage', 'revealed'); } }, 700);
}
if (O()) { O().openSpace = openSpace; O().closeSpace = closeSpace; }
$('owClose')?.addEventListener('click', closeSpace);
$('owGift')?.addEventListener('click', owReveal);



