import { collection, getDocs } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

const $ = (id) => document.getElementById(id);
const O = () => window.OS;

/* =========================================================
   1. STRUCTURED BACK BUTTON / SWIPE-BACK ROUTER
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
]
  .map(([el, closer]) => ({ el: $(el), close: () => $(closer)?.click() }))
  .filter((l) => l.el);

const isOpen = (l) => (l.test ? !!l.test() : (l.el.classList.contains('active') && !l.el.classList.contains('posting')));
const stack = [];
let depth = 0;
let expecting = false;
let timer;

if (history.state && history.state.ui) history.replaceState(null, '');

function sync() {
  if (expecting) { timer = setTimeout(sync, 60); return; }
  LAYERS.forEach((l) => {
    const open = isOpen(l);
    const i = stack.indexOf(l);
    if (open && i < 0) stack.push(l);
    if (!open && i >= 0) stack.splice(i, 1);
  });
  while (depth < stack.length) history.pushState({ ui: ++depth }, '');
  if (depth > stack.length) {
    const n = depth - stack.length;
    depth = stack.length;
    expecting = true;
    setTimeout(() => { expecting = false; }, 900);
    history.go(-n);
  }
}

const queueSync = () => { clearTimeout(timer); timer = setTimeout(sync, 30); };
const mo = new MutationObserver(queueSync);
LAYERS.forEach((l) => mo.observe(l.el, { attributes: true, attributeFilter: ['class'] }));

addEventListener('popstate', (e) => {
  if (expecting) { expecting = false; return; }
  const target = (e.state && e.state.ui) || 0;
  if (target < depth) {
    const n = depth - target;
    depth = target;
    stack.slice(-n).reverse().forEach((l) => l.close());
    queueSync();
  } else if (target > depth) {
    expecting = true;
    setTimeout(() => { expecting = false; }, 900);
    history.go(depth - target);
  }
});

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
   ========================================================= */
(() => {
  const HEAD = '.td-top,.mn-top,.fp-top,.pp-top,.ow-top,.drawer-header,.story-sheet-header,.sheet-grip,.cp-head,header';
  let sw = null;
  document.addEventListener('touchstart', (e) => {
    sw = null;
    if (e.touches.length !== 1 || !stack.length) return;
    const t = e.touches[0];
    const tg = e.target;
    const l = stack[stack.length - 1];
    if (!l || tg.closest?.('input,textarea,select,video,audio,canvas,[data-noswipe],.vm-track,.att-menu')) return;
    const inside = l.el.contains(tg) || l.el === tg;
    sw = {
      x: t.clientX,
      y: t.clientY,
      l,
      done: false,
      edge: t.clientX <= 24 && !l.el.classList.contains('chat-pane'),
      head: inside && !!tg.closest?.(HEAD),
      drawer: l.el.id === 'menuDrawer' && inside
    };
  }, { passive: true });

  document.addEventListener('touchmove', (e) => {
    if (!sw || sw.done) return;
    const t = e.touches[0];
    const dx = t.clientX - sw.x;
    const dy = t.clientY - sw.y;
    if ((sw.edge || sw.drawer) && dx > 80 && Math.abs(dy) < 45) { sw.done = true; sw.l.close(); }
    else if (sw.head && dy > 90 && Math.abs(dx) < 50) { sw.done = true; sw.l.close(); }
  }, { passive: true });

  document.addEventListener('touchend', () => { sw = null; }, { passive: true });
  document.addEventListener('touchcancel', () => { sw = null; }, { passive: true });
})();

/* =========================================================
   3. EXTRA MENU ITEMS: Export backup & Android APK
   ========================================================= */
const ICONS = window.OSIcons || {};
function addItem(listId, iconKey, label, fn) {
  const list = $(listId);
  if (!list) return;
  const li = document.createElement('li');
  li.innerHTML = `<span class="di-icon">${ICONS[iconKey] || ''}</span><span class="di-label">${label}</span><span class="chevron">&rsaquo;</span>`;
  li.onclick = () => { $('closeDrawerBtn')?.click(); setTimeout(fn, 320); };
  list.appendChild(li);
}

addItem('settingsList', 'backup', 'Export backup', async () => {
  const os = O();
  if (!os?.db) return os?.toast?.("Couldn't create backup", 'error');
  try {
    os.toast?.('Preparing backup…', 'info');
    const grab = async (name) => (await getDocs(collection(os.db, name))).docs.map((d) => ({ id: d.id, ...d.data() }));
    const out = {
      exportedAt: new Date().toISOString(),
      memories: await grab('memories'),
      todos: await grab('todos'),
      todo_history: await grab('todo_history'),
      stories: await grab('stories')
    };
    const blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `our-space-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    os.toast?.('Backup saved 💾', 'success');
  } catch {
    os.toast?.("Couldn't create backup", 'error');
  }
});

addItem('settingsList', 'phone', 'Download Android app', async () => {
  const os = O();
  for (const name of ['OurSpace.apk', 'UsTogether.apk']) {
    try {
      const r = await fetch(name, { method: 'HEAD', cache: 'no-store' });
      if (!r.ok) continue;
      const a = document.createElement('a');
      a.href = name;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      os?.toast?.('Download started — open the file and tap Install', 'success');
      return;
    } catch {}
  }
  os?.toast?.('The app isn’t available to download yet', 'error');
});

/* =========================================================
   4. COLLAPSIBLE MENU GROUPS & ACCORDIONS
   ========================================================= */
document.addEventListener('click', (e) => {
  const head = e.target.closest?.('.acc-head');
  if (!head) return;
  const acc = head.parentElement;
  if (!acc) return;
  const willOpen = !acc.classList.contains('open');
  document.querySelectorAll('.acc.open').forEach((a) => {
    a.classList.remove('open');
    a.querySelector('.acc-head')?.setAttribute('aria-expanded', 'false');
  });
  if (willOpen) {
    acc.classList.add('open');
    head.setAttribute('aria-expanded', 'true');
  }
});

const groups = [...document.querySelectorAll('.dr-group')];
const collapseAll = () => groups.forEach((g) => {
  g.classList.remove('open');
  g.querySelector('.dr-head')?.setAttribute('aria-expanded', 'false');
});
groups.forEach((g) => g.querySelector('.dr-head')?.addEventListener('click', () => {
  const willOpen = !g.classList.contains('open');
  collapseAll();
  if (willOpen) {
    g.classList.add('open');
    g.querySelector('.dr-head')?.setAttribute('aria-expanded', 'true');
  }
}));
const drawer = $('menuDrawer');
if (drawer) {
  new MutationObserver(() => {
    if (!drawer.classList.contains('active')) setTimeout(collapseAll, 350);
  }).observe(drawer, { attributes: true, attributeFilter: ['class'] });
}

/* =========================================================
   5. REMOVE THE APP PIN LOCK
   ========================================================= */
try { localStorage.removeItem('pinHash'); localStorage.removeItem('bioId'); } catch {}
$('lockScreen')?.remove();
const dropPin = () => document.querySelectorAll('#settingsList li').forEach((li) => {
  if (/PIN lock/i.test(li.textContent)) li.remove();
});
dropPin();
if ($('settingsList')) new MutationObserver(dropPin).observe($('settingsList'), { childList: true });

/* ---------- show / hide password ---------- */
(function () {
  const SVG = (extra) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>${extra || ''}</svg>`;
  const HIDDEN = SVG(); // plain eye: letters are hidden
  const SHOWN = SVG('<path d="M3 3l18 18"/>'); // crossed eye: letters are visible

  function wrap(inp) {
    if (!inp || inp.__pw || !inp.parentNode) return;
    inp.__pw = 1;
    const had = document.activeElement === inp;
    const w = document.createElement('span');
    const cs = getComputedStyle(inp);
    w.className = 'pw-wrap';
    w.style.margin = cs.margin;
    inp.style.margin = '0';
    inp.spellcheck = false;
    inp.parentNode.insertBefore(w, inp);
    w.appendChild(inp);

    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pw-eye';
    const startShown = inp.type !== 'password';
    b.innerHTML = startShown ? SHOWN : HIDDEN;
    b.classList.toggle('on', startShown);
    b.setAttribute('aria-label', startShown ? 'Hide text' : 'Show text');
    b.addEventListener('pointerdown', (e) => e.preventDefault());
    b.addEventListener('click', () => {
      const show = inp.type === 'password';
      inp.type = show ? 'text' : 'password';
      b.innerHTML = show ? SHOWN : HIDDEN;
      b.classList.toggle('on', show);
      b.setAttribute('aria-label', show ? 'Hide text' : 'Show text');
    });
    w.appendChild(b);
    if (had) inp.focus({ preventScroll: true });
  }

  const scan = (root) => {
    if (root?.querySelectorAll) root.querySelectorAll('input[type=password]').forEach(wrap);
  };
  new MutationObserver((ms) => {
    for (const m of ms) {
      m.addedNodes.forEach((n) => {
        if (n.nodeType !== 1) return;
        if (n.matches?.('input[type=password]')) wrap(n);
        else scan(n);
      });
    }
  }).observe(document.documentElement, { childList: true, subtree: true });
  scan(document);
  wrap(document.getElementById('authEmail'));
})();

/* ---------- typing + video smoothness ---------- */
(function () {
  const root = document.documentElement;
  let on = 0;
  let off = 0;
  const isField = (el) => el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
  document.addEventListener('focusin', (e) => {
    if (isField(e.target)) {
      clearTimeout(off);
      clearTimeout(on);
      on = setTimeout(() => root.classList.add('typing'), 500);
    }
  });
  document.addEventListener('focusout', () => {
    clearTimeout(on);
    clearTimeout(off);
    off = setTimeout(() => root.classList.remove('typing'), 300);
  });
  document.addEventListener('play', (e) => {
    if (e.target.tagName === 'VIDEO') root.classList.add('vplay');
  }, true);
  const stop = (e) => {
    if (e.target.tagName === 'VIDEO' && ![...document.querySelectorAll('video')].some((v) => !v.paused && !v.ended)) {
      root.classList.remove('vplay');
    }
  };
  ['pause', 'ended', 'emptied'].forEach((n) => document.addEventListener(n, stop, true));
})();
