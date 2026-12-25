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
const pct = (b) => { const p = b.pub || []; return p.length ? Math.round(100 * p.filter((c) => me.done?.[b.id]?.includes(c)).length / p.length) : 0; };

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
  new() { bookForm(); },
  open: (id) => details(id)
};
const log = (what, title) => addDoc(collection(db, 'vaultActivity'), { who: OS.name(), what, title, at: Date.now() }).catch(console.warn);
const ICON = { library: '📚', books: '📖', write: '✍️', activity: '🔔', archive: '🗄️' };
const bar = () => `<nav class="bv-nav">${Object.entries(ICON).map(([k, i]) => `<button data-a="${k}" class="${view === k ? 'on' : ''}"><span>${i}</span>${k[0].toUpperCase() + k.slice(1)}</button>`).join('')}</nav>`;
const head = (title, back = 'library', right = '<span></span>', id = '') => `<header class="bv-head"><button data-a="${back}" data-id="${id}" aria-label="Back">‹</button><h2>${esc(title)}</h2>${right}</header>`;
const art = (b, cls = '') => `<span class="bv-art ${cls}" style="${cover(b)}"><b>${esc(b.title)}</b></span>`;
const count = (b) => `${(b.pub || []).length} chapters`;
const row = (b, extra, a = 'open') => `<button class="bv-item" data-a="${a}" data-id="${b.id}" data-s="${esc(b.title + ' ' + (b.subtitle || ''))}">${art(b, 'sm')}<span><b>${esc(b.title)}</b><small>${extra}</small><progress max="100" value="${pct(b)}"></progress></span></button>`;

async function library() {
  if (!ICON[view] && view !== 'favs') view = 'library';
  const live = books.filter((b) => !b.archived), last = live.find((b) => b.id === me.last), top = live[0];
  const empty = '<p class="bv-empty">Nothing here yet.</p>';
  let body = '';
  if (view === 'library') body = !top ? empty : `<h3>Featured Book</h3><div class="bv-card bv-feat">${art(top)}<div><h2>${esc(top.title)}</h2><p>${esc(top.subtitle || top.description)}</p><small>${count(top)} · ${pct(top)}% · ${OS.fmt(new Date(top.updatedAt))}</small><button class="gold" data-a="open" data-id="${top.id}">Continue Reading</button></div></div>
    ${last ? `<h3>Continue Reading</h3>${row(last, `${pct(last)}% read`)}` : ''}<h3>My Bookshelf</h3><div class="bv-shelf">${live.map((b) => `<button data-a="open" data-id="${b.id}">${art(b)}<small>${esc(b.title)}${me.favs?.includes(b.id) ? ' ♥' : ''}</small></button>`).join('')}</div>`;
  if (view === 'books' || view === 'favs') body = `${picker('', 'Upload a downloaded book')}<div class="bv-row"><button data-a="books">All</button><button data-a="favs">♥ Favourites</button></div>${live.filter((b) => view === 'books' || me.favs?.includes(b.id)).map((b) => row(b, count(b))).join('') || empty}`;
  if (view === 'write') body = `<h3>Choose a book to write in</h3>${live.map((b) => row(b, count(b), 'writeIn')).join('') || empty}`;
  if (view === 'archive') body = books.filter((b) => b.archived).map((b) => `<div class="bv-card bv-row">${art(b, 'sm')}<b class="grow">${esc(b.title)}</b><button data-a="open" data-id="${b.id}">View</button><button data-a="restore" data-id="${b.id}">Restore</button></div>`).join('') || empty;
  const tab = view;
  if (view === 'activity') {
    const s = await getDocs(fsq(collection(db, 'vaultActivity'), orderBy('at', 'desc'), limit(40)));
    if (view !== tab) return;
    body = `<ol class="bv-time">${s.docs.map((d) => d.data()).map((x) => `<li><b>${esc(x.who)}</b><br>${esc(x.what)}<br>“${esc(x.title)}”<small>${new Date(x.at).toLocaleString()}</small></li>`).join('')}</ol>`;
  }
  show(`<header class="bv-head"><button data-a="close" aria-label="Back to Our Space">‹</button><h2>${view === 'library' ? 'BOOK VAULT' : view === 'favs' ? 'Favourites' : view[0].toUpperCase() + view.slice(1)}</h2><button data-a="new" aria-label="Create book">＋</button></header>
  ${view === 'library' ? '<p class="bv-sub">A library of everything we\'ve written.</p>' : ''}${/library|books/.test(view) ? '<input id="bvQ" type="search" placeholder="Search books" aria-label="Search books">' : ''}<main id="bvMain">${body}</main>${bar()}`, {
    books() { view = 'books'; library(); }, write() { view = 'write'; library(); }, activity() { view = 'activity'; library(); },
    writeIn: (id) => details(id, 'chapters'),
    async restore(id) { await updateDoc(doc(books$(), id), { archived: false }); log('Restored a book', books.find((b) => b.id === id)?.title); }
  });
  const q = root.querySelector('#bvQ');
  if (q) q.oninput = () => root.querySelectorAll('[data-s],.bv-shelf button').forEach((el) => { el.hidden = !(el.dataset.s || el.textContent).toLowerCase().includes(q.value.toLowerCase()); });
}

function bookForm(b) {
  const f = (k, label, tag = 'input') => `<label>${label}${tag === 'input' ? `<input id="f_${k}" value="${esc(b?.[k])}">` : `<textarea id="f_${k}" rows="3">${esc(b?.[k])}</textarea>`}</label>`;
  const save = async (draft) => {
    const data = { updatedAt: Date.now(), draft };
    root.querySelectorAll('[id^=f_]').forEach((i) => { data[i.id.slice(2)] = i.value.trim(); });
    if (!data.title) return OS.toast('Give your book a title', 'error');
    const pic = root.querySelector('#bvCover').files[0];
    if (pic) data.cover = await shrink(pic, 800);
    const ref = b ? doc(books$(), b.id) : doc(books$());
    setDoc(ref, b ? data : { ...data, by: OS.name(), createdAt: Date.now(), archived: false, pub: [] }, { merge: true }).catch(() => OS.toast('Book was not saved', 'error'));
    log(b ? (pic ? 'Changed book cover' : 'Edited a book') : 'Created a book', data.title);
    details(ref.id);
  };
  show(`${head(b ? 'Edit Book' : 'Create New Book', b ? 'open' : 'library', undefined, b?.id)}<label class="bv-drop">📷<br>Add Cover<input type="file" id="bvCover" accept="image/*" hidden></label>
  ${f('title', 'Book Title')}${f('subtitle', 'Subtitle (Optional)')}${f('description', 'Description', 'textarea')}${f('quote', 'Opening Quote (Optional)')}${f('dedication', 'Dedication (Optional)')}<label>Cover colour <input type="color" id="f_color" value="${esc(b?.color || '#5a2e1c')}"></label>
  <div class="bv-row two"><button data-a="draft">Save as Draft</button><button class="gold" data-a="ok">${b ? 'Save Book' : 'Create Book'}</button></div>`, { draft: () => save(true), ok: () => save(false) });
  root.querySelector('#bvCover').onchange = (e) => { if (e.target.files[0]) e.target.parentNode.style.background = `url(${URL.createObjectURL(e.target.files[0])}) center/cover`; };
}

async function details(id, page = 'info', tab = 'all') {
  flush = null;
  const snap = await getDoc(doc(books$(), id));
  if (!snap.exists()) return nav.library();
  const b = { id, ...snap.data() }, list = await chapters(id), pub = list.filter((c) => c.status === 'published');
  const move = async (cid, step) => {
    const i = list.findIndex((c) => c.id === cid), j = i + step;
    if (!list[j]) return;
    [list[i], list[j]] = [list[j], list[i]];
    await Promise.all(list.map((c, n) => updateDoc(doc(chs$(id), c.id), { order: n })));
    log('Reordered chapters', b.title); details(id, page, tab);
  };
  const item = (c) => `<div class="bv-card bv-ch"><i>${String(list.indexOf(c) + 1).padStart(2, '0')}</i><div><b>${esc(c.title || 'Untitled')}</b><small>${esc(c.openingQuote || c.subtitle)}</small><small>${esc(c.by)} · ${c.status}${c.updatedAt ? ' · ' + OS.fmt(new Date(c.updatedAt)) : ''}${me.done?.[id]?.includes(c.id) ? ' · ✓ read' : ''}</small></div>
    <details><summary aria-label="Chapter options">•••</summary>${[['ch', 'Edit'], ...(c.status === 'published' ? [['rd', 'Read']] : []), ['up', 'Move up'], ['down', 'Move down'], ['copy', 'Duplicate'], ['rm', 'Delete']].map(([a, l]) => `<button data-a="${a}" data-id="${c.id}">${l}</button>`).join('')}</details></div>`;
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
      if (!confirm('Permanently delete this book and every chapter? This cannot be undone.')) return;
      for (const sub of ['chapters', 'media']) for (const d of (await getDocs(collection(db, 'vaultBooks', id, sub))).docs) await deleteDoc(d.ref);
      await deleteDoc(doc(books$(), id)); nav.library();
    },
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
    const { id: _, ...data } = d;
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
  const theme = me.theme || 'parch', size = me.size || 18, c = list[i];
  const page = (x, n) => `<article class="bv-page bv-${theme}" data-ch="${x.id}" style="font-size:${size}px"><p style="text-align:center">CHAPTER ${n + 1}</p><h1>${esc(x.title)}</h1><h2>${esc(x.subtitle)}</h2><blockquote>${esc(x.openingQuote)}</blockquote>${clean(x.content)}<hr><p style="text-align:center"><i>${esc(x.closingQuote)}</i><br><small>${esc(x.by)} · ${x.publishedAt ? OS.fmt(new Date(x.publishedAt)) : ''}</small></p></article>`;
  me.last = b.id;
  const mark = (id, r) => {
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
  show(`<header class="bv-head"><button data-a="back" aria-label="Back">‹</button><h2>${esc(b.title)}</h2><span><button data-a="aa" aria-label="Reading settings">Aa</button><button data-a="toc" aria-label="Table of contents">☰</button></span></header>
  <div class="bv-card" id="bvAa" hidden><button data-a="mode">${modern ? 'Book mode' : 'Scroll mode'}</button><button data-a="small">A−</button><button data-a="big">A+</button><button data-a="theme">Theme</button><button data-a="bm">🔖 Bookmark</button></div>
  <div id="bvToc" class="bv-over" hidden><header class="bv-head"><span></span><h2>Table of Contents</h2><span></span></header>${list.map((x, n) => `<button class="bv-item" data-a="go" data-id="${x.id}"><i>${String(n + 1).padStart(2, '0')}</i><span><b>${esc(x.title)}</b><small>${esc(x.openingQuote || x.subtitle)}</small></span></button>`).join('')}${(me.marks || []).filter((m) => m.b === b.id).map((m) => `<div class="bv-row"><button class="grow" data-a="jump" data-id="${m.t}">🔖 ${esc(list.find((x) => x.id === m.c)?.title)} · ${Math.round(m.r * 100)}%</button><button data-a="unmark" data-id="${m.t}" aria-label="Remove bookmark">×</button></div>`).join('')}<button class="wide" data-a="toc">Close</button></div>
  ${modern ? `<progress max="100" value="${pct(b)}"></progress>${list.map(page).join('')}` : page(c, i)}
  <footer class="bv-nav">${!modern && i > 0 ? `<button data-a="go" data-id="${list[i - 1].id}">← Previous</button>` : ''}<span>${modern ? `${pct(b)}%` : `${i + 1} / ${list.length}`}</span>${!modern && list[i + 1] ? '<button data-a="next">Next →</button>' : '<button data-a="done">Finished ✓</button>'}</footer>`, {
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
  const target = root.querySelector(`[data-ch="${c.id}"]`), saved = me.pos?.[b.id];
  hydrate(root, b.id).then(() => {
  if (!target.isConnected) return;
  if (saved?.c === c.id && saved.r < .98) root.scrollTop = Math.max(0, target.offsetTop + target.offsetHeight * saved.r - innerHeight);
  else if (modern && i) root.scrollTop = target.offsetTop;
  let t;
  root.onscroll = () => { clearTimeout(t); t = setTimeout(() => { if (target.isConnected && !root.hidden) keep(); }, 800); };
  saveMe();
  });
}

async function openVault() {
  if (!OS.auth.currentUser) return;
  root.hidden = false; view = 'library'; show('<p>Opening your library…</p>');
  try {
    me = (await getDoc(doc(db, 'vaultUser', uid()))).data() || {};
    unsub?.();
    let first = true;
    unsub = onSnapshot(books$(), (s) => {
      books = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, z) => (z.updatedAt || 0) - (a.updatedAt || 0));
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
