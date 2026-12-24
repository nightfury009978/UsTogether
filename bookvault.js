import { collection, doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc, onSnapshot, runTransaction, serverTimestamp, arrayUnion, arrayRemove } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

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
const bar = `<nav class="bv-nav"><button data-a="library">Library</button><button data-a="favs">Favourites</button><button data-a="archive">Archive</button></nav>`;
const card = (b) => `<button class="bv-cover" data-a="open" data-id="${b.id}" style="${cover(b)}"><h3>${esc(b.title)}</h3><small>${esc(b.subtitle)}<br>${(b.pub || []).length} chapters · ${pct(b)}%${me.favs?.includes(b.id) ? ' · ♥' : ''}</small></button>`;

function library() {
  view = view === 'favs' || view === 'archive' ? view : 'library';
  const list = books.filter((b) => !!b.archived === (view === 'archive') && (view !== 'favs' || me.favs?.includes(b.id)));
  const last = view === 'library' && books.find((b) => b.id === me.last && !b.archived);
  show(`<div class="bv-row"><button data-a="close" aria-label="Back">←</button><h2>${view === 'archive' ? 'Archive' : view === 'favs' ? 'Favourites' : 'Book Vault'}</h2><button class="gold" data-a="new">+ Book</button></div>
  <p>A library of everything we've written.</p>
  <input id="bvQ" type="search" placeholder="Search books" aria-label="Search books" value="${esc(query)}">
  ${last ? `<button class="bv-card gold" data-a="open" data-id="${last.id}">Continue reading: ${esc(last.title)} · ${pct(last)}%</button>` : ''}
  <div class="bv-grid">${list.map(card).join('') || '<p>No books here yet.</p>'}</div>${bar}`);
  const q = root.querySelector('#bvQ');
  const filter = () => {
    query = q.value;
    root.querySelectorAll('.bv-cover').forEach((el) => { el.hidden = !el.textContent.toLowerCase().includes(query.toLowerCase()); });
  };
  q.oninput = filter; filter();
}

function bookForm(b) {
  const f = (k, label) => `<input id="f_${k}" placeholder="${label}" aria-label="${label}" value="${esc(b?.[k])}">`;
  show(`<h2>${b ? 'Edit book' : 'Create New Book'}</h2>${f('title', 'Book title')}${f('subtitle', 'Subtitle (optional)')}${f('description', 'Description')}${f('quote', 'Opening quote (optional)')}${f('dedication', 'Dedication (optional)')}
  <label>Cover colour <input type="color" id="f_color" value="${esc(b?.color || '#5a2e1c')}"></label>
  <label>Cover photo (optional) <input type="file" id="bvCover" accept="image/*"></label>
  <div class="bv-row"><button data-a="${b ? 'open' : 'library'}" data-id="${b?.id}">Cancel</button><button class="gold" data-a="ok">Save book</button></div>`, {
    async ok() {
      const data = { updatedAt: Date.now() };
      root.querySelectorAll('[id^=f_]').forEach((i) => { data[i.id.slice(2)] = i.value.trim(); });
      if (!data.title) return OS.toast('Give your book a title', 'error');
      const pic = root.querySelector('#bvCover').files[0];
      if (pic) data.cover = await shrink(pic, 800);
      const ref = b ? doc(books$(), b.id) : doc(books$());
      setDoc(ref, b ? data : { ...data, by: OS.name(), createdAt: Date.now(), archived: false, pub: [] }, { merge: true }).catch(() => OS.toast('Book was not saved', 'error'));
      details(ref.id);
    }
  });
}

async function details(id) {
  flush = null;
  const snap = await getDoc(doc(books$(), id));
  if (!snap.exists()) return nav.library();
  const b = { id, ...snap.data() }, list = await chapters(id);
  const pub = list.filter((c) => c.status === 'published');
  const move = async (cid, step) => {
    const i = list.findIndex((c) => c.id === cid), j = i + step;
    if (!list[j]) return;
    [list[i], list[j]] = [list[j], list[i]];
    await Promise.all(list.map((c, n) => updateDoc(doc(chs$(id), c.id), { order: n })));
    details(id);
  };
  show(`<div class="bv-row"><button data-a="library">← Library</button></div>
  <div class="bv-card" style="${cover(b)}"><h1>${esc(b.title)}</h1><p>${esc(b.subtitle)}</p><p>${esc(b.description)}</p><p><i>${esc(b.quote)}</i></p><p>${esc(b.dedication)}</p>
  <small>By ${esc([...new Set([b.by, ...list.map((c) => c.by)])].join(' & '))} · ${pub.length} published · ${pct(b)}% read · updated ${OS.fmt(new Date(b.updatedAt))}</small></div>
  <div class="bv-row">${pub.length ? '<button class="gold" data-a="read">Read</button>' : ''}<button data-a="write">Write chapter</button><button data-a="edit">Edit book</button><button data-a="fav">${me.favs?.includes(id) ? '♥ Favourited' : '♡ Favourite'}</button><button data-a="arch">${b.archived ? 'Restore' : 'Archive'}</button>${b.archived ? '<button data-a="del">Delete forever</button>' : ''}</div>
  ${list.map((c, n) => `<div class="bv-card"><h3>${n + 1}. ${esc(c.title || 'Untitled')}</h3><small>${esc(c.by)} · ${c.status}${c.editedBy ? ' · edited by ' + esc(c.editedBy) : ''}${me.done?.[id]?.includes(c.id) ? ' · ✓ read' : ''}</small>
  <div class="bv-row"><button data-a="ch" data-id="${c.id}">Edit</button>${c.status === 'published' ? `<button data-a="rd" data-id="${c.id}">Read</button>` : ''}<button data-a="up" data-id="${c.id}" aria-label="Move up">↑</button><button data-a="down" data-id="${c.id}" aria-label="Move down">↓</button><button data-a="copy" data-id="${c.id}">Duplicate</button><button data-a="rm" data-id="${c.id}">Delete</button></div></div>`).join('') || '<p>No chapters yet. Write the first one.</p>'}${bar}`, {
    edit: () => bookForm(b),
    write: () => editor(b, { title: '', content: '', status: 'draft', order: Date.now(), version: 0, by: OS.name() }),
    ch: (c) => editor(b, list.find((x) => x.id === c)),
    read: () => reader(b, pub, me.pos?.[id]?.c),
    rd: (c) => reader(b, pub, c),
    fav() { const s = new Set(me.favs); s.has(id) ? s.delete(id) : s.add(id); me.favs = [...s]; saveMe(); details(id); },
    async arch() { await updateDoc(doc(books$(), id), { archived: !b.archived }); nav.library(); },
    async del() {
      if (!confirm('Permanently delete this book and every chapter? This cannot be undone.')) return;
      for (const c of list) await deleteDoc(doc(chs$(id), c.id));
      for (const m of (await getDocs(collection(db, 'vaultBooks', id, 'media'))).docs) await deleteDoc(m.ref);
      await deleteDoc(doc(books$(), id)); nav.library();
    },
    up: (c) => move(c, -1), down: (c) => move(c, 1),
    async copy(c) { const { id: _, ...d } = list.find((x) => x.id === c); await addDoc(chs$(id), { ...d, title: d.title + ' (copy)', status: 'draft', order: Date.now(), version: 1 }); details(id); },
    async rm(c) { if (!confirm('Delete this chapter?')) return; await deleteDoc(doc(chs$(id), c)); await updateDoc(doc(books$(), id), { pub: arrayRemove(c) }); details(id); }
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
  show(`<div class="bv-row"><button data-a="back">← Back</button><h2>Chapter</h2><small id="bvS" role="status">${dirty ? 'Unsaved changes' : 'Ready'}</small></div>
  ${fields.map((k) => `<input id="e_${k}" placeholder="${k.replace('Q', ' q')}" aria-label="${k}" value="${esc(d[k])}">`).join('')}
  <div class="bv-row">${[['bold', '<b>B</b>'], ['italic', '<i>I</i>'], ['underline', '<u>U</u>'], ['formatBlock:h2', 'H'], ['insertUnorderedList', '• List'], ['insertOrderedList', '1. List'], ['formatBlock:blockquote', '❝'], ['insertHorizontalRule', '―'], ['justifyCenter', 'Centre'], ['justifyLeft', 'Left'], ['undo', '↶'], ['redo', '↷']].map(([k, l]) => `<button data-cmd="${k}" aria-label="${k}">${l}</button>`).join('')}</div>
  <div class="bv-row"><button id="bvPic" type="button">📷 Add photos</button><input type="file" id="bvFiles" accept="image/*" multiple hidden></div>
  <div class="bv-ed" contenteditable="true" role="textbox" aria-multiline="true" aria-label="Chapter text">${clean(d.content)}</div>
  <div class="bv-row"><button data-a="save">${c.status === 'published' ? 'Save changes' : 'Save draft'}</button>${c.status === 'published' ? '' : '<button class="gold" data-a="publish">Publish</button>'}</div>`, {
    back: () => { flush = null; details(b.id); },
    save: () => push(),
    async publish() { if (await push('published')) { flush = null; details(b.id); } }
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
  show(`<div class="bv-row"><button data-a="back">← Book</button><button data-a="mode">${modern ? 'Book mode' : 'Scroll mode'}</button><button data-a="small" aria-label="Smaller text">A−</button><button data-a="big" aria-label="Larger text">A+</button><button data-a="theme">Theme</button><button data-a="bm">🔖 Bookmark</button></div>
  <details class="bv-card"><summary>Contents and bookmarks</summary>${list.map((x, n) => `<div class="bv-row"><button data-a="go" data-id="${x.id}">${n + 1}. ${esc(x.title)}</button></div>`).join('')}${(me.marks || []).filter((m) => m.b === b.id).map((m) => `<div class="bv-row"><button data-a="jump" data-id="${m.t}">🔖 ${esc(list.find((x) => x.id === m.c)?.title)} · ${Math.round(m.r * 100)}%</button><button data-a="unmark" data-id="${m.t}" aria-label="Remove bookmark">×</button></div>`).join('')}</details>
  ${modern ? list.map(page).join('') : page(c, i)}
  <div class="bv-row">${!modern && i > 0 ? `<button data-a="go" data-id="${list[i - 1].id}">← Previous</button>` : ''}<span>${modern ? '' : `${i + 1} / ${list.length}`}</span>${!modern && list[i + 1] ? '<button class="gold" data-a="next">Next →</button>' : '<button data-a="done">Finished ✓</button>'}</div>`, {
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
  document.getElementById('menuDrawer')?.classList.remove('active');
  document.getElementById('menuOverlay')?.classList.remove('active');
  root.hidden = false; view = 'library'; show('<p>Opening your library…</p>');
  try {
    me = (await getDoc(doc(db, 'vaultUser', uid()))).data() || {};
    unsub?.();
    let first = true;
    unsub = onSnapshot(books$(), (s) => {
      books = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, z) => (z.updatedAt || 0) - (a.updatedAt || 0));
      // only repaint the library; never replace a screen someone is writing or reading on
      if (first || root.querySelector('#bvQ')) library();
      first = false;
    }, () => show('<p>Book Vault is private, or the new rules are not published yet.</p><button data-a="close">Back</button>'));
  } catch { show('<p>Could not open Book Vault. Check your connection and rules.</p><button data-a="close">Back</button>'); }
}
document.getElementById('bookVaultBtn')?.addEventListener('click', openVault);
OS.auth.onAuthStateChanged((u) => { if (!u) nav.close(); });
