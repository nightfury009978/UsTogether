import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { doc, setDoc, getDoc, collection, onSnapshot, updateDoc, deleteDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
const $ = (id) => document.getElementById(id);
const O = () => window.OS;
const LS = {
get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
del: (k) => { try { localStorage.removeItem(k); } catch {} }
};
const say = (m, ty) => O()?.toast(m, ty);
/* premium line icons used by the menu (shared with premium.js) */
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
const li = document.createElement('li');
li.innerHTML = `<span class="di-icon">${ICONS[iconKey] || ''}</span><span class="di-label">${label}</span><span class="chevron">&rsaquo;</span>`;
li.onclick = () => { $('closeDrawerBtn').click(); fn(); };
$('settingsList').appendChild(li);
}
/* ---------- Always dark (no light mode) ---------- */
document.documentElement.dataset.theme = 'dark';
document.querySelector('meta[name=theme-color]')?.setAttribute('content', '#0d0b0a');
LS.del('theme');
/* ---------- Install prompt ---------- */
let installEvt;
addEventListener('beforeinstallprompt', (e) => {
e.preventDefault(); installEvt = e;
addMenu('install', 'Install app', () => { installEvt?.prompt(); installEvt = null; });
});
/* ---------- PIN + biometric lock ---------- */
const sha = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('os:' + s)))]
.map((b) => b.toString(16).padStart(2, '0')).join('');
const lock = document.createElement('div');
lock.id = 'lockScreen'; lock.className = 'auth-overlay';
lock.innerHTML = `<div class="auth-card"><h2>Locked 🔒</h2><p class="auth-sub">Enter your PIN</p>
<div class="auth-inputs"><input id="lockPin" type="password" inputmode="numeric" maxlength="8" placeholder="PIN"></div>
<button id="lockBtn" class="auth-btn">Unlock</button>
<button id="bioBtn" class="cancel-btn" style="margin-top:10px;display:none">Use fingerprint / face</button></div>`;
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
await navigator.credentials.get({ publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)), allowCredentials: [{ type: 'public-key', id }], userVerification: 'required' } });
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
const c = await navigator.credentials.create({ publicKey: {
challenge: crypto.getRandomValues(new Uint8Array(32)), rp: { name: 'Our Space' },
user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'us', displayName: 'us' },
pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required' } } });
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
LS.set('pinHash', await sha(p)); say('PIN lock on 🔒', 'success');
if (window.PublicKeyCredential && confirm('Also enable fingerprint / face unlock?')) enableBio();
});
/* ---------- Reminders ---------- */
async function checkReminders() {
if (LS.get('notif') !== '1' || !('Notification' in window) || Notification.permission !== 'granted') return;
const today = O().today();
if (LS.get('notifDay') === today) return;
const due = O().todos().filter(({ data }) => !data.completed && data.dueDate && data.dueDate <= today);
if (!due.length) return;
LS.set('notifDay', today);
const opts = { body: due.slice(0, 3).map(({ data }) => '• ' + data.task).join('\n'), icon: 'icons/launchericon-192x192.png', badge: 'icons/launchericon-96x96.png', tag: 'todo-due' };
const reg = await navigator.serviceWorker?.ready;
reg ? reg.showNotification('Tasks due 📌', opts) : new Notification('Tasks due 📌', opts);
}
addMenu('bell', 'Task reminders', async () => {
if (!('Notification' in window)) return say('Notifications not supported here', 'error');
if (await Notification.requestPermission() === 'granted') { LS.set('notif', '1'); say('Reminders on 🔔', 'success'); checkReminders(); }
else say('Notification permission denied', 'error');
});
/* =========================================================
MILESTONES + BADGES
- "Next milestone" on Home opens the Milestones page: a countdown bar graph + 10 badges.
- The countdown changes every day at 12:00 am IST (India time), whatever the phone's own time zone is.
- A badge unlocks on day 1, 3, 5, 7 … 19 after the person's first login and is kept once claimed.
- Claimed badges are saved in Firestore (badges/{uid}) and appear after the person's name everywhere.
- HOST_NAMES: the host never waits, every badge is claimable straight away.
========================================================= */
const HOST_NAMES = ['abhay', 'abhay1117'];
/* ---------- India time (IST): the day changes at 12:00 am IST ---------- */
const IST_MS = 19800000;
const istDayNum = (t = Date.now()) => Math.floor((t + IST_MS) / 864e5);
const istKey = (t = Date.now()) => new Date(t + IST_MS).toISOString().slice(0, 10);
const dayNumOf = (key) => Math.floor(Date.parse(key + 'T00:00:00Z') / 864e5);
const msToIstMidnight = () => (istDayNum() + 1) * 864e5 - IST_MS - Date.now();
/* ---------- the 10 badges (clouds, moons, waves, thunder) ---------- */
const BDG = [
{ id: 1, day: 1, name: 'Cloud Nine', scene: 'cloud', rim: ['#f3c9a0', '#a8642f', '#6e3a14'] },
{ id: 2, day: 3, name: 'Crescent Moon', scene: 'crescent', rim: ['#ffffff', '#9aa6bd', '#58627a'] },
{ id: 3, day: 5, name: 'Full Moon', scene: 'full', rim: ['#ffffff', '#aab4c8', '#626c84'] },
{ id: 4, day: 7, name: 'Ocean Waves', scene: 'waves', rim: ['#d7f6ff', '#4fa3b8', '#1d5668'] },
{ id: 5, day: 9, name: 'Thunder', scene: 'thunder', rim: ['#fff1b8', '#cf9a22', '#7a5208'] },
{ id: 6, day: 11, name: 'Storm Cloud', scene: 'storm', rim: ['#fff1b8', '#cf9a22', '#7a5208'] },
{ id: 7, day: 13, name: 'Moonlit Sea', scene: 'moonsea', rim: ['#e8f0ff', '#7e93c4', '#3a4a78'] },
{ id: 8, day: 15, name: 'Harvest Moon', scene: 'harvest', rim: ['#ffd9a8', '#c47a2a', '#6e3a0c'] },
{ id: 9, day: 17, name: 'Tempest', scene: 'tempest', rim: ['#fff1b8', '#d9a52b', '#7a5208'] },
{ id: 10, day: 19, name: 'Celestial', scene: 'celestial', rim: ['#fffbe6', '#f0c24a', '#9a6a0c'] }
];
const BDG_MAX = 19;
let gseq = 0;
const STARS = [[14, 20, 1], [26, 12, .8], [38, 24, .9], [58, 14, 1.1], [72, 22, .8], [82, 34, 1], [20, 40, .7], [76, 50, .7], [48, 10, .8]];
const bdStars = (a = .85) => STARS.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" opacity="${a}"/>`).join('') + '<path d="M30 30v5M27.500 32.500h5M70 18v4M68 20h4" stroke="#fff" stroke-width=".8" opacity=".7"/>';
const sceneDefs = (P) => `
<linearGradient id="${P('cl')}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".55" stop-color="#e2e9f5"/><stop offset="1" stop-color="#a9b8d2"/></linearGradient>
<linearGradient id="${P('cd')}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7a869e"/><stop offset=".6" stop-color="#3f495e"/><stop offset="1" stop-color="#1f2536"/></linearGradient>
<radialGradient id="${P('mn')}" cx=".36" cy=".3" r=".85"><stop offset="0" stop-color="#fffef2"/><stop offset=".45" stop-color="#efe6c6"/><stop offset=".8" stop-color="#c8bc94"/><stop offset="1" stop-color="#9a8e6a"/></radialGradient>
<radialGradient id="${P('om')}" cx=".36" cy=".3" r=".85"><stop offset="0" stop-color="#fff0b0"/><stop offset=".5" stop-color="#ffb04a"/><stop offset="1" stop-color="#d4551a"/></radialGradient>
<linearGradient id="${P('bo')}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fffbe0"/><stop offset=".5" stop-color="#ffe45a"/><stop offset="1" stop-color="#ff9e1a"/></linearGradient>
<linearGradient id="${P('w1')}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#46c9d8"/><stop offset="1" stop-color="#0b5f80"/></linearGradient>
<linearGradient id="${P('w2')}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1f93b8"/><stop offset="1" stop-color="#083c66"/></linearGradient>
<linearGradient id="${P('w3')}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0f6a96"/><stop offset="1" stop-color="#04203f"/></linearGradient>
<filter id="${P('g')}" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="2.4"/></filter>
<filter id="${P('g2')}" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="1"/></filter>`;
const bdSky = (P, a, b, c) => `<defs><linearGradient id="${P('sk')}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/>${c ? `<stop offset=".55" stop-color="${b}"/><stop offset="1" stop-color="${c}"/>` : `<stop offset="1" stop-color="${b}"/>`}</linearGradient></defs><rect width="96" height="96" fill="url(#${P('sk')})"/>`;
const bdCloud = (P, x, y, s, dark) => `<g transform="translate(${x} ${y}) scale(${s})"><ellipse cx="2" cy="16" rx="25" ry="4" fill="rgba(0,0,0,.28)" filter="url(#${P('g2')})"/><g fill="url(#${P(dark ? 'cd' : 'cl')})"><ellipse cx="0" cy="8" rx="27" ry="9.500"/><circle cx="-13" cy="2" r="10.500"/><circle cx="2" cy="-6" r="14"/><circle cx="17" cy="1" r="10"/></g><path d="M-8-9c5-5 14-4 17 2" fill="none" stroke="rgba(255,255,255,${dark ? .25 : .8})" stroke-width="1.600" stroke-linecap="round"/></g>`;
const bdMoon = (P, cx, cy, r) => `<circle cx="${cx}" cy="${cy}" r="${r * 1.7}" fill="rgba(255,248,215,.42)" filter="url(#${P('g')})"/><circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#${P('mn')})"/><g fill="rgba(120,106,72,.32)"><circle cx="${cx - r * .32}" cy="${cy - r * .2}" r="${r * .2}"/><circle cx="${cx + r * .28}" cy="${cy + r * .08}" r="${r * .28}"/><circle cx="${cx - r * .1}" cy="${cy + r * .45}" r="${r * .15}"/><circle cx="${cx + r * .42}" cy="${cy - r * .42}" r="${r * .12}"/></g><circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="rgba(255,255,255,.35)" stroke-width=".8"/>`;
const bdBolt = (P, x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})"><path d="M56 6L34 50h13l-9 40 30-52H53l9-32z" fill="#ffe27a" opacity=".8" filter="url(#${P('g')})"/><path d="M56 6L34 50h13l-9 40 30-52H53l9-32z" fill="url(#${P('bo')})" stroke="#fffbe0" stroke-width="1" stroke-linejoin="round"/></g>`;
const bdWaves = (P, y, foam = true) => `<path d="M0 ${y}c14-9 26 9 40 0s26-9 40 0 12 4 16 2V96H0z" fill="url(#${P('w1')})"/><path d="M0 ${y + 11}c12 8 28-8 42 0s28 8 54-3V96H0z" fill="url(#${P('w2')})"/><path d="M0 ${y + 22}c16-7 30 7 48 0s30-6 48 2V96H0z" fill="url(#${P('w3')})"/>${foam ? `<path d="M0 ${y}c14-9 26 9 40 0s26-9 40 0 12 4 16 2" fill="none" stroke="rgba(255,255,255,.85)" stroke-width="1.400" stroke-linecap="round"/><path d="M0 ${y + 11}c12 8 28-8 42 0s28 8 54-3" fill="none" stroke="rgba(255,255,255,.45)" stroke-width="1"/>` : ''}`;
const SCENES = {
cloud: (P) => `${bdSky(P, '#4f9cf5', '#bfe0ff')}<circle cx="70" cy="26" r="22" fill="rgba(255,244,190,.85)" filter="url(#${P('g')})"/><circle cx="70" cy="26" r="9" fill="#fff6c8"/>${bdCloud(P, 46, 52, 1.250)}${bdCloud(P, 24, 36, .55)}`,
crescent: (P) => `${bdSky(P, '#060a1e', '#26306e')}${bdStars()}<circle cx="44" cy="46" r="30" fill="rgba(255,250,225,.3)" filter="url(#${P('g')})"/><defs><mask id="${P('cm')}"><rect width="96" height="96" fill="#fff"/><circle cx="58" cy="40" r="24" fill="#000"/></mask></defs><circle cx="42" cy="48" r="25" fill="url(#${P('mn')})" mask="url(#${P('cm')})"/>`,
full: (P) => `${bdSky(P, '#050818', '#1a2352')}${bdStars(.7)}${bdMoon(P, 48, 46, 25)}<path d="M0 70c20-8 40 4 96-6v10c-30 10-60-4-96 6z" fill="rgba(160,175,215,.35)" filter="url(#${P('g2')})"/>${bdCloud(P, 70, 72, .6, true)}`,
waves: (P) => `${bdSky(P, '#0c3552', '#2fb5c4')}<circle cx="66" cy="34" r="14" fill="rgba(255,240,190,.55)" filter="url(#${P('g')})"/><circle cx="66" cy="34" r="6" fill="#fff4cc"/>${bdWaves(P, 50)}`,
thunder: (P) => `${bdSky(P, '#12082a', '#3b1d6b', '#10061f')}<circle cx="50" cy="44" r="26" fill="rgba(210,190,255,.28)" filter="url(#${P('g')})"/>${bdBolt(P, -4, 0, 1)}`,
storm: (P) => `${bdSky(P, '#161d2b', '#3b4660')}<g stroke="rgba(190,210,255,.5)" stroke-width="1" stroke-linecap="round"><path d="M20 58l-3 8M30 62l-3 8M66 58l-3 8M76 64l-3 8M58 70l-3 8M40 72l-3 8"/></g>${bdCloud(P, 48, 28, 1.350, true)}${bdBolt(P, 14, 16, .62)}`,
moonsea: (P) => `${bdSky(P, '#060a1c', '#1b2656')}${bdStars(.7)}${bdMoon(P, 48, 28, 16)}<path d="M48 46v20" stroke="rgba(255,244,200,.55)" stroke-width="7" stroke-linecap="round" filter="url(#${P('g')})"/>${bdWaves(P, 56)}`,
harvest: (P) => `${bdSky(P, '#1f0c2e', '#a8402a', '#ff9a45')}${bdStars(.55)}<circle cx="48" cy="52" r="34" fill="rgba(255,150,60,.45)" filter="url(#${P('g')})"/><circle cx="48" cy="52" r="26" fill="url(#${P('om')})"/><g fill="rgba(150,60,10,.28)"><circle cx="40" cy="45" r="5"/><circle cx="56" cy="56" r="6.500"/><circle cx="46" cy="64" r="3.500"/></g><path d="M0 60c18-6 34 4 52-2s30 2 44-4v14c-16 6-30-2-46 4s-34-2-50 4z" fill="#2c1530" opacity=".9"/><path d="M0 74c20-6 36 4 54-2s28 2 42-2v26H0z" fill="#170a1d"/>`,
tempest: (P) => `${bdSky(P, '#0c1a26', '#25414f')}${bdCloud(P, 48, 22, 1.300, true)}${bdBolt(P, 8, 10, .7)}${bdWaves(P, 56)}`,
celestial: (P) => `${bdSky(P, '#0a1030', '#2a2b7a', '#0f6f86')}<path d="M0 40c24-18 48 6 96-16V6H0z" fill="rgba(90,255,200,.16)" filter="url(#${P('g')})"/>${bdStars()}<circle cx="48" cy="40" r="25" fill="none" stroke="rgba(255,236,170,.55)" stroke-width="1.200"/>${bdMoon(P, 48, 40, 17)}${bdCloud(P, 20, 52, .55)}${bdCloud(P, 78, 50, .6)}${bdBolt(P, 28, 34, .34)}${bdWaves(P, 66)}`
};
function badgeSVG(b, size) {
const k = 'b' + (++gseq), P = (n) => k + n, r = b.rim;
return `<svg viewBox="0 0 96 96" width="${size}" height="${size}" aria-hidden="true"><defs><linearGradient id="${P('r')}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${r[0]}"/><stop offset=".45" stop-color="${r[1]}"/><stop offset=".55" stop-color="${r[0]}"/><stop offset="1" stop-color="${r[2]}"/></linearGradient><linearGradient id="${P('r2')}" x1="1" y1="1" x2="0" y2="0"><stop offset="0" stop-color="${r[0]}"/><stop offset="1" stop-color="${r[2]}"/></linearGradient><clipPath id="${P('c')}"><circle cx="48" cy="48" r="37"/></clipPath>${sceneDefs(P)}</defs><circle cx="48" cy="48" r="46" fill="url(#${P('r')})"/><circle cx="48" cy="48" r="43" fill="none" stroke="rgba(255,255,255,.5)" stroke-width=".9"/><circle cx="48" cy="48" r="40.500" fill="url(#${P('r2')})"/><circle cx="48" cy="48" r="38.500" fill="#07070d"/><g clip-path="url(#${P('c')})">${SCENES[b.scene](P)}</g><circle cx="48" cy="48" r="37" fill="none" stroke="rgba(255,255,255,.28)" stroke-width="1"/><path d="M16 38A34 34 0 0 1 56 13" fill="none" stroke="rgba(255,255,255,.5)" stroke-width="2.200" stroke-linecap="round"/><circle cx="48" cy="48" r="46" fill="none" stroke="rgba(0,0,0,.35)" stroke-width=".8"/></svg>`;
}
const bdgKey = (n) => String(n || '').trim().toLowerCase().replace(/^@/, '');
const bdgEsc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const OSB = window.OSBadges = {
byName: new Map(), me: null, pending: new Set(), uid: null, db: null,
claimed(name) { const d = this.byName.get(bdgKey(name)); return d ? [...d.claimed] : []; },
svg(id, size) { return BDG[id - 1] ? badgeSVG(BDG[id - 1], size) : ''; },
nameOf(id) { return BDG[id - 1] ? BDG[id - 1].name : ''; },
/* the little claimed badges that sit after a name (top 3, "+n" for the rest) */
html(name) {
const d = this.byName.get(bdgKey(name)); if (!d || !d.claimed.length) return '';
const ids = [...d.claimed].sort((a, b) => b - a), show = ids.slice(0, 3).sort((a, b) => a - b);
return `<span class="bdg-row" title="${ids.length} badge${ids.length > 1 ? 's' : ''} claimed">${show.map((i) => `<span class="bdg-m">${badgeSVG(BDG[i - 1], 18)}</span>`).join('')}${ids.length > 3 ? `<em class="bdg-more">+${ids.length - 3}</em>` : ''}</span>`;
},
addName(n) { const k = bdgKey(n); if (!k) return; this.pending.add(k); if (this.uid) saveNames(); },
isHost() { const names = new Set([...(this.me && this.me.names || []), ...this.pending]); return HOST_NAMES.some((h) => names.has(h)); }
};
async function saveNames() {
try {
const ref = doc(OSB.db, 'badges', OSB.uid);
const names = new Set([...(OSB.me && OSB.me.names || []), ...OSB.pending]);
if (OSB.me && (OSB.me.names || []).length === names.size) return;
await setDoc(ref, { names: [...names] }, { merge: true });
} catch {}
}
function bdgDays() {
const f = OSB.me && OSB.me.first, real = f ? istDayNum() - dayNumOf(f) + 1 : 1;
return OSB.isHost() ? Math.max(real, BDG_MAX) : Math.max(real, 1);
}
/* countdown shown on Home ("Next milestone") and drawn as the bar graph */
let annivDraw = null;
function countdown() {
if (typeof annivDate === 'undefined' || !annivDate) return null;
const d = istDayNum() - dayNumOf(annivDate); if (!(d >= 0)) return null;
const yr = Math.floor(d / 365) + 1, next = 365 * yr - d;
return { d, yr, next };
}
let bdgUnsub = null;
function startBadges() {
onAuthStateChanged(O().auth, async (u) => {
if (bdgUnsub) { bdgUnsub(); bdgUnsub = null; }
OSB.uid = u ? u.uid : null; OSB.db = O().db; OSB.me = null;
if (!u) return;
OSB.pending.add(bdgKey(O().name()));
bdgUnsub = onSnapshot(collection(OSB.db, 'badges'), (s) => {
OSB.byName.clear();
s.forEach((d) => {
const v = d.data(), rec = { claimed: (v.claimed || []).map(Number).filter((n) => n >= 1 && n <= BDG.length) };
(v.names || []).forEach((n) => OSB.byName.set(bdgKey(n), rec));
if (d.id === OSB.uid) OSB.me = { ...v, claimed: rec.claimed };
});
window.dispatchEvent(new Event('badges-updated')); msRefresh();
}, () => {});
try {
const ref = doc(OSB.db, 'badges', u.uid), s = await getDoc(ref), v = s.exists() ? s.data() : {};
const names = new Set([...(v.names || []), ...OSB.pending]), patch = { names: [...names], name: O().name() };
if (!v.first) patch.first = istKey();
await setDoc(ref, patch, { merge: true });
} catch {}
});
/* new day at 12:00 am IST: redraw the countdown everywhere */
const midnight = () => setTimeout(() => { try { annivDraw && annivDraw(); } catch {} window.dispatchEvent(new Event('ist-midnight')); msRefresh(true); midnight(); }, msToIstMidnight() + 1500);
midnight();
document.addEventListener('visibilitychange', () => { if (!document.hidden) { try { annivDraw && annivDraw(); } catch {} msRefresh(); } });
}
/* ---------- the Milestones page ---------- */
let msEl = null, msBusy = false;
function msBuild() {
if (msEl) return msEl;
msEl = document.createElement('div'); msEl.id = 'msPage'; msEl.className = 'story-bottom-sheet td-page ms-page'; msEl.setAttribute('aria-hidden', 'true');
msEl.innerHTML = `<div class="td-bg"></div><header class="td-top"><button class="td-x" id="msClose" type="button" aria-label="Back"><svg class="back-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button><div class="td-ttl">Milestones</div><span class="ms-spark" aria-hidden="true">✦</span></header>
<div class="td-scroll ms-scroll"><section class="td-hero ms-hero"><div class="td-date" id="msK">Next milestone</div><div class="td-day" id="msDay">–</div><div class="ms-sub" id="msSub"></div><div class="todo-progress-wrap"><div class="todo-progress-bar"><div id="msProg" class="todo-progress-fill"></div></div><span id="msProgT" class="todo-progress-text"></span></div></section>
<section class="ms-chart"><div class="ms-chart-k" id="msChartK">Countdown</div><div class="ms-bars" id="msBars"></div></section>
<div class="ms-sec">Badges <i id="msBadgeCount"></i></div>
<div class="ms-grid" id="msGrid"></div></div>`;
document.body.appendChild(msEl);
msEl.querySelector('#msClose').onclick = closeMilestones;
msEl.querySelector('#msGrid').onclick = (e) => { const b = e.target.closest('[data-claim]'); if (b) openClaim(BDG[b.dataset.claim - 1], b.closest('.ms-card').querySelector('.ms-medal')); };
window.OSBack?.add(msEl, closeMilestones);
return msEl;
}
function msRefresh(force) {
if (!msEl || !msEl.classList.contains('active')) return;
const days = bdgDays(), claimed = new Set(OSB.me && OSB.me.claimed || []), host = OSB.isHost(), cd = countdown();
const dayEl = msEl.querySelector('#msDay'), sub = msEl.querySelector('#msSub');
if (cd) { dayEl.textContent = cd.next + ' days'; msEl.querySelector('#msK').textContent = 'To year ' + cd.yr; sub.textContent = `${cd.d} days together · you are on day ${days} of badges${host ? ' · host pass ✦ every badge unlocked' : ''}`; }
else { dayEl.textContent = 'Day ' + days; msEl.querySelector('#msK').textContent = 'Our journey'; sub.textContent = host ? 'Host pass ✦ every badge is unlocked for you' : 'Set our anniversary to start the countdown'; }
const pct = cd ? Math.round(((cd.d % 365) / 365) * 100) : Math.min(100, Math.round(days / BDG_MAX * 100));
msEl.querySelector('#msProg').style.width = pct + '%'; msEl.querySelector('#msProgT').textContent = cd ? pct + '% of year ' + cd.yr : '';
/* countdown bar graph: the number of days still to go, one bar per day going backwards; the day that just passed carries a small −1 */
const bars = msEl.querySelector('#msBars'), sig = cd ? cd.next + ':' + istDayNum() : 'none';
msEl.querySelector('#msChartK').textContent = cd ? 'Days to go · counts down at 12:00 am IST' : 'Countdown';
if (force || bars.__sig !== sig) {
bars.__sig = sig;
if (!cd) bars.innerHTML = '<div class="ms-empty">Set our anniversary from the “days together” box to see the countdown</div>';
else {
const vals = []; for (let k = 9; k >= 0; k--) if (cd.next + k <= 365) vals.push(cd.next + k);
const max = vals[0];
bars.innerHTML = vals.map((v, i) => {
const back = vals.length - 1 - i, today = back === 0, dt = new Date(Date.now() - back * 864e5 + IST_MS), lab = String(dt.getUTCDate()).padStart(2, '0') + '/' + String(dt.getUTCMonth() + 1).padStart(2, '0');
return `<div class="ms-b cd${today ? ' now' : ''}">${back === 1 ? '<span class="cd-minus">−1</span>' : ''}<span class="cd-n">${v}</span><div class="ms-col" style="--p:${(v / max).toFixed(3)}"><i class="ms-fill" style="height:0"></i></div><span class="ms-bd">${today ? 'Today' : lab}</span></div>`;
}).join('');
bars.querySelectorAll('.ms-fill').forEach((f, i) => setTimeout(() => { f.style.height = '100%'; }, 120 + i * 80));
}
}
msEl.querySelector('#msBadgeCount').textContent = `${claimed.size} of ${BDG.length} claimed`;
msEl.querySelector('#msGrid').innerHTML = BDG.map((b) => {
const open = days >= b.day, got = claimed.has(b.id);
return `<article class="ms-card${got ? ' got' : open ? ' ready' : ' lock'}"><span class="ms-medal">${badgeSVG(b, 92)}</span><b class="ms-name">${bdgEsc(b.name)}</b><i class="ms-when">Day ${b.day}</i>${got ? '<span class="ms-tag">Claimed ✓</span>' : open ? `<button class="ms-claim" type="button" data-claim="${b.id}">Claim</button>` : `<span class="ms-tag lock">Unlocks on day ${b.day}</span>`}</article>`;
}).join('');
}
function openMilestones() {
msBuild();
msEl.classList.add('active'); msEl.setAttribute('aria-hidden', 'false');
msRefresh(true);
}
function closeMilestones() { if (!msEl) return; msEl.classList.remove('active'); msEl.setAttribute('aria-hidden', 'true'); }
window.OSOpenMilestones = openMilestones;

/* ---------- claiming: the badge flies to the middle on a black screen, shines, tap it to claim ---------- */
function openClaim(b, src) {
if (msBusy || !b) return; msBusy = true;
const ov = document.createElement('div'); ov.className = 'bcl';
ov.innerHTML = `<div class="bcl-rays"></div><button class="bcl-badge" type="button" aria-label="Claim ${bdgEsc(b.name)}">${badgeSVG(b, 210)}</button><div class="bcl-name">${bdgEsc(b.name)}</div><div class="bcl-hint" id="bclHint">Tap on badge to claim</div>`;
document.body.appendChild(ov);
const bd = ov.querySelector('.bcl-badge'), hint = ov.querySelector('#bclHint');
ov.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 380, fill: 'forwards' });
let ready = false, done = false;
requestAnimationFrame(() => {
const r0 = src.getBoundingClientRect(), r1 = bd.getBoundingClientRect();
const dx = r0.left + r0.width / 2 - (r1.left + r1.width / 2), dy = r0.top + r0.height / 2 - (r1.top + r1.height / 2), s = r0.width / r1.width;
const a = bd.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${s})` }, { transform: 'translate(0,0) scale(1.1)', offset: .72 }, { transform: 'translate(0,0) scale(1)' }], { duration: 950, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'both' });
a.onfinish = () => { ready = true; ov.classList.add('shine'); };
});
const close = (after) => { const x = ov.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 380, fill: 'forwards' }); x.onfinish = () => { ov.remove(); msBusy = false; if (after) after(); }; };
ov.onclick = (e) => { if (e.target === bd || bd.contains(e.target) || done) return; if (ready) close(); };
bd.onclick = async () => {
if (!ready || done) return; done = true;
const ids = new Set(OSB.me && OSB.me.claimed || []); ids.add(b.id);
const rec = { claimed: [...ids] }; OSB.me = { ...(OSB.me || {}), ...rec };
(OSB.me.names || [...OSB.pending]).forEach((n) => OSB.byName.set(bdgKey(n), rec));
window.dispatchEvent(new Event('badges-updated')); msRefresh();
ov.classList.add('burst'); hint.textContent = 'Badge claimed ✨';
bd.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.22)' }, { transform: 'scale(1)' }], { duration: 520, easing: 'ease-out' });
for (let i = 0; i < 18; i++) { const p = document.createElement('i'); p.className = 'bcl-p'; const ang = (i / 18) * Math.PI * 2, d = 120 + Math.random() * 90; p.style.setProperty('--x', Math.cos(ang) * d + 'px'); p.style.setProperty('--y', Math.sin(ang) * d + 'px'); ov.appendChild(p); }
try { await setDoc(doc(OSB.db, 'badges', OSB.uid), { claimed: [...ids], names: [...new Set([...(OSB.me.names || []), ...OSB.pending])] }, { merge: true }); } catch { say('Couldn’t save the badge, check your connection', 'error'); }
setTimeout(() => close(), 1500);
};
}

/* ---------- Anniversary ---------- */
let annivDate = null;
async function pickAnniv() {
const v = prompt('Date we got together (YYYY-MM-DD)', annivDate || '');
if (!v) return;
if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || isNaN(new Date(v))) return say('Use format YYYY-MM-DD', 'error');
try { await setDoc(doc(O().db, 'settings', 'couple'), { startDate: v }, { merge: true }); say('Saved 💞', 'success'); }
catch { say("Couldn't save date", 'error'); }
}
addMenu('heart', 'Set our anniversary', pickAnniv);
addMenu('trophy', 'Milestones & badges', () => openMilestones());
function initAnniv() {
const c = document.createElement('div');
c.id = 'annivCard'; c.className = 'anniv-card'; c.onclick = pickAnniv;
document.querySelector('.app-header').after(c);
const draw = () => {
if (!annivDate) { c.textContent = '💞 Tap to set the day we got together'; return; }
const d = istDayNum() - dayNumOf(annivDate);
c.innerHTML = `<span class="anniv-num">${Math.max(d, 0)}</span><span>days together 💞</span>`;
};
annivDraw = draw;
onSnapshot(doc(O().db, 'settings', 'couple'), (s) => { annivDate = s.data()?.startDate || null; draw(); window.dispatchEvent(new Event('ist-midnight')); msRefresh(true); }, () => draw());
}
/* ---------- On this day ---------- */
function initOnThisDay() {
const c = document.createElement('div');
c.id = 'otdCard'; c.className = 'otd-card hidden';
($('bento') || $('mainPageReminder')).after(c);
const draw = () => {
const n = new Date(), key = n.getDate() + '/' + n.getMonth();
const hits = O().memories().filter(({ data }) => {
if (!data.createdAt) return false;
const d = new Date(data.createdAt.seconds * 1000);
return d.getDate() + '/' + d.getMonth() === key && d.getFullYear() < n.getFullYear();
});
c.classList.toggle('hidden', !hits.length);
if (!hits.length) return;
c.innerHTML = '<b>🕰️ On this day</b>';
hits.slice(0, 4).forEach(({ id, data }) => {
const d = new Date(data.createdAt.seconds * 1000), b = document.createElement('button');
b.textContent = `${data.mood || '💖'} ${d.getFullYear()}`;
b.onclick = () => openMemories(id);
c.appendChild(b);
});
};
addEventListener('memories-updated', draw); draw();
}
/* ---------- Photo attach (resized, stored in the memory doc) ---------- */
const shrink = (file, max = 720) => new Promise((res, rej) => {
const img = new Image();
img.onload = () => {
const s = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas');
c.width = img.width * s; c.height = img.height * s;
c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
URL.revokeObjectURL(img.src); res(c.toDataURL('image/jpeg', 0.7));
};
img.onerror = rej; img.src = URL.createObjectURL(file);
});
function initPhoto() {
let data = '';
const wrap = $('moodTriggerBtn').parentElement; wrap.classList.add('compose-tools');
const b = document.createElement('button'); b.type = 'button'; b.className = 'mood-trigger-btn'; b.textContent = '📷 Photo';
const f = document.createElement('input'); f.type = 'file'; f.accept = 'image/*'; f.hidden = true;
const pv = document.createElement('div'); pv.className = 'photo-preview hidden';
wrap.append(b, f); wrap.after(pv);
const clear = () => { data = ''; pv.classList.add('hidden'); pv.innerHTML = ''; };
b.onclick = () => f.click();
f.onchange = async () => {
const file = f.files[0]; if (!file) return;
try {
data = await shrink(file);
pv.innerHTML = `<img src="${data}" alt=""><button type="button">×</button>`;
pv.classList.remove('hidden'); pv.querySelector('button').onclick = clear;
} catch { say('Could not read photo', 'error'); }
f.value = '';
};
O().photo = () => data; O().clearPhoto = clear;
}
/* =========================================================
OUR MEMORIES: premium timeline, newest first (opened from "Our Memories ✨")
========================================================= */
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const mn = { el: $('memNotes'), list: $('mnList'), scroll: $('mnScroll'), cache: new Map() };
const secs = (m) => m.data.createdAt?.seconds ?? Date.now() / 1000;
const sortedMemories = () => [...(O().memories() || [])].sort((a, b) => secs(b) - secs(a));
const sigOf = ({ data: d }) => [window.OSBadges && window.OSBadges.html(d.author).length, d.text, d.mood, d.badge, !!d.pinned, !!d.photo, d.author, d.createdAt?.seconds || 0, d.editedAt?.seconds || 0].join('|');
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
el.className = 'mc'; el.dataset.id = id; el.dataset.sig = sigOf(item);
const d = data.createdAt ? new Date(data.createdAt.seconds * 1000) : new Date();
el.innerHTML = '<i class="mc-shine"></i><div class="mc-top"><div class="mc-mood"></div><div class="mc-meta"><b class="mc-by"></b><span class="mc-time"></span></div><span class="mc-pin" aria-hidden="true"></span></div><div class="mc-photo"></div><p class="mc-text"></p><div class="mc-foot"><span class="bcl-badge"></span><div class="mc-acts"></div></div>';
el.querySelector('.mc-mood').textContent = data.mood || '💖';
el.querySelector('.mc-by').innerHTML = bdgEsc(data.author || 'Someone') + (window.OSBadges ? window.OSBadges.html(data.author) : '');
el.querySelector('.mc-time').textContent = d.toLocaleDateString([], { day: 'numeric', month: 'short' }) + ' · ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + (data.editedAt ? ' · edited' : '');
el.querySelector('.mc-text').textContent = data.text || '';
const bd = el.querySelector('.bcl-badge'); if (data.badge) bd.textContent = data.badge; else bd.remove();
if (typeof data.photo === 'string' && data.photo.startsWith('data:image/')) {
const im = new Image(); im.src = data.photo; im.alt = ''; im.draggable = false; im.decoding = 'async'; el.querySelector('.mc-photo').appendChild(im); el.classList.add('has-photo');
} else el.querySelector('.mc-photo').remove();
if (data.pinned) { el.classList.add('pinned'); el.querySelector('.mc-pin').innerHTML = ACT.pin; } else el.querySelector('.mc-pin').remove();
const acts = el.querySelector('.mc-acts'), ref = () => doc(O().db, 'memories', id);
const mk = (cls, label, svg, fn) => { const b = document.createElement('button'); b.type = 'button'; b.className = cls; b.setAttribute('aria-label', label); b.innerHTML = svg; b.onclick = (e) => { e.stopPropagation(); fn(); }; acts.appendChild(b); };
mk('pin' + (data.pinned ? ' on' : ''), data.pinned ? 'Unpin' : 'Pin', ACT.pin, () => updateDoc(ref(), { pinned: !data.pinned }).catch(() => say("Couldn't update", 'error')));
if (data.author === O().name()) {
mk('edit', 'Edit', ACT.edit, async () => {
const v = prompt('Edit memory', data.text);
if (v && v.trim()) { try { await updateDoc(ref(), { text: v.trim(), editedAt: serverTimestamp() }); say('Updated', 'success'); } catch { say("Couldn't update", 'error'); } }
});
mk('del', 'Delete', ACT.del, async () => {
if (confirm('Delete this memory?')) { try { await deleteDoc(ref()); say('Deleted', 'info'); } catch { say("Couldn't delete", 'error'); } }
});
}
/* long memories are tidy by default; tap the card to read all of it */
el.addEventListener('click', (e) => { if (e.target.closest('button')) return; el.classList.toggle('open'); });
return el;
}
function render(focusId) {
const list = sortedMemories(), n = list.length, seen = new Set();
$('mnCount').textContent = String(n); $('mnHeroN').textContent = String(n);
$('mnHeroS').textContent = n === 1 ? 'memory shared' : 'memories shared · newest first';
const frag = document.createDocumentFragment();
if (!n) {
frag.appendChild(Object.assign(document.createElement('div'), { className: 'mn-none', innerHTML: '<span>💖</span><b>No memories yet</b><i>Share your first one and it will appear here.</i>' }));
} else {
let last = '', i = 0;
for (const it of list) {
seen.add(it.id);
const t = it.data.createdAt ? new Date(it.data.createdAt.seconds * 1000) : new Date(), day = dayName(t);
if (day !== last) { last = day; const h = document.createElement('div'); h.className = 'mn-day'; h.innerHTML = '<span></span><i></i>'; h.firstChild.textContent = day; frag.appendChild(h); }
let el = mn.cache.get(it.id);
if (!el || el.dataset.sig !== sigOf(it)) { el = buildCard(it); mn.cache.set(it.id, el); }
el.style.setProperty('--i', String(Math.min(i, 14))); el.classList.toggle('lit', i < 8 && !reduceMotion);
frag.appendChild(el); i++;
}
}
mn.cache.forEach((_, id) => { if (!seen.has(id)) mn.cache.delete(id); });
mn.list.replaceChildren(frag);
if (focusId) {
const el = mn.cache.get(focusId);
if (el) setTimeout(() => { el.scrollIntoView({ block: 'center', behavior: reduceMotion ? 'auto' : 'smooth' }); el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1800); }, 380);
}
}
function openMemories(id) {
if (typeof id !== 'string') id = undefined;
mn.scroll.scrollTop = 0; mn.list.classList.add('fresh'); setTimeout(() => mn.list.classList.remove('fresh'), 1600);
mn.el.classList.add('active'); mn.el.setAttribute('aria-hidden', 'false');
render(id);
}
function closeMemories() {
mn.el.classList.remove('active'); mn.el.setAttribute('aria-hidden', 'true');
}
O().openMemories = openMemories;
$('mnClose').addEventListener('click', closeMemories);
addEventListener('memories-updated', () => { if (mn.el.classList.contains('active')) render(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && mn.el.classList.contains('active')) closeMemories(); });
/* ---------- Start once logged in ---------- */
let started = false;
onAuthStateChanged(O().auth, (u) => {
if (!u || started) return;
started = true;
startBadges(); initAnniv(); initOnThisDay(); initPhoto();
setTimeout(checkReminders, 4000);
setInterval(checkReminders, 15 * 60 * 1000);
document.addEventListener('visibilitychange', () => !document.hidden && checkReminders());
{
const q = new URLSearchParams(location.search), open = q.get('open');
const prefill = (t) => setTimeout(() => { const i = document.getElementById('todoInput'); if (i && t) { i.value = String(t).slice(0, 200); i.focus(); } }, 1100);
if (open === 'todo' || open === 'note') setTimeout(() => O().openTodo?.(), 700);
if (open === 'chats') setTimeout(() => document.getElementById('bnChat')?.click(), 900);
if (q.get('share')) { const t = [q.get('title'), q.get('text'), q.get('url')].filter(Boolean).join(' — '); if (t) { setTimeout(() => O().openTodo?.(), 700); prefill(t); } } // "Share to Our Space" from any app
if (q.get('uri')) { const t = decodeURIComponent(q.get('uri')).replace(/^web\+ourspace:/i, ''); if (t) { setTimeout(() => O().openTodo?.(), 700); prefill(t); } } // web+ourspace: links
if ('launchQueue' in window) launchQueue.setConsumer(async (p) => { // opening a .txt file with Our Space
if (!p.files || !p.files.length) return;
try { const t = (await (await p.files[0].getFile()).text()).trim().split('\n')[0]; if (t) { setTimeout(() => O().openTodo?.(), 700); prefill(t); } } catch {}
});
}
});
/* =========================================================
SPECIAL DAYS + "OUR SPACE" WELCOME
- Tap "Our Space" on Home -> premium "Welcome to Our Space" animation -> interface.
- On special days (00:00 -> 23:59 of that same day, device time) golden sparkles fly
  across Home into "Our Space", and the interface opens with a tap-to-reveal wish.
- Test any day without waiting:  open the site with  ?fx=xmas  (see the key list below).
========================================================= */
const SPECIAL = [
{ k: 'birth', m: 11, d: 19, theme: 'gold', icon: '🌟', small: 'The birth of our website', title: 'Today’s the birth of Our Space',
msg: 'Today our little website came to life: a corner of the internet made only for us, for our memories, our stories and everything we’ll keep. Here’s to many more days inside it.' },
{ k: 'xmas', m: 12, d: 25, theme: 'xmas', icon: '🎄', small: 'Merry Christmas', title: 'Happy Christmas',
msg: 'May your day glow with warmth, wonder and everything you love the most. Wishing you a Christmas as magical as you are.' },
{ k: 'newyear', m: 1, d: 1, theme: 'ny', icon: '🎆', small: 'A brand-new chapter', title: 'Happy New Year',
msg: 'A fresh page, a new beginning. May this year be filled with love, light and moments worth remembering, together.' },
{ k: 'rose', m: 2, d: 7, theme: 'val', icon: '🌹', small: 'Valentine’s Week · Rose Day', title: 'Happy Rose Day',
msg: 'A single rose says what words cannot. You are the most beautiful thing that ever bloomed in my life.' },
{ k: 'propose', m: 2, d: 8, theme: 'val', icon: '💍', small: 'Valentine’s Week · Propose Day', title: 'Happy Propose Day',
msg: 'If I could choose again, a thousand times over, I would still choose you. Today and always, my heart says yes to us.' },
{ k: 'choco', m: 2, d: 9, theme: 'val', icon: '🍫', small: 'Valentine’s Week · Chocolate Day', title: 'Happy Chocolate Day',
msg: 'Life is sweeter with you in it. Every moment with you tastes better than the finest chocolate.' },
{ k: 'teddy', m: 2, d: 10, theme: 'val', icon: '🧸', small: 'Valentine’s Week · Teddy Day', title: 'Happy Teddy Day',
msg: 'Soft, warm and always there, just like you. Sending you the tightest teddy hug today.' },
{ k: 'promise', m: 2, d: 11, theme: 'val', icon: '🤝', small: 'Valentine’s Week · Promise Day', title: 'Happy Promise Day',
msg: 'I promise to hold your hand through every season, to choose you every day, and to keep this love alive, always.' },
{ k: 'hug', m: 2, d: 12, theme: 'val', icon: '🤗', small: 'Valentine’s Week · Hug Day', title: 'Happy Hug Day',
msg: 'Some places feel like home, and your arms are one of them. Here is a hug that lasts all day.' },
{ k: 'kiss', m: 2, d: 13, theme: 'val', icon: '💋', small: 'Valentine’s Week · Kiss Day', title: 'Happy Kiss Day',
msg: 'A small kiss, a big feeling. Every moment with you is a love story I never want to end.' },
{ k: 'valentine', m: 2, d: 14, theme: 'val', icon: '❤️', small: 'The day of love', title: 'Happy Valentine’s Day',
msg: 'You are my favourite hello and my hardest goodbye. Today and every day, my heart is yours.' }
];
const fxParam = (() => { try { return new URLSearchParams(location.search).get('fx'); } catch { return null; } })();
function activeSpecial() {
const pv = fxParam && SPECIAL.find((s) => s.k === fxParam);
if (pv) return pv;
const n = new Date(), m = n.getMonth() + 1, d = n.getDate();
return SPECIAL.find((s) => s.m === m && s.d === d) || null; // same calendar day = 12:00am to 11:59pm
}
/* ---------- golden sparkle sprinkle on Home ----------
   One light canvas (no DOM particles): glowing gold sparkles drift in from the edges, fly into "Our Space",
   and the title shines as each one arrives. Runs only on special days and pauses whenever a page is open. */
const FX = { cv: null, ctx: null, dpr: 1, w: 0, h: 0, raf: 0, on: false, key: null, hitAt: 0, spawnAt: 0, last: 0, chkAt: 0, comets: [], dust: [], amb: [], tgt: null, blk: false, dirty: false, spr: null, pool: [] };
const BLOCKERS = '#osStart,#menuDrawer.active,#todoBottomSheet.active,#todoHistoryBottomSheet.active,#storyBottomSheet.active,#memNotes.active,#osWelcome.active,#frPage.active,#postPage.active,#chatApp.active,#authOverlay.active';
function fxSprites() {
if (FX.spr) return FX.spr;
const mk = (draw) => { const c = document.createElement('canvas'); c.width = c.height = 64; draw(c.getContext('2d')); return c; };
const star = mk((g) => {
const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,248,214,.9)'); r.addColorStop(.22, 'rgba(255,214,120,.42)'); r.addColorStop(1, 'rgba(255,190,70,0)');
g.fillStyle = r; g.fillRect(0, 0, 64, 64);
g.fillStyle = '#fff8dc'; g.beginPath(); g.moveTo(32, 3); g.quadraticCurveTo(34, 30, 61, 32); g.quadraticCurveTo(34, 34, 32, 61); g.quadraticCurveTo(30, 34, 3, 32); g.quadraticCurveTo(30, 30, 32, 3); g.fill();
});
const dot = mk((g) => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,244,200,1)'); r.addColorStop(.3, 'rgba(255,205,100,.55)'); r.addColorStop(1, 'rgba(255,180,60,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); });
return (FX.spr = { star, dot });
}
function fxResize() {
if (!FX.cv) return;
FX.dpr = Math.min(window.devicePixelRatio || 1, 1.5); FX.w = innerWidth; FX.h = innerHeight;
FX.cv.width = Math.round(FX.w * FX.dpr); FX.cv.height = Math.round(FX.h * FX.dpr);
FX.ctx.setTransform(FX.dpr, 0, 0, FX.dpr, 0, 0);
}
function fxCanvas() {
if (FX.cv) return FX.cv;
const c = document.createElement('canvas');
c.id = 'fxCanvas'; c.setAttribute('aria-hidden', 'true');
c.style.cssText = 'position:fixed;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:120';
document.body.appendChild(c);
FX.cv = c; FX.ctx = c.getContext('2d'); fxResize(); addEventListener('resize', fxResize);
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
const p = fxNew(); p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.life = p.max = life; p.s = size; p.star = star; p.g = grav; p.rot = Math.random() * 6.28;
FX.dust.push(p);
}
function hitTitle(t) {
const el = $('bnTitle'), now = performance.now();
if (!el || now - FX.hitAt < 260) return;
FX.hitAt = now;
el.classList.remove('fx-hit'); void el.offsetWidth; el.classList.add('fx-hit');
fxDust(t.x, t.y, 0, 0, .4, 90, false, 0);                               // soft flash
for (let k = 0; k < 14; k++) { const a = Math.random() * 6.283, v = 50 + Math.random() * 120; fxDust(t.x, t.y, Math.cos(a) * v, Math.sin(a) * v, .6 + Math.random() * .5, 7 + Math.random() * 9, Math.random() < .55, 30); }
}
function spawnComet(now) {
const W = FX.w, H = FX.h, r = Math.random();
let x0, y0;
if (r < .38) { x0 = -30; y0 = H * (.2 + Math.random() * .7); }
else if (r < .76) { x0 = W + 30; y0 = H * (.2 + Math.random() * .7); }
else { x0 = W * Math.random(); y0 = H + 30; }
const c = fxNew();
c.x0 = x0; c.y0 = y0; c.c1x = W * Math.random(); c.c1y = H * (.25 + Math.random() * .6); c.c2x = W * Math.random(); c.c2y = H * (.05 + Math.random() * .5);
c.t0 = now; c.dur = 3200 + Math.random() * 2400; c.ph = Math.random() * 6.28; c.amp = 12 + Math.random() * 22; c.size = 14 + Math.random() * 14; c.last = 0;
FX.comets.push(c);
}
function fxClear() {
FX.pool.push(...FX.comets, ...FX.dust, ...FX.amb); FX.comets.length = FX.dust.length = FX.amb.length = 0;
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
spawnComet(now); if (!reduceMotion && Math.random() < .4) spawnComet(now);
FX.spawnAt = now + (reduceMotion ? 900 : 230 + Math.random() * 260);
}
if (!reduceMotion && FX.amb.length < 16 && Math.random() < .12) {
const a = fxNew(); a.x = Math.random() * FX.w; a.y = FX.h * (.12 + Math.random() * .78); a.life = a.max = 1.6 + Math.random() * 1.6; a.s = 8 + Math.random() * 14; FX.amb.push(a);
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
if (now - b.last > 42) { b.last = now; fxDust(x + (Math.random() - .5) * 6, y + (Math.random() - .5) * 6, (Math.random() - .5) * 20, 6 + Math.random() * 16, .7 + Math.random() * .5, 5 + Math.random() * 7, Math.random() < .3, 14); }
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
syncFx(); setInterval(syncFx, 15000);
document.addEventListener('visibilitychange', syncFx);
// the title is created by chat.js a moment later, so check once more shortly after start
setTimeout(syncFx, 1500); setTimeout(syncFx, 4000);
/* ---------- Opening animation: tap to skip, then remove it ---------- */
(() => {
const st = $('osStart'); if (!st) return;
const t0 = performance.now();
const done = () => { st.remove(); };
st.addEventListener('click', () => { if (performance.now() - t0 > 1200) { st.style.transition = 'opacity .4s ease'; st.style.opacity = '0'; st.style.pointerEvents = 'none'; setTimeout(done, 450); } });
setTimeout(done, 5700);
})();
/* ---------- Our Space welcome + interface ---------- */
const ow = $('osWelcome');
const OW_GLYPHS = { gold: ['✦', '·', '✧'], xmas: ['❄', '❅', '✦'], ny: ['✦', '✧', '★'], val: ['❤', '✿', '♥'] };
let owOpen = false, owTok = 0, owTimers = [], fwTimer = 0, owSpecial = null;
const owLater = (fn, ms) => { const id = setTimeout(fn, ms); owTimers.push(id); };
function owDustBuild(theme, icon) {
const g = (OW_GLYPHS[theme] || OW_GLYPHS.gold).slice(); if (icon && theme === 'val') g.push(icon);
$('owDust').innerHTML = Array.from({ length: reduceMotion ? 10 : 34 }, () => {
const c = g[(Math.random() * g.length) | 0];
return `<i style="--x:${(Math.random() * 100).toFixed(1)}%;--s:${(8 + Math.random() * 14).toFixed(0)}px;--t:${(7 + Math.random() * 8).toFixed(1)}s;--dl:${(-Math.random() * 12).toFixed(1)}s;--sw:${((Math.random() - .5) * 60).toFixed(0)}px">${c}</i>`;
}).join('');
}
function owBurst(x, y, n, r) {
const box = $('owFw'), c = document.createElement('div');
c.className = 'fw'; c.style.left = x + '%'; c.style.top = y + '%';
c.innerHTML = Array.from({ length: n }, (_, i) => `<b style="--a:${(360 / n) * i}deg;--r:${r * (.7 + Math.random() * .5)}px;--c:${['#ffe7a8', '#f6c85a', '#fff', '#ffb8cf'][(Math.random() * 4) | 0]}"></b>`).join('');
box.appendChild(c); setTimeout(() => c.remove(), 1400);
}
function owReveal() {
if (!owOpen || !ow.classList.contains('stage') || ow.classList.contains('revealed')) return;
ow.classList.add('revealed'); navigator.vibrate?.(14);
owBurst(50, 46, 22, 150);
if (!reduceMotion) {
owLater(() => owBurst(26, 30, 14, 90), 350); owLater(() => owBurst(76, 36, 14, 90), 600);
if (owSpecial && (owSpecial.theme === 'ny' || owSpecial.theme === 'gold')) {
fwTimer = setInterval(() => owBurst(12 + Math.random() * 76, 12 + Math.random() * 50, 16, 80 + Math.random() * 60), 900);
}
}
}
function openSpace() {
if (owOpen || !ow) return;
owOpen = true; const tok = ++owTok; owSpecial = activeSpecial();
ow.className = 'ow t-' + (owSpecial ? owSpecial.theme : 'gold');
owDustBuild(owSpecial ? owSpecial.theme : 'gold', owSpecial?.icon);
if (owSpecial) {
$('owGiftIc').textContent = owSpecial.icon; $('owEmoji').textContent = owSpecial.icon;
$('owSmall').textContent = owSpecial.small; $('owWishTitle').textContent = owSpecial.title; $('owMsg').textContent = owSpecial.msg;
$('owDate').textContent = new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
ow.classList.add('has-wish');
}
ow.classList.add('active'); ow.setAttribute('aria-hidden', 'false');
document.documentElement.style.overflow = 'hidden';
void ow.offsetWidth; ow.classList.add('play');
owLater(() => { if (tok === owTok) ow.classList.add('stage'); }, reduceMotion ? 500 : 4300);
}
function closeSpace() {
if (!owOpen) return;
owOpen = false; owTok++;
owTimers.forEach(clearTimeout); owTimers = []; clearInterval(fwTimer);
ow.classList.remove('active'); ow.setAttribute('aria-hidden', 'true');
document.documentElement.style.overflow = '';
setTimeout(() => { if (!owOpen) { $('owFw').innerHTML = ''; $('owDust').innerHTML = ''; ow.classList.remove('play', 'stage', 'revealed'); } }, 700);
}
O().openSpace = openSpace; O().closeSpace = closeSpace;
$('owClose')?.addEventListener('click', closeSpace);
$('owGift')?.addEventListener('click', owReveal);
