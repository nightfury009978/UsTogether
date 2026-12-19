import { collection, getDocs } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
const $ = (id) => document.getElementById(id);
const O = () => window.OS;
/* =========================================================
1. STRUCTURED BACK BUTTON / SWIPE-BACK ROUTER
Every layer (menu, sheets, popups, chat screens...) owns one
history entry. Back/swipe closes the top layer, one step at a time,
and never leaves the site until nothing is open.
========================================================= */
const LAYERS = [
['menuDrawer', 'closeDrawerBtn'],
['todoBottomSheet', 'closeTodoSheetBtn'],
['todoHistoryBottomSheet', 'closeTodoHistorySheetBtn'],
['osWelcome', 'owClose'],
['memNotes', 'mnClose'],
['storyBottomSheet', 'closeStorySheetBtn'],
['moodPickerPopup', 'moodPickerOverlay'],
['memoryRevealOverlay', 'memoryRevealOverlay'],
['deleteConfirmModal', 'cancelDeleteBtn']
].map(([el, closer]) => ({ el: $(el), close: () => $(closer)?.click() })).filter((l) => l.el);
const isOpen = (l) => (l.test ? !!l.test() : (l.el.classList.contains('active') && !l.el.classList.contains('posting')));
const stack = []; // open layers, oldest first
let depth = 0; // history entries we have pushed
let expecting = false; // true while a history.go() we triggered is in flight
let timer;
if (history.state && history.state.ui) history.replaceState(null, '');
function sync() {
if (expecting) { timer = setTimeout(sync, 60); return; }
LAYERS.forEach((l) => {
const open = isOpen(l), i = stack.indexOf(l);
if (open && i < 0) stack.push(l);
if (!open && i >= 0) stack.splice(i, 1);
});
while (depth < stack.length) history.pushState({ ui: ++depth }, '');
if (depth > stack.length) {
const n = depth - stack.length;
depth = stack.length;
expecting = true;
setTimeout(() => { expecting = false; }, 900); // safety net
history.go(-n);
}
}
const queueSync = () => { clearTimeout(timer); timer = setTimeout(sync, 30); };
const mo = new MutationObserver(queueSync);
LAYERS.forEach((l) => mo.observe(l.el, { attributes: true, attributeFilter: ['class'] }));
addEventListener('popstate', (e) => {
if (expecting) { expecting = false; return; }
const target = (e.state && e.state.ui) || 0; // depth of the entry we landed on
if (target < depth) {
const n = depth - target;
depth = target;
stack.slice(-n).reverse().forEach((l) => l.close()); // close exactly the layers we stepped back over
queueSync();
} else if (target > depth) { // forward onto a stale entry: step back again
expecting = true;
setTimeout(() => { expecting = false; }, 900);
history.go(depth - target);
}
});
/* other modules register their own layers here */
window.OSBack = {
add(el, close, test) {
if (!el || LAYERS.some((l) => l.el === el)) return;
LAYERS.push({ el, close, test });
mo.observe(el, { attributes: true, attributeFilter: ['class'] });
queueSync();
}
};
/* =========================================================
2b. SWIPE TO GO BACK
Swipe right from the left edge, or pull down on a header / handle, to close the top screen.
(Bottom sheets inside chat have their own pull-down.)
========================================================= */
(() => {
const HEAD = '.td-top,.mn-top,.fp-top,.pp-top,.ow-top,.drawer-header,.story-sheet-header,.sheet-grip,.cp-head,header';
let sw = null;
document.addEventListener('touchstart', (e) => {
sw = null; if (e.touches.length !== 1 || !stack.length) return;
const t = e.touches[0], tg = e.target, l = stack[stack.length - 1];
if (!l || tg.closest?.('input,textarea,select,video,audio,canvas,[data-noswipe],.vm-track,.att-menu')) return;
const inside = l.el.contains(tg) || l.el === tg;
sw = { x: t.clientX, y: t.clientY, l, done: false,
edge: t.clientX <= 24 && !l.el.classList.contains('chat-pane'), // the chat screen has its own edge gesture
head: inside && !!tg.closest?.(HEAD),
drawer: l.el.id === 'menuDrawer' && inside };
}, { passive: true });
document.addEventListener('touchmove', (e) => {
if (!sw || sw.done) return;
const t = e.touches[0], dx = t.clientX - sw.x, dy = t.clientY - sw.y;
if ((sw.edge || sw.drawer) && dx > 80 && Math.abs(dy) < 45) { sw.done = true; sw.l.close(); }
else if (sw.head && dy > 90 && Math.abs(dx) < 50) { sw.done = true; sw.l.close(); }
}, { passive: true });
document.addEventListener('touchend', () => { sw = null; }, { passive: true });
document.addEventListener('touchcancel', () => { sw = null; }, { passive: true });
})();
/* =========================================================
3. EXTRA MENU ITEM: Export backup
========================================================= */
const ICONS = window.OSIcons || {};
function addItem(listId, iconKey, label, fn) {
const li = document.createElement('li');
li.innerHTML = `<span class="di-icon">${ICONS[iconKey] || ''}</span><span class="di-label">${label}</span><span class="chevron">&rsaquo;</span>`;
li.onclick = () => { $('closeDrawerBtn').click(); setTimeout(fn, 320); };
$(listId).appendChild(li);
}
addItem('settingsList', 'backup', 'Export backup', async () => {
try {
O().toast('Preparing backup…', 'info');
const grab = async (name) => (await getDocs(collection(O().db, name))).docs.map((d) => ({ id: d.id, ...d.data() }));
const out = { exportedAt: new Date().toISOString(), memories: await grab('memories'), todos: await grab('todos'), todo_history: await grab('todo_history'), stories: await grab('stories') };
const blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' });
const a = document.createElement('a');
a.href = URL.createObjectURL(blob);
a.download = `our-space-backup-${new Date().toISOString().slice(0, 10)}.json`;
document.body.appendChild(a); a.click(); a.remove();
setTimeout(() => URL.revokeObjectURL(a.href), 4000);
O().toast('Backup saved 💾', 'success');
} catch { O().toast("Couldn't create backup", 'error'); }
});
/* =========================================================
4. COLLAPSIBLE MENU GROUPS (one open at a time)
========================================================= */
document.addEventListener('click', (e) => {
const head = e.target.closest?.('.acc-head'); if (!head) return;
const acc = head.parentElement, willOpen = !acc.classList.contains('open');
document.querySelectorAll('.acc.open').forEach((a) => { a.classList.remove('open'); a.querySelector('.acc-head')?.setAttribute('aria-expanded', 'false'); });
if (willOpen) { acc.classList.add('open'); head.setAttribute('aria-expanded', 'true'); }
});
/* =========================================================
5. REMOVE THE APP PIN LOCK (menu item + any saved lock)
========================================================= */
try { localStorage.removeItem('pinHash'); localStorage.removeItem('bioId'); } catch {}
$('lockScreen')?.remove();
const dropPin = () => document.querySelectorAll('#settingsList li').forEach((li) => { if (/PIN lock/i.test(li.textContent)) li.remove(); });
dropPin();
if ($('settingsList')) new MutationObserver(dropPin).observe($('settingsList'), { childList: true });
/* =========================================================
4. Accordion menu, Android app download, PIN lock removed
========================================================= */
const groups = [...document.querySelectorAll('.dr-group')];
const collapseAll = () => groups.forEach((g) => { g.classList.remove('open'); g.querySelector('.dr-head')?.setAttribute('aria-expanded', 'false'); });
groups.forEach((g) => g.querySelector('.dr-head').addEventListener('click', () => {
const willOpen = !g.classList.contains('open');
collapseAll();
if (willOpen) { g.classList.add('open'); g.querySelector('.dr-head').setAttribute('aria-expanded', 'true'); }
}));
new MutationObserver(() => { if (!$('menuDrawer').classList.contains('active')) setTimeout(collapseAll, 350); })
.observe($('menuDrawer'), { attributes: true, attributeFilter: ['class'] });
/* PIN lock is gone: remove its menu item and any saved PIN so nobody gets locked out */
document.querySelectorAll('#settingsList li').forEach((li) => { if (/PIN lock/i.test(li.textContent)) li.remove(); });
try { localStorage.removeItem('pinHash'); localStorage.removeItem('bioId'); } catch {}
$('lockScreen')?.classList.remove('active');
/* Android app (APK) download: put OurSpace.apk (or UsTogether.apk) in the repo root */
addItem('settingsList', 'phone', 'Download Android app', async () => {
for (const name of ['OurSpace.apk', 'UsTogether.apk']) {
try {
const r = await fetch(name, { method: 'HEAD', cache: 'no-store' });
if (!r.ok) continue;
const a = document.createElement('a');
a.href = name; a.download = name;
document.body.appendChild(a); a.click(); a.remove();
O().toast('Download started — open the file and tap Install', 'success');
return;
} catch {}
}
O().toast('The app isn’t available to download yet', 'error');
});

/* ---------- show / hide password (login, sign up, chat passphrase) ---------- */
(function () {
const SVG = (extra) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>${extra || ''}</svg>`;
const HIDDEN = SVG('<path d="M3 3l18 18"/>'), SHOWN = SVG();
function wrap(inp) {
if (inp.__pw || !inp.parentNode) return; inp.__pw = 1;
const had = document.activeElement === inp, w = document.createElement('span'), cs = getComputedStyle(inp);
w.className = 'pw-wrap'; w.style.margin = cs.margin; inp.style.margin = '0'; inp.spellcheck = false;
inp.parentNode.insertBefore(w, inp); w.appendChild(inp);
const b = document.createElement('button'); b.type = 'button'; b.className = 'pw-eye'; b.innerHTML = HIDDEN; b.setAttribute('aria-label', 'Show password');
b.addEventListener('pointerdown', (e) => e.preventDefault()); // the keyboard and the cursor stay where they are
b.addEventListener('click', () => { const show = inp.type === 'password'; inp.type = show ? 'text' : 'password'; b.innerHTML = show ? SHOWN : HIDDEN; b.classList.toggle('on', show); b.setAttribute('aria-label', show ? 'Hide password' : 'Show password'); });
w.appendChild(b);
if (had) inp.focus({ preventScroll: true });
}
const scan = (root) => { if (root.querySelectorAll) root.querySelectorAll('input[type=password]').forEach(wrap); };
new MutationObserver((ms) => { for (const m of ms) m.addedNodes.forEach((n) => { if (n.nodeType !== 1) return; if (n.matches && n.matches('input[type=password]')) wrap(n); else scan(n); }); }).observe(document.documentElement, { childList: true, subtree: true });
scan(document);
})();
/* ---------- typing + video smoothness ---------- */
(function () {
const root = document.documentElement; let on = 0, off = 0;
const isField = (el) => el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
document.addEventListener('focusin', (e) => { if (isField(e.target)) { clearTimeout(off); clearTimeout(on); on = setTimeout(() => root.classList.add('typing'), 500); } });
document.addEventListener('focusout', () => { clearTimeout(on); clearTimeout(off); off = setTimeout(() => root.classList.remove('typing'), 300); });
/* while a video plays, everything decorative rests so the video gets the whole screen */
document.addEventListener('play', (e) => { if (e.target.tagName === 'VIDEO') root.classList.add('vplay'); }, true);
const stop = (e) => { if (e.target.tagName === 'VIDEO' && ![...document.querySelectorAll('video')].some((v) => !v.paused && !v.ended)) root.classList.remove('vplay'); };
['pause', 'ended', 'emptied'].forEach((n) => document.addEventListener(n, stop, true));
})();
