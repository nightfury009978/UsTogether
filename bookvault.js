import { collection, doc, getDoc, getDocs, query as fsq, orderBy, limit, setDoc, addDoc, updateDoc, deleteDoc, onSnapshot, runTransaction, serverTimestamp, arrayUnion, arrayRemove } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

const OS = window.OS, db = OS.db;
const root = document.createElement('div');
root.id = 'bv'; root.hidden = true; document.body.appendChild(root);
let books = [], me = {}, unsub = null, view = 'library', query = '', flush = null;

const uid = () => OS.auth.currentUser.uid;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const books$ = () => collection(db, 'vaultBooks');
const chs$ = (b) => collection(db, 'vaultBooks', b, 'chapters');
const saveMe = () => setDoc(doc(db, 'vaultUser', uid()), me).catch(() => OS.toast('Could not save your reading progress', 'error'));
const chapters = async (b) => (await getDocs(chs$(b))).docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, z) => a.order - z.order);
const clean = (html) => {
  const d = new DOMParser().parseFromString(html || '', 'text/html');
  d.body.querySelectorAll('script,style,iframe,object').forEach((n) => n.remove());
  [...d.body.querySelectorAll('*')].reverse().forEach((n) => {
    if (!/^(B|I|U|STRONG|EM|H2|H3|P|DIV|BR|UL|OL|LI|BLOCKQUOTE|HR|IMG)$/.test(n.tagName)) n.replaceWith(...n.childNodes);
    else [...n.attributes].forEach((a) => { if (!(n.tagName === 'IMG' && (a.name === 'data-m' || a.name === 'alt'))) n.removeAttribute(a.name); });
  });
  return d.body.innerHTML;
};
const pct = (b) => { const p = b.pub || [], done = me.done?.[b.id] || [], at = me.pos?.[b.id]; if (!p.length) return 0; const part = at && p.includes(at.c) && !done.includes(at.c) ? at.r : 0; return Math.min(100, Math.round(100 * (p.filter((c) => done.includes(c)).length + part) / p.length)); };

// compress on the phone until the photo is small enough for one database document
async function shrink(file, max) {
  const img = await createImageBitmap(file);
  const c = document.createElement('canvas');
  for (;;) {
    const s = Math.min(1, max / Math.max(img.width, img.height));
    c.width = Math.round(img.width * s) || 1; c.height = Math.round(img.height * s) || 1;
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const out = c.toDataURL('image/jpeg', .72);
    if (out.length < 220000 || max < 300) return out;
    max = Math.round(max * .8);
  }
}
const isPic = (s) => /^data:image\/jpeg;base64,[\w+/=]+$/.test(s || '');
const cover = (b) => `background:${esc(b.color)}${isPic(b.cover) ? ` linear-gradient(#0002,#000d);background-image:linear-gradient(#0002,#000d),url(${b.cover});background-size:cover;background-position:center` : ''}`;
const hydrate = (el, b) => Promise.all([...el.querySelectorAll('img[data-m]')].map(async (img) => {
  try {
    const src = (await getDoc(doc(db, 'vaultBooks', b, 'media', img.dataset.m))).data()?.src;
    if (isPic(src)) img.src = src; else img.alt = 'Photo unavailable';
  } catch { img.alt = 'Photo could not load'; }
}));

function show(html, acts = {}) {
  root.onscroll = null;
  root.innerHTML = html; root.scrollTop = 0;
  root.onclick = async (e) => {
    const t = e.target.closest('[data-a]');
    if (!t) return;
    try {
      if (flush) await flush();
      const fn = acts[t.dataset.a] || nav[t.dataset.a];
      await fn?.(t.dataset.id);
    } catch (err) { console.error(err); OS.toast('That did not work. Check your connection and rules.', 'error'); }
  };
}
const nav = {
  close() { flush = null; unsub?.(); unsub = null; root.hidden = true; },
  library() { flush = null; view = 'library'; library(); },
  favs() { flush = null; view = 'favs'; library(); },
  archive() { flush = null; view = 'archive'; library(); },
  books() { flush = null; view = 'books'; library(); },
  activity() { flush = null; view = 'activity'; library(); },
  new() { bookForm(); },
  open: (id) => details(id),
  readDoc: (id) => openDoc(id),
  toWrite() { sheet = ''; view = 'write'; library(); }
};
const log = (what, title) => addDoc(collection(db, 'vaultActivity'), { who: OS.name(), what, title, at: Date.now() }).catch(console.warn);
const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const P = { library: 'M3 21h18M5 10v8m5-8v8m4-8v8m5-8v8M2 8l10-5 10 5z', books: 'M12 6C10 4 6 4 3 5v14c3-1 7-1 9 1 2-2 6-2 9-1V5c-3-1-7-1-9 1v14', write: 'M20 3C11 4 7 10 6 18l-2 3m2-3c7 0 11-3 12-7h-4l5-2c1-2 1-4 1-6z', activity: 'M6 17V10a6 6 0 0112 0v7l2 1H4zm4 4h4', archive: 'M3 10h18v10H3zm0 0c0-8 18-8 18 0m-11 0v4h4v-4', crown: 'M3 18l-1-11 6 5 4-8 4 8 6-5-1 11z', spark: 'M12 3v18M3 12h18M6 6l12 12M18 6L6 18', funnel: 'M3 5h18l-7 8v7l-4-2v-5z', chart: 'M4 4v16h16M8 16v-4m4 4V8m4 8v-6', search: 'M11 4a7 7 0 100 14 7 7 0 000-14zm5 12l5 5', plus: 'M12 8v8m-4-4h8M12 3a9 9 0 100 18 9 9 0 000-18z', doc: 'M6 3h8l4 4v14H6zm3 8h6m-6 4h6', bulb: 'M9 18h6m-5 3h4M12 3a6 6 0 00-3 11v2h6v-2a6 6 0 00-3-11z', goal: 'M12 4a8 8 0 108 8m-8-4a4 4 0 104 4m-4 0l8-8', out: 'M12 15V4m-4 4l4-4 4 4M5 13v7h14v-7', tree: 'M12 22V9m0 5l-5-4m5 2l5-4M8 22h8M12 9L9 5m3 4l3-4M5 9h1m12-2h1M12 3v1', scales: 'M12 4v17m-5 0h10M4 7h16M4 7l-3 7h6zm16 0l-3 7h6z', peak: 'M2 19l7-11 4 6 3-4 6 9zM12 3v3', flame: 'M12 3c1 5 6 6 6 12a6 6 0 01-12 0c0-3 2-5 3-6 0 3 2 3 2 3 2-3 1-6 1-9z', list: 'M9 6h11M9 12h11M9 18h11M4 6h1m-1 6h1m-1 6h1', sun: 'M12 8a4 4 0 100 8 4 4 0 000-8zM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12l1 1M19 5l-1 1M6 18l-1 1', moon: 'M20 14A8 8 0 1110 4a7 7 0 0010 10z', mark: 'M6 3h12v18l-6-4-6 4z' };
const ic = (k) => svg(P[k]);
const bar = () => `<nav class="bv-nav">${['library', 'books', 'write', 'activity', 'archive'].map((k) => `<button data-a="${k}" class="${view === k ? 'on' : ''}">${ic(k)}${k}</button>`).join('')}</nav>`;
const head = (title, back = 'library', right = '<span></span>', id = '') => `<header class="bv-head"><button data-a="${back}" data-id="${id}" aria-label="Back">‹</button><h2>${esc(title)}</h2>${right}</header>`;
// the cover is worked out from the book's id, so it never changes
const art = (b, cls = '') => { const h = [...b.id].reduce((n, c) => n + c.charCodeAt(0), 0), e = /crime|law|myster/i.test(b.title) ? 'scales' : ['tree', 'crown', 'peak', 'scales'][h % 4]; return `<span class="bv-art lux l${h % 6} ${cls}" ${isPic(b.cover) ? `style="background-image:linear-gradient(#0003,#000b),url(${b.cover})"` : ''}>${ic('crown')}<b>${esc(b.title)}</b>${ic(e)}</span>`; };
const count = (b) => isUpload(b) ? 'Uploaded book' : `${(b.pub || []).length} chapters`;
const isUpload = (b) => b.imported || (b.docs?.length && !(b.pub || []).length && b.color === '#2f3d35');
const row = (b, extra, a = 'open') => `<button class="bv-item" data-a="${a}" data-id="${b.id}">${art(b, 'sm')}<span><b>${esc(b.title)}</b><small>${extra}</small><progress max="100" value="${pct(b)}"></progress></span></button>`;
const QUOTES = ['Some stories are only ours, and that makes them priceless.', 'Write it down today; tomorrow you will be glad you did.', 'A small page a day becomes a whole life remembered.', 'Every chapter we share makes home a little bigger.', 'The ordinary moments are the ones worth keeping.', 'Begin anywhere. The story will find its way.', 'Two voices can tell one story twice as well.'];
const TEMPLATES = { 'Love Letter': '<p>My dearest,</p><p>The first thing I want you to know is…</p><p>Always yours,</p>', 'Our Diary': '<h2>Today</h2><p>What happened:</p><p>What made us smile:</p><p>What to remember:</p>', Poem: '<p>A first line about you…</p><p>A second about us…</p>', Adventure: '<h2>Where we went</h2><p></p><h2>Best moment</h2><p></p><h2>Next time</h2><p></p>' };
const words = (html) => (html || '').replace(/<[^>]*>/g, ' ').split(/\s+/).filter(Boolean).length;
const box = (title, body) => `<section class="bv-card"><h3>✦ ${title}</h3>${body}</section>`;
let filter = 'all', sheet = '', shelfTab = 'books', az = false, onlyFav = false;
const day = (back = 0) => new Date(Date.now() - back * 864e5).toLocaleDateString('en-CA');
const tally = (key, n) => { const d = day(); me.log = { ...me.log, [d]: { ...me.log?.[d], [key]: (me.log?.[d]?.[key] || 0) + n } }; };
const line = (icon, title, sub, a, id = '') => `<button class="bv-line" data-a="${a}" data-id="${id}">${ic(icon)}<span><b>${title}</b><small>${sub}</small></span><i>›</i></button>`;
const sec = (t) => `<h3 class="bv-sec">${t}</h3>`;
const search = (hint) => `<div class="bv-search">${ic('search')}<input id="bvQ" type="search" placeholder="${hint}" aria-label="${hint}"><button data-a="sort" aria-label="Sort A to Z">⇅</button></div>`;
const tabs = (items, on, a) => `<div class="bv-tabs">${items.map(([k, l]) => `<button data-a="${a}" data-id="${k}" class="${on === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
async function purge(id) {
  for (const sub of ['chapters', 'media']) for (const d of (await getDocs(collection(db, 'vaultBooks', id, sub))).docs) await deleteDoc(d.ref);
  await deleteDoc(doc(books$(), id));
}

async function library() {
  if (!P[view]) view = 'library';
  const tab = view, kept = books.filter((b) => !b.deleted), order = (x) => (az ? [...x].sort((p, q) => p.title.localeCompare(q.title)) : x);
  const live = order(kept.filter((b) => !b.archived)).sort((x, y) => !!me.pins?.includes(y.id) - !!me.pins?.includes(x.id));
  const own = kept.filter((b) => !isUpload(b));
  const needs = tab === 'write' || tab === 'activity' || (tab === 'books' && filter === 'draft') || (tab === 'archive' && shelfTab === 'chapters');
  const all = needs ? await Promise.all(own.map(async (b) => ({ b, list: await chapters(b.id) }))) : [];
  const recent = tab === 'activity' ? (await getDocs(fsq(collection(db, 'vaultActivity'), orderBy('at', 'desc'), limit(20)))).docs.map((d) => d.data()) : [];
  if (view !== tab) return;
  const drafts = all.flatMap(({ b, list }) => list.filter((c) => c.status === 'draft').map((c) => ({ b, c })));
  const stored = all.flatMap(({ b, list }) => list.filter((c) => c.status === 'archived').map((c) => ({ b, c })));
  const empty = '<p class="bv-empty">Nothing here yet.</p>';
  const meter = (b) => `<span class="bv-meter"><progress max="100" value="${pct(b)}"></progress>${pct(b)}%</span>`;
  let body = '', title = tab, sub = '', right = 'spark';
  if (tab === 'library') {
    const top = live[0], last = live.find((b) => b.id === me.last);
    title = 'Book Vault'; sub = 'A library of everything we’ve written.';
    body = search('Search books') + (!top ? empty : `${sec('Featured Book')}<div class="bv-card bv-feat">${art(top)}<div><h2>${esc(top.title)}</h2><small>${count(top)} · ${pct(top)}% · ${OS.fmt(new Date(top.updatedAt))}</small><button class="gold" data-a="open" data-id="${top.id}">${ic('books')} Continue Reading</button></div></div>
      ${last ? `${sec('Continue Reading')}<button class="bv-card bv-cont" data-a="open" data-id="${last.id}">${art(last, 'sm')}<span><b>${esc(last.title)}</b><small>${pct(last)}% read</small><progress max="100" value="${pct(last)}"></progress></span><i>›</i></button>` : ''}
      ${sec('My Bookshelf')}<div class="bv-shelf">${live.map((b) => `<button data-a="open" data-id="${b.id}" data-s="${esc(b.title)}">${art(b)}</button>`).join('')}</div>`);
  } else if (tab === 'books') {
    title = 'My Books'; right = 'funnel';
    const list = live.filter((b) => (!onlyFav || me.favs?.includes(b.id)) && (filter === 'all' || (filter === 'done' ? pct(b) === 100 : filter === 'draft' ? b.draft || drafts.some((d) => d.b.id === b.id) : pct(b) > 0 && pct(b) < 100)));
    body = search('Search books') + tabs([['all', 'All'], ['reading', 'In progress'], ['done', 'Completed'], ['draft', 'Drafts']], filter, 'filter') + `<div class="bv-two">${list.map((b) => `<div class="bv-tile" data-s="${esc(b.title)}"><button class="bv-open" data-a="open" data-id="${b.id}">${art(b)}<b>${me.pins?.includes(b.id) ? '📌 ' : ''}${esc(b.title)}</b><small>${esc(b.subtitle || count(b))}</small>${meter(b)}</button><details><summary aria-label="Book options">⋮</summary><button data-a="shelve" data-id="${b.id}">Archive</button><button data-a="pin" data-id="${b.id}">${me.pins?.includes(b.id) ? 'Unpin' : 'Pin'}</button><button data-a="fav" data-id="${b.id}">${me.favs?.includes(b.id) ? 'Unfavourite' : 'Favourite'}</button><small>${pct(b)}% completed</small></details></div>`).join('')}</div>${list.length ? '' : empty}`;
  } else if (tab === 'write') {
    sub = 'Bring your stories to life.';
    const back = `<button class="bv-back" data-a="sheet" data-id="">‹ Write</button>`;
    const today = me.log?.[day()]?.w || 0;
    if (!sheet) body = `<button class="bv-card bv-hero2" data-a="sheet" data-id="cont">${ic('books')}<span><b>Continue Writing</b><small>Pick up where you left off</small></span><i>›</i></button><div class="bv-card bv-lines">${line('plus', 'New Book', 'Start a fresh story', 'new')}${line('doc', 'Templates', 'Use a template to get started', 'sheet', 'tpl')}${line('bulb', 'Notes & Ideas', 'Capture your thoughts', 'sheet', 'notes')}${line('goal', 'Goals', 'Set and track your writing goals', 'sheet', 'goals')}${line('out', 'Export', 'Export your books and chapters', 'sheet', 'export')}</div><blockquote class="bv-card bv-quote">${QUOTES[Math.floor(Date.now() / 864e5) % QUOTES.length]}</blockquote>`;
    else if (sheet === 'cont') body = back + (drafts.map(({ b, c }, n) => line('write', esc(c.title || 'Untitled'), `${esc(b.title)} · ${words(c.content)} words`, 'resume', n)).join('') || '<p>No unfinished chapters.</p>') + sec('Add a chapter to a book') + own.filter((b) => !b.archived).map((b) => line('books', esc(b.title), 'Add a chapter', 'writeIn', b.id)).join('');
    else if (sheet === 'tpl') body = back + Object.keys(TEMPLATES).map((t) => line('doc', t, 'Start with this layout', 'template', t)).join('');
    else if (sheet === 'notes') body = back + `<textarea id="bvNote" rows="3" placeholder="Jot an idea" aria-label="New note"></textarea><button class="gold" data-a="note">Save note</button>${(me.notes || []).map((t, n) => `<div class="bv-card bv-row"><p class="grow">${esc(t)}</p><button data-a="unnote" data-id="${n}">Archive</button></div>`).join('')}`;
    else if (sheet === 'goals') body = back + `<div class="bv-card"><p>${today} of ${me.goal || 300} words today</p><progress max="${me.goal || 300}" value="${today}"></progress><input id="bvGoal" type="number" min="1" value="${me.goal || 300}" aria-label="Daily word goal"><button class="gold" data-a="goal">Save goal</button></div>`;
    else body = back + own.map((b) => line('out', esc(b.title), 'Save as a web page (text)', 'export', b.id)).join('');
  } else if (tab === 'activity') {
    sub = 'Track your journey.'; right = 'chart';
    const wrote = (i) => me.log?.[day(i)]?.w > 0;
    let streak = 0; for (let i = wrote(0) ? 0 : 1; wrote(i); i++) streak++;
    const week = [6, 5, 4, 3, 2, 1, 0], sum = (k) => week.reduce((n, i) => n + (me.log?.[day(i)]?.[k] || 0), 0), mins = Math.round(sum('s') / 60);
    const stat = (l, v) => `<div><small>${l}</small><b>${v}</b></div>`;
    body = `<section class="bv-card">${sec('Writing Streak')}<div class="bv-streak">${ic('flame')}<b>${streak}</b> Days <small>${streak ? 'Keep going!' : 'Write today to begin.'}</small></div><div class="bv-days">${week.map((i) => `<span class="${wrote(i) ? 'on' : ''}">${wrote(i) ? '✓' : new Date(Date.now() - i * 864e5).toLocaleDateString('en', { weekday: 'narrow' })}</span>`).join('')}</div></section>
      <section class="bv-card" id="bvWeek">${sec('This Week')}<div class="bv-stats">${stat('Words written', sum('w').toLocaleString())}${stat('Time spent', `${Math.floor(mins / 60)}h ${mins % 60}m`)}${stat('Chapters', sum('c'))}</div></section>
      <section class="bv-card">${sec('All time')}${all.map(({ b, list }) => `<p>${esc(b.title)} · ${list.reduce((n, c) => n + words(c.content), 0)} words</p>`).join('')}<p>${kept.filter((b) => pct(b) === 100).length} books completed</p></section>
      <section class="bv-card">${sec('Recent Activity')}${recent.map((x) => `<div class="bv-line">${ic('books')}<span><b>${esc(x.who)} · ${esc(x.what)}: ${esc(x.title)}</b><small>${new Date(x.at).toLocaleString()}</small></span></div>`).join('') || empty}</section>`;
  } else {
    sub = 'Your stories. Safely stored.'; right = 'archive';
    const item = (b, name, note, act, id) => `<div class="bv-card bv-row bv-old" data-s="${esc(name)}">${art(b, 'sm')}<span class="grow"><b>${esc(name)}</b><small>${esc(note)}</small></span>${act.map(([a, l]) => `<button data-a="${a}" data-id="${id}">${l}</button>`).join('')}</div>`;
    let rows = '';
    if (shelfTab === 'books') rows = order(kept.filter((b) => b.archived)).map((b) => item(b, b.title, count(b), [['open', 'View'], ['restore', 'Restore']], b.id)).join('');
    if (shelfTab === 'chapters') rows = stored.map(({ b, c }, n) => item(b, c.title || 'Untitled', b.title, [['unstash', 'Restore']], n)).join('');
    if (shelfTab === 'notes') rows = (me.oldNotes || []).map((t, n) => `<div class="bv-card bv-row" data-s="${esc(t)}"><p class="grow">${esc(t)}</p><button data-a="renote" data-id="${n}">Restore</button></div>`).join('');
    if (shelfTab === 'deleted') rows = books.filter((b) => b.deleted).map((b) => item(b, b.title, 'Deleted', [['undelete', 'Restore'], ['forever', 'Delete']], b.id)).join('');
    body = search('Search archived items') + tabs([['books', 'Books'], ['chapters', 'Chapters'], ['notes', 'Notes'], ['deleted', 'Deleted']], shelfTab, 'shelfTab') + (rows || empty);
  }
  const flip = (key, id) => { const set = new Set(me[key]); set.has(id) ? set.delete(id) : set.add(id); me[key] = [...set]; saveMe(); library(); };
  const patch = async (id, data, what) => { await updateDoc(doc(books$(), id), data); log(what, books.find((b) => b.id === id)?.title); };
  const go = (v) => () => { view = v; sheet = ''; library(); };
  show(`<header class="bv-head"><button data-a="close" aria-label="Back to Our Space">${ic('crown')}</button><h2>${title}</h2><button data-a="side" aria-label="${right === 'funnel' ? 'Show favourites' : right === 'spark' ? 'Add a book' : 'More'}" class="${onlyFav && right === 'funnel' ? 'gold' : ''}">${ic(right)}</button></header><p class="bv-sub">${sub}</p>
    <div id="bvPlus" class="bv-card" hidden>${picker('', 'Upload a book')}<button class="gold" data-a="new">Write a book</button></div><main id="bvMain">${body}</main>${bar()}`, {
    side() { if (right === 'spark') root.querySelector('#bvPlus').hidden ^= 1; else if (right === 'funnel') { onlyFav = !onlyFav; library(); } else if (right === 'chart') root.querySelector('#bvWeek').scrollIntoView(); else library(); },
    library: go('library'), books: go('books'), write: go('write'), activity: go('activity'), archive: go('archive'),
    sort() { az = !az; library(); }, filter(k) { filter = k; library(); }, shelfTab(k) { shelfTab = k; library(); }, sheet(k) { sheet = k; library(); },
    pin: (id) => flip('pins', id), fav: (id) => flip('favs', id),
    async shelve(id) { await patch(id, { archived: true }, 'Archived a book'); OS.toast('Book archived', 'success'); },
    restore: (id) => patch(id, { archived: false }, 'Restored a book'),
    undelete: async (id) => { await patch(id, { deleted: false }, 'Restored a deleted book'); library(); },
    async forever(id) { if (confirm('Delete this book forever? This cannot be undone.')) { await purge(id); library(); } },
    async unstash(n) { const { b, c } = stored[n]; await updateDoc(doc(chs$(b.id), c.id), { status: 'draft' }); library(); },
    writeIn: (id) => details(id, 'chapters'),
    resume: (n) => editor(drafts[n].b, drafts[n].c),
    template(t) {
      const ref = doc(books$()), b = { title: t, by: OS.name(), createdAt: Date.now(), updatedAt: Date.now(), archived: false, pub: [] };
      setDoc(ref, b).catch(() => OS.toast('Book was not saved', 'error'));
      editor({ id: ref.id, ...b }, { title: t, content: TEMPLATES[t], status: 'draft', order: Date.now(), version: 0, by: OS.name() });
    },
    note() { const t = root.querySelector('#bvNote').value.trim(); if (!t) return; me.notes = [t, ...(me.notes || [])]; saveMe(); library(); },
    unnote(n) { me.oldNotes = [...me.notes.splice(+n, 1), ...(me.oldNotes || [])]; saveMe(); library(); },
    renote(n) { me.notes = [...me.oldNotes.splice(+n, 1), ...(me.notes || [])]; saveMe(); library(); },
    goal() { me.goal = Math.max(1, +root.querySelector('#bvGoal').value || 300); saveMe(); library(); },
    async export(id) {
      const b = books.find((x) => x.id === id), list = (await chapters(id)).filter((c) => c.status !== 'archived');
      const html = `<meta charset="utf-8"><h1>${esc(b.title)}</h1>${list.map((c) => `<h2>${esc(c.title)}</h2>${clean(c.content)}`).join('')}`;
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([html], { type: 'text/html' })), download: `${b.title}.html`, className: 'bv-card', textContent: `Tap to save ${b.title}` });
      root.querySelector('#bvMain').prepend(a); root.scrollTop = 0;
    }
  });
  const q = root.querySelector('#bvQ');
  if (q) q.oninput = () => root.querySelectorAll('[data-s]').forEach((el) => { el.hidden = !el.dataset.s.toLowerCase().includes(q.value.toLowerCase()); });
}

// ---- uploaded books: read only, shown as real text in the vault's own font ----
const script = (src) => new Promise((res, rej) => { if (document.querySelector(`script[src="${src}"]`)) return res(); const el = document.createElement('script'); el.src = src; el.onload = res; el.onerror = () => { el.remove(); rej(new Error('offline')); }; document.head.append(el); });
const CDN = 'https://cdnjs.cloudflare.com/ajax/libs/';
const paras = (list) => list.map((t) => `<p>${esc(t)}</p>`).join('');
async function extract(blob, name) {
  const out = [];
  const add = (title, list) => { if (list.join('').trim()) out.push({ title, content: paras(list) }); };
  if (/\.txt$/i.test(name)) {
    const all = (await blob.text()).split(/\n\s*\n/);
    for (let i = 0; i < all.length; i += 60) add(`Part ${out.length + 1}`, all.slice(i, i + 60));
  } else if (/\.pdf$/i.test(name)) {
    await script(CDN + 'pdf.js/3.11.174/pdf.min.js');
    pdfjsLib.GlobalWorkerOptions.workerSrc = CDN + 'pdf.js/3.11.174/pdf.worker.min.js';
    const pdf = await pdfjsLib.getDocument({ data: await blob.arrayBuffer(), isEvalSupported: false }).promise;
    let list = [], line = '', title = 'Opening', from = 1;
    for (let p = 1; p <= pdf.numPages; p++) {
      let y = null;
      for (const t of (await (await pdf.getPage(p)).getTextContent()).items) {
        const gap = y === null ? 0 : Math.abs(y - t.transform[5]);
        if (gap > 2) {
          const head = /^\s*(chapter\s+[\w-]+|prologue|epilogue)\b.{0,50}$/i.test(line);
          if (head) { add(title, list); list = []; title = line.trim(); line = ''; from = p; }
          else if (gap > (t.height || 10) * 1.7 || /[.!?”"]\s*$/.test(line)) { list.push(line); line = ''; }
          else line += ' ';
        }
        line += t.str; y = t.transform[5];
      }
      list.push(line); line = '';
      if (p - from >= 11) { add(title, list); list = []; from = p + 1; title = `Page ${p + 1}`; }
    }
    add(title, list);
  } else {
    await script(CDN + 'jszip/3.10.1/jszip.min.js');
    const zip = await JSZip.loadAsync(blob);
    const xml = async (path, type = 'application/xml') => new DOMParser().parseFromString(await zip.file(path).async('string'), type);
    const opf = (await xml('META-INF/container.xml')).querySelector('rootfile').getAttribute('full-path'), pack = await xml(opf);
    const items = Object.fromEntries([...pack.getElementsByTagName('item')].map((i) => [i.getAttribute('id'), i.getAttribute('href')]));
    for (const ref of pack.getElementsByTagName('itemref')) {
      const path = decodeURIComponent(new URL(items[ref.getAttribute('idref')], 'http://x/' + opf).pathname.slice(1));
      const page = await xml(path, 'text/html');
      add(page.querySelector('h1,h2,h3')?.textContent.trim() || `Part ${out.length + 1}`, [...page.body.querySelectorAll('h1,h2,h3,h4,p,li')].map((n) => n.textContent.trim()).filter(Boolean));
    }
  }
  return out.map((c, n) => ({ ...c, id: `s${n}`, status: 'published', by: '' }));
}
const cache = {};
async function openDoc(id) {
  const b = books.find((x) => x.id === id), d = b.docs.at(-1);
  OS.toast('Opening your book…', 'success');
  if (!cache[d.id]) {
    let data = '';
    for (let i = 0; i < d.n; i++) data += (await getDoc(part(id, d.id, i))).data().src;
    cache[d.id] = await extract(await (await fetch(data)).blob(), d.name);
  }
  const list = cache[d.id];
  if (!list.length) return OS.toast('This file has no readable text (it may be scanned pages). Use the file button to open it.', 'error');
  b.pub = list.map((c) => c.id); b.imported = true;
  updateDoc(doc(books$(), id), { pub: b.pub, imported: true }).catch(console.warn);
  reader(b, list, me.pos?.[id]?.c);
}
// counts reading time while a book page is on screen
let ticks = 0;
setInterval(() => {
  if (root.hidden || document.hidden || !me.last || !root.querySelector('[data-ch]') || root.querySelector('.bv-ed')) return;
  tally('s', 15);
  me.secs = { ...me.secs, [me.last]: (me.secs?.[me.last] || 0) + 15 };
  if (++ticks % 4 === 0) saveMe();
}, 15000);

function bookForm(b) {
  const f = (k, label, tag = 'input') => `<label>${label}${tag === 'input' ? `<input id="f_${k}" value="${esc(b?.[k])}">` : `<textarea id="f_${k}" rows="3">${esc(b?.[k])}</textarea>`}</label>`;
  const save = async (draft) => {
    const data = { updatedAt: Date.now(), draft };
    root.querySelectorAll('[id^=f_]').forEach((i) => { data[i.id.slice(2)] = i.value.trim(); });
    if (!data.title) return OS.toast('Give your book a title', 'error');
    const ref = b ? doc(books$(), b.id) : doc(books$());
    setDoc(ref, b ? data : { ...data, by: OS.name(), createdAt: Date.now(), archived: false, pub: [] }, { merge: true }).catch(() => OS.toast('Book was not saved', 'error'));
    log(b ? 'Edited a book' : 'Created a book', data.title);
    details(ref.id);
  };
  show(`${head(b ? 'Edit Book' : 'Create New Book', b ? 'open' : 'library', undefined, b?.id)}
  ${f('title', 'Book Title')}${f('subtitle', 'Subtitle (Optional)')}${f('description', 'Description', 'textarea')}${f('quote', 'Opening Quote (Optional)')}${f('dedication', 'Dedication (Optional)')}
  <div class="bv-row two"><button data-a="draft">Save as Draft</button><button class="gold" data-a="ok">${b ? 'Save Book' : 'Create Book'}</button></div>`, { draft: () => save(true), ok: () => save(false) });
}

async function details(id, page = 'info', tab = 'all') {
  flush = null;
  const snap = await getDoc(doc(books$(), id));
  if (!snap.exists()) return nav.library();
  const b = { id, ...snap.data() }, list = (await chapters(id)).filter((c) => c.status !== 'archived'), pub = list.filter((c) => c.status === 'published');
  const move = async (cid, step) => {
    const i = list.findIndex((c) => c.id === cid), j = i + step;
    if (!list[j]) return;
    [list[i], list[j]] = [list[j], list[i]];
    await Promise.all(list.map((c, n) => updateDoc(doc(chs$(id), c.id), { order: n })));
    log('Reordered chapters', b.title); details(id, page, tab);
  };
  const item = (c) => `<div class="bv-card bv-ch"><i>${String(list.indexOf(c) + 1).padStart(2, '0')}</i><div><b>${esc(c.title || 'Untitled')}</b><small>${esc(c.openingQuote || c.subtitle)}</small><small>${esc(c.by)} · ${c.status}${c.updatedAt ? ' · ' + OS.fmt(new Date(c.updatedAt)) : ''}${me.done?.[id]?.includes(c.id) ? ' · ✓ read' : ''}</small></div>
    <details><summary aria-label="Chapter options">•••</summary>${[['ch', 'Edit'], ...(c.status === 'published' ? [['rd', 'Read']] : []), ['up', 'Move up'], ['down', 'Move down'], ['stash', 'Archive'], ['copy', 'Duplicate'], ['rm', 'Delete']].map(([a, l]) => `<button data-a="${a}" data-id="${c.id}">${l}</button>`).join('')}</details></div>`;
  const people = [...new Set([b.by, ...list.map((c) => c.by)])];
  show(page === 'chapters' ? `${head(b.title, 'open', undefined, id)}<div class="bv-row">${['all', 'draft', 'published'].map((t) => `<button data-a="tab" data-id="${t}" class="${t === tab ? 'gold' : ''}">${t === 'all' ? 'All Chapters' : t === 'draft' ? 'Drafts' : 'Published'}</button>`).join('')}</div>${list.filter((c) => tab === 'all' || c.status === tab).map(item).join('') || '<p class="bv-empty">No chapters here.</p>'}<button class="gold wide" data-a="write">＋ New Chapter</button>`
  : `${head('', 'library')}<div class="bv-hero">${art(b, 'big')}<p>${esc(b.subtitle)}</p><small>${esc(b.description)}</small><p><i>${esc(b.quote)}</i></p><small>${esc(b.dedication)}</small><p>${people.map((p) => `<em class="bv-av">${esc(p?.[0])}</em>`).join('')} ${esc(people.join(' & '))}</p></div>
  <div class="bv-stats"><div><b>${list.length}</b>Chapters</div><div><b>${pct(b)}%</b>Progress</div><div><b>${OS.fmt(new Date(b.updatedAt))}</b>Updated</div></div>
  <div class="bv-row two"><button class="gold" data-a="read" ${pub.length ? '' : 'disabled'}>${me.pos?.[id] ? 'Continue Reading' : 'Start Reading'}</button><button data-a="write">Write Chapter</button></div>
  <div class="bv-icons"><button data-a="edit"><span>✏️</span>Edit Book</button><button data-a="fav"><span>${me.favs?.includes(id) ? '♥' : '♡'}</span>Favourite</button><button data-a="arch"><span>🗄️</span>${b.archived ? 'Restore' : 'Archive'}</button><button data-a="more"><span>•••</span>More</button></div>
  <div class="bv-card" id="bvMore" hidden><button class="wide" data-a="del">Delete book permanently</button></div>
  ${(b.docs || []).map((d) => `<button class="bv-card" data-get="${esc(JSON.stringify({ b: id, f: d.id, n: d.n, name: d.name }))}">📄 ${esc(d.name)}</button>`).join('')}${picker(id, 'Add a document')}
  <div class="bv-row"><h3 class="grow">Chapters</h3><button data-a="all">See All</button></div>${list.slice(0, 3).map(item).join('') || '<p class="bv-empty">Write the first chapter.</p>'}${bar()}`, {
    edit: () => bookForm(b), all: () => details(id, 'chapters'), tab: (t) => details(id, 'chapters', t),
    more() { root.querySelector('#bvMore').hidden ^= 1; },
    books() { view = 'books'; library(); }, write: () => editor(b, { title: '', content: '', status: 'draft', order: Date.now(), version: 0, by: OS.name() }),
    activity() { view = 'activity'; library(); },
    ch: (c) => editor(b, list.find((x) => x.id === c)), read: () => reader(b, pub, me.pos?.[id]?.c), rd: (c) => reader(b, pub, c),
    fav() { const s = new Set(me.favs); s.has(id) ? s.delete(id) : s.add(id); me.favs = [...s]; saveMe(); details(id); },
    async arch() { await updateDoc(doc(books$(), id), { archived: !b.archived }); log(b.archived ? 'Restored a book' : 'Archived a book', b.title); nav.library(); },
    async del() {
      if (!confirm('Move this book to Deleted? You can restore it from Archive.')) return;
      await updateDoc(doc(books$(), id), { deleted: true }); log('Deleted a book', b.title); nav.library();
    },
    async stash(c) { await updateDoc(doc(chs$(id), c), { status: 'archived' }); await updateDoc(doc(books$(), id), { pub: arrayRemove(c) }); details(id, page, tab); },
    up: (c) => move(c, -1), down: (c) => move(c, 1),
    async copy(c) { const { id: _, ...d } = list.find((x) => x.id === c); await addDoc(chs$(id), { ...d, title: d.title + ' (copy)', status: 'draft', order: Date.now(), version: 1 }); details(id, page, tab); },
    async rm(c) { if (!confirm('Delete this chapter?')) return; await deleteDoc(doc(chs$(id), c)); await updateDoc(doc(books$(), id), { pub: arrayRemove(c) }); details(id, page, tab); }
  });
}

function editor(b, c) {
  const ref = c.id ? doc(chs$(b.id), c.id) : doc(chs$(b.id));
  const key = `bv:${uid()}:${b.id}:${c.id || 'new'}`;
  let d = { ...c }, dirty = false, timer, chain = Promise.resolve();
  try {
    const kept = JSON.parse(localStorage.getItem(key));
    if (kept && confirm('Restore your unsaved writing?')) { d = { ...d, ...kept }; dirty = true; }
  } catch {}
  const fields = ['title', 'subtitle', 'openingQuote', 'closingQuote'];
  const btns = (a) => a.map(([k, l]) => `<button type="button" data-cmd="${k}" aria-label="${k}">${l}</button>`).join('');
  show(`${head('Edit Chapter', 'back', '<button data-a="save">Save</button>')}<small id="bvS" role="status">${dirty ? 'Unsaved changes' : 'Ready'}</small>
  ${[['title', 'Chapter Title'], ['subtitle', 'Subtitle (Optional)'], ['openingQuote', 'Opening Quote (Optional)'], ['closingQuote', 'Closing Quote (Optional)']].map(([k, l]) => `<label>${l}<input id="e_${k}" value="${esc(d[k])}"></label>`).join('')}
  <div class="bv-tools">${btns([['bold', '<b>B</b>'], ['italic', '<i>I</i>'], ['underline', '<u>U</u>'], ['formatBlock:h2', 'H1'], ['formatBlock:h3', 'H2'], ['insertUnorderedList', '•≡'], ['insertOrderedList', '1≡'], ['justifyCenter', '≡'], ['justifyLeft', '⫷'], ['undo', '↶'], ['redo', '↷']])}</div>
  <div class="bv-ed" contenteditable="true" role="textbox" aria-multiline="true" aria-label="Chapter text">${clean(d.content)}</div>
  <div class="bv-tools"><button type="button" id="bvPic">＋ Image</button>${btns([['formatBlock:blockquote', '❝ Quote'], ['insertHorizontalRule', '― Divider']])}<button type="button" id="bvDate">📅 Date</button><button data-a="preview">👁 Preview</button></div><input type="file" id="bvFiles" accept="image/*" multiple hidden>
  <div class="bv-row two"><button data-a="save">${c.status === 'published' ? 'Save Changes' : 'Save Draft'}</button>${c.status === 'published' ? '' : '<button class="gold" data-a="publish">Publish Chapter</button>'}</div><div id="bvPrev" class="bv-over" hidden></div>`, {
    back: () => { flush = null; details(b.id, 'chapters'); },
    async save() { read(); if (await push() && d.version) log('Saved a chapter', d.title); },
    async publish() { if (await push('published')) { log('Published a chapter', d.title); flush = null; details(b.id, 'chapters'); } },
    preview() { read(); const p = root.querySelector('#bvPrev'); p.innerHTML = `<header class="bv-head"><button data-a="hide" aria-label="Back to edit">‹</button><h2>Preview Chapter</h2><span></span></header><article class="bv-page bv-dark"><h1>${esc(d.title)}</h1><blockquote>${esc(d.openingQuote)}</blockquote>${d.content}<p>${esc(d.closingQuote)}</p></article><button class="wide" data-a="hide">Back to Edit</button>`; p.hidden = false; hydrate(p, b.id); },
    hide() { root.querySelector('#bvPrev').hidden = true; }
  });
  const ed = root.querySelector('.bv-ed'), status = (t) => { const s = root.querySelector('#bvS'); if (s) s.textContent = t; };
  const read = () => { fields.forEach((k) => { d[k] = root.querySelector('#e_' + k)?.value ?? d[k]; }); d.content = clean(ed.innerHTML); };
  const push = (state) => (chain = chain.then(async () => {
    if (!dirty && !state) return true;
    read(); status('Saving...');
    const sent = JSON.stringify([d.content, ...fields.map((k) => d[k])]);
    const { id: _, counted: __, ...data } = d;
    Object.assign(data, { status: state || d.status, editedBy: OS.name(), updatedAt: Date.now(), version: (d.version || 0) + 1 });
    if (state) data.publishedAt = Date.now();
    try {
      await runTransaction(db, async (tx) => {
        const now = await tx.get(ref);
        if ((now.data()?.version || 0) !== (d.version || 0)) throw new Error('conflict');
        tx.set(ref, data);
        tx.update(doc(books$(), b.id), { updatedAt: Date.now(), ...(data.status === 'published' ? { pub: arrayUnion(ref.id) } : {}) });
      });
    } catch (e) {
      status('Save failed');
      OS.toast(e.message === 'conflict' ? 'This chapter changed elsewhere. Your text is kept on this phone: copy it, then reopen the chapter.' : 'Save failed. Your text is kept on this phone.', 'error');
      return false;
    }
    const added = words(data.content) - (d.counted ?? words(c.content));
    if (added > 0) { tally('w', added); saveMe(); }
    d.counted = words(data.content);
    d.version = data.version; d.status = data.status;
    read();
    dirty = sent !== JSON.stringify([d.content, ...fields.map((k) => d[k])]);
    if (!dirty) localStorage.removeItem(key);
    status(dirty ? 'Unsaved changes' : 'Saved');
    return true;
  }));
  root.oninput = (e) => {
    if (!ed.isConnected || !(e.target === ed || e.target.id.startsWith('e_'))) return;
    dirty = true; read(); status('Unsaved changes');
    try { localStorage.setItem(key, JSON.stringify(d)); } catch {}
    clearTimeout(timer);
    if (d.status === 'draft') timer = setTimeout(() => push(), 2500);
  };
  root.querySelectorAll('[data-cmd]').forEach((btn) => {
    btn.onpointerdown = (e) => e.preventDefault();
    btn.onclick = () => { const [cmd, val] = btn.dataset.cmd.split(':'); ed.focus(); document.execCommand(cmd, false, val); ed.dispatchEvent(new Event('input', { bubbles: true })); };
  });
  root.querySelector('#bvDate').onclick = () => { const what = prompt('Which date or event?'); if (what) { ed.focus(); document.execCommand('insertText', false, `📅 ${what}`); } };
  const files = root.querySelector('#bvFiles');
  let spot = null;
  root.querySelector('#bvPic').onclick = () => {
    const s = getSelection();
    spot = s.rangeCount && ed.contains(s.anchorNode) ? s.getRangeAt(0).cloneRange() : null;
    files.click();
  };
  files.onchange = async () => {
    for (const file of files.files) {
      try {
        const src = await shrink(file, 1280), m = doc(collection(db, 'vaultBooks', b.id, 'media'));
        setDoc(m, { src, at: Date.now() }).catch(() => OS.toast('A photo was not uploaded. Remove it and add it again.', 'error'));
        const box = document.createElement('p'), img = document.createElement('img');
        img.dataset.m = m.id; img.alt = 'Chapter photo'; img.src = src; box.append(img);
        const after = document.createElement('p'); after.append(document.createElement('br'));
        if (spot) { spot.collapse(false); spot.insertNode(box); spot.setStartAfter(box); } else ed.append(box);
        box.after(after);
        ed.dispatchEvent(new Event('input', { bubbles: true }));
      } catch { OS.toast('Could not read that photo', 'error'); }
    }
    files.value = '';
  };
  hydrate(ed, b.id);
  // leaving the screen: drafts save to the cloud, published edits stay on this phone until "Save changes"
  flush = async () => { clearTimeout(timer); if (ed.isConnected && d.status === 'draft' && dirty) push(); };
}

function reader(b, list, cid) {
  const i = Math.max(0, list.findIndex((c) => c.id === cid)), modern = me.mode === 'modern';
  const theme = me.theme || 'dark', size = me.size || 18, c = list[i];
  const page = (x, n) => `<article class="bv-page bv-${theme}" data-ch="${x.id}" style="font-size:${size}px"><p style="text-align:center">CHAPTER ${n + 1}</p><h1>${esc(x.title)}</h1><h2>${esc(x.subtitle)}</h2><blockquote>${esc(x.openingQuote)}</blockquote>${clean(x.content)}<hr><p style="text-align:center"><i>${esc(x.closingQuote)}</i><br><small>${esc(x.by)} · ${x.publishedAt ? OS.fmt(new Date(x.publishedAt)) : ''}</small></p></article>`;
  me.last = b.id;
  const mark = (id, r) => {
    if (r > .95 && !me.done?.[b.id]?.includes(id)) tally('c', 1);
    me.pos = { ...me.pos, [b.id]: { c: id, r } };
    if (r > .95) me.done = { ...me.done, [b.id]: [...new Set([...(me.done?.[b.id] || []), id])] };
  };
  const here = () => {
    const el = [...root.querySelectorAll('[data-ch]')].filter((a) => a.getBoundingClientRect().top < innerHeight / 2).pop() || root.querySelector('[data-ch]');
    const box = el.getBoundingClientRect();
    return { id: el.dataset.ch, r: Math.min(1, Math.max(0, (innerHeight - box.top) / box.height)) };
  };
  const keep = () => { const h = here(); mark(h.id, h.r); saveMe(); };
  const again = (id) => reader(b, list, id);
  const set = (k, v) => { keep(); me[k] = v; saveMe(); again(me.pos[b.id].c); };
  show(`<header class="bv-head bv-rhead"><button data-a="back" aria-label="Back">←</button><h2>${esc(b.title)}</h2><span><button data-a="bm" aria-label="Bookmark">${ic('mark')}</button><button data-a="aa" aria-label="More options">⋯</button></span></header>
  <div class="bv-card" id="bvAa" hidden><button data-a="mode">${modern ? 'Book mode' : 'Scroll mode'}</button><button data-a="small">A−</button><button data-a="big">A+</button><button data-a="theme">Theme</button><button data-a="bm">🔖 Bookmark</button></div>
  <div id="bvToc" class="bv-over" hidden><header class="bv-head"><span></span><h2>Table of Contents</h2><span></span></header>${list.map((x, n) => `<button class="bv-item" data-a="go" data-id="${x.id}"><i>${String(n + 1).padStart(2, '0')}</i><span><b>${esc(x.title)}</b><small>${esc(x.openingQuote || x.subtitle)}</small></span></button>`).join('')}${(me.marks || []).filter((m) => m.b === b.id).map((m) => `<div class="bv-row"><button class="grow" data-a="jump" data-id="${m.t}">🔖 ${esc(list.find((x) => x.id === m.c)?.title)} · ${Math.round(m.r * 100)}%</button><button data-a="unmark" data-id="${m.t}" aria-label="Remove bookmark">×</button></div>`).join('')}<button class="wide" data-a="toc">Close</button></div>
  ${modern ? `<progress max="100" value="${pct(b)}"></progress>${list.map(page).join('')}` : page(c, i)}
  <div class="bv-row">${!modern && i > 0 ? `<button data-a="go" data-id="${list[i - 1].id}">← Previous</button>` : ''}<span class="grow"></span>${!modern && list[i + 1] ? '<button data-a="next">Next →</button>' : '<button data-a="done">Finished ✓</button>'}</div>
  <footer class="bv-nav bv-rbar"><div><input type="range" id="bvSeek" max="100" value="${pct(b)}" aria-label="Position in book"><small>${pct(b)}% read</small><small>${modern ? 'Scroll mode' : `${i + 1} / ${list.length}`}</small></div><button data-a="aa" aria-label="Text settings">Aa</button><button data-a="toc" aria-label="Contents">${ic('list')}</button><button data-a="light" aria-label="Light page">${ic('sun')}</button><button data-a="night" aria-label="Dark page">${ic('moon')}</button></footer>`, {
    light: () => set('theme', 'parch'),
    night: () => set('theme', 'dark'),
    aa() { root.querySelector('#bvAa').hidden ^= 1; },
    toc() { root.querySelector('#bvToc').hidden ^= 1; },
    back() { keep(); details(b.id); },
    mode: () => set('mode', modern ? 'book' : 'modern'),
    theme: () => set('theme', { parch: 'dark', dark: 'light', light: 'parch' }[theme]),
    small: () => set('size', Math.max(14, size - 2)),
    big: () => set('size', Math.min(28, size + 2)),
    go(id) { keep(); again(id); },
    next() { mark(c.id, 1); saveMe(); again(list[i + 1].id); },
    done() { const id = modern ? here().id : c.id; mark(id, 1); saveMe(); OS.toast('Chapter marked as read', 'success'); },
    bm() { keep(); const p = me.pos[b.id]; me.marks = [...(me.marks || []), { b: b.id, c: p.c, r: p.r, t: String(Date.now()) }]; saveMe(); again(p.c); },
    jump(t) { const m = me.marks.find((x) => x.t === t); mark(m.c, m.r); saveMe(); again(m.c); },
    unmark(t) { me.marks = me.marks.filter((x) => x.t !== t); saveMe(); again(c.id); }
  });
  root.querySelector('#bvSeek').onchange = (e) => {
    if (modern) root.scrollTop = (root.scrollHeight - root.clientHeight) * e.target.value / 100;
    else again(list[Math.min(list.length - 1, Math.floor(e.target.value / 100 * list.length))].id);
  };
  const target = root.querySelector(`[data-ch="${c.id}"]`), saved = me.pos?.[b.id];
  hydrate(root, b.id).then(() => {
  if (!target.isConnected) return;
  if (saved?.c === c.id && saved.r < .98) root.scrollTop = Math.max(0, target.offsetTop + target.offsetHeight * saved.r - innerHeight);
  else if (modern && i) root.scrollTop = target.offsetTop;
  let t;
  root.onscroll = () => { clearTimeout(t); t = setTimeout(() => { if (target.isConnected && !root.hidden) keep(); }, 800); };
  saveMe();
  });
  if (b.docs?.length && !list.length || b.imported) {
    const tabBtn = root.querySelector('.bv-nav [data-a="write"]');
    if (tabBtn) tabBtn.dataset.a = 'toWrite';
    root.querySelectorAll('[data-a="write"],[data-a="edit"],[data-a="all"],[data-doc],.bv-ch,.bv-empty,.bv-stats').forEach((el) => (el.closest('label') || el.closest('.bv-row:has(h3)') || el).remove());
    const read = root.querySelector('[data-a="read"]');
    read.disabled = false; read.dataset.a = 'readDoc'; read.dataset.id = id;
    read.textContent = me.pos?.[id] ? 'Continue Reading' : 'Start Reading';
  }
}

async function openVault() {
  if (!OS.auth.currentUser) return;
  root.hidden = false; view = 'library'; show('<p>Opening your library…</p>');
  try {
    me = (await getDoc(doc(db, 'vaultUser', uid()))).data() || {};
    unsub?.();
    let first = true;
    unsub = onSnapshot(books$(), (s) => {
      books = s.docs.map((d) => ({ id: d.id, ...d.data() })).map((b) => (b.docs && !/\s/.test(b.title) ? { ...b, title: b.title.replace(/obooko/gi, '').replace(/[-_]+/g, ' ').trim().replace(/\b[a-z]/g, (c) => c.toUpperCase()) } : b)).sort((a, z) => (z.updatedAt || 0) - (a.updatedAt || 0));
      // only repaint the library; never replace a screen someone is writing or reading on
      if (first || root.querySelector('#bvMain') && view !== 'activity') library();
      first = false;
    }, () => show('<p>Book Vault is private, or the new rules are not published yet.</p><button data-a="close">Back</button>'));
  } catch { show('<p>Could not open Book Vault. Check your connection and rules.</p><button data-a="close">Back</button>'); }
}
window.openBookVault = openVault;

// Downloaded books: split across several database documents
const part = (b, id, i) => doc(db, 'vaultBooks', b, 'media', `${id}_${i}`);
root.addEventListener('change', async (e) => {
  const input = e.target.closest('[data-doc]'), file = input?.files[0];
  if (!file) return;
  input.value = '';
  try {
    if (!/\.(pdf|epub|txt)$/i.test(file.name)) throw new Error('Choose a PDF, EPUB or TXT file');
    if (file.size > 8e6) throw new Error('That file is over 8 MB');
    OS.toast('Uploading. Keep this screen open.', 'success');
    const data = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
    let b = input.dataset.doc;
    if (!b) {
      const ref = doc(books$()); b = ref.id;
      await setDoc(ref, { title: file.name.replace(/\.\w+$/, ''), by: OS.name(), color: '#2f3d35', createdAt: Date.now(), updatedAt: Date.now(), archived: false, pub: [] });
    }
    const id = doc(collection(db, 'vaultBooks', b, 'media')).id, n = Math.ceil(data.length / 700000);
    for (let i = 0; i < n; i++) await setDoc(part(b, id, i), { src: data.slice(i * 700000, (i + 1) * 700000) });
    await updateDoc(doc(books$(), b), { docs: arrayUnion({ id, n, name: file.name }), updatedAt: Date.now() });
    log('Uploaded a document', file.name); OS.toast('Document saved', 'success');
    details(b);
  } catch (err) { console.error(err); OS.toast(err.message || 'Upload failed', 'error'); }
});
root.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-get]');
  if (!btn) return;
  try {
    const { b, f, n, name } = JSON.parse(btn.dataset.get);
    btn.disabled = true; btn.textContent = 'Preparing your file…';
    let data = '';
    for (let i = 0; i < n; i++) data += (await getDoc(part(b, f, i))).data().src;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await (await fetch(data)).blob()); a.download = name;
    a.className = 'bv-card'; a.textContent = `⬇ Tap to open ${name}`;
    btn.replaceWith(a);
  } catch { btn.disabled = false; btn.textContent = 'Could not load. Tap to try again.'; }
});
const picker = (b, label) => `<label class="bv-card">📄 ${label}<small> PDF, EPUB or TXT, up to 8 MB</small><input type="file" data-doc="${b}" accept=".pdf,.epub,.txt"></label>`;
OS.auth.onAuthStateChanged((u) => { if (!u) nav.close(); });
