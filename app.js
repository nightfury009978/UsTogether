// Register service worker (PWA)
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () =>
    navigator.serviceWorker
      .register('./sw.js')
      .then(() => navigator.serviceWorker.ready)
      .then(async (reg) => {
        try {
          if ('periodicSync' in reg && (await navigator.permissions.query({ name: 'periodic-background-sync' })).state === 'granted') {
            await reg.periodicSync.register('os-refresh', { minInterval: 12 * 60 * 60 * 1000 });
          }
        } catch {}
        window.addEventListener('offline', () => {
          try { reg.sync && reg.sync.register('os-sync'); } catch {}
        });
      })
      .catch(() => {})
  );

  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data && e.data.type === 'os-sync') window.dispatchEvent(new Event('online'));
  });

  if (navigator.serviceWorker.controller) {
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloaded) return;
      reloaded = true;
      const typing = () => {
        const el = document.activeElement;
        return !!el && /^(INPUT|TEXTAREA)$/.test(el.tagName) && !!el.value;
      };
      if (!typing()) location.reload();
      else document.addEventListener('visibilitychange', () => { if (document.hidden) location.reload(); }, { once: true });
    });
  }
}

const splashDone = true;
let authKnown = false;

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import {
  getAuth,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signOut,
  deleteUser
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import {
  initializeFirestore,
  persistentLocalCache,
  collection,
  addDoc,
  onSnapshot,
  query,
  orderBy,
  serverTimestamp,
  deleteDoc,
  doc,
  updateDoc,
  getDocs,
  where,
  setDoc
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyBndZhDQVGVmrAgzwizheVErOfMz8nukYQ",
  authDomain: "ustogether-14936.firebaseapp.com",
  projectId: "ustogether-14936",
  storageBucket: "ustogether-14936.firebasestorage.app",
  messagingSenderId: "685510249495",
  appId: "1:685510249495:web:3efd43596ca0cb621a6052"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = initializeFirestore(app, { localCache: persistentLocalCache() });

// ---------- Toast Notification Helper ----------
const toastContainer = document.getElementById('toastContainer');
function toast(message, type = 'info') {
  if (!toastContainer) { console.log(message); return; }
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  toastContainer.appendChild(el);
  setTimeout(() => el.remove(), 3000);
}

// ---------- Safety + speed helpers ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const debounce = (f, ms = 200) => {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => f(...a), ms); };
};
const tsToDate = (ts) => {
  if (!ts) return new Date();
  if (typeof ts.toDate === 'function') return ts.toDate();
  if (typeof ts.seconds === 'number') return new Date(ts.seconds * 1000);
  return new Date();
};
const tsSecs = (ts) => {
  if (!ts) return 0;
  if (typeof ts.seconds === 'number') return ts.seconds;
  if (typeof ts.toMillis === 'function') return ts.toMillis() / 1000;
  return 0;
};

// ---------- Shine-name helper ----------
function shineName(name) {
  return `<span class="shine-name">${esc(name)}</span>${window.OSBadges ? window.OSBadges.html(name) : ''}`;
}
window.addEventListener('badges-updated', () => {
  try {
    if (currentUser && currentUserLabel) currentUserLabel.innerHTML = shineName(getCleanUsername(currentUser));
  } catch {}
  window.dispatchEvent(new Event('memories-updated'));
});

// ---------- Date helpers ----------
function pad2(n) { return String(n).padStart(2, '0'); }
function formatDMY(dateObj) {
  return `${pad2(dateObj.getDate())}/${pad2(dateObj.getMonth() + 1)}/${dateObj.getFullYear()}`;
}
function formatTimeHM(dateObj) {
  return dateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}
function getTodayDateKey() {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

const BADGES = [
  ['💖', 'Love'], ['🥰', 'Adore'], ['😘', 'Kisses'], ['🌹', 'Romance'], ['💌', 'Love Note'], ['🧸', 'Cuddles'],
  ['🤗', 'Hugs'], ['💍', 'Forever'], ['🏡', 'Home'], ['🌙', 'Dreamy'], ['✨', 'Magic'], ['🌸', 'Blossom'],
  ['🦋', 'Butterflies'], ['🌈', 'Joyful'], ['🎀', 'Sweetie'], ['🍓', 'Sweet'], ['🍫', 'Chocolate'], ['☕', 'Cozy'],
  ['🍰', 'Treat'], ['🎶', 'Melody'], ['📸', 'Snapshot'], ['🌅', 'Sunset'], ['🎁', 'Surprise'], ['😂', 'Giggles'],
  ['🙈', 'Shy'], ['🥺', 'Missing You'], ['😴', 'Sleepy'], ['🔥', 'Passion'], ['🍀', 'Lucky'], ['🎂', 'Celebrate'],
  ['⭐', 'Star'], ['🌻', 'Sunshine'], ['🐾', 'Cutie'], ['🕊️', 'Peace']
];

// DOM Elements
const authOverlay = document.getElementById('authOverlay');
const authTitle = document.getElementById('authTitle');
const authSub = document.getElementById('authSub');
const authEmail = document.getElementById('authEmail');
const authPassword = document.getElementById('authPassword');
const authSubmitBtn = document.getElementById('authSubmitBtn');
const authToggleBtn = document.getElementById('authToggleBtn');
const authToggleWrap = document.getElementById('authToggleWrap');
const currentUserLabel = document.getElementById('currentUserLabel');
const hamburgerBtn = document.getElementById('hamburgerBtn');
const menuDrawer = document.getElementById('menuDrawer');
const menuOverlay = document.getElementById('menuOverlay');
const closeDrawerBtn = document.getElementById('closeDrawerBtn');
const logoutBtn = document.getElementById('logoutBtn');
const permDeleteSubBtn = document.getElementById('permDeleteSubBtn');
const todoInput = document.getElementById('todoInput');
const todoPriority = document.getElementById('todoPriority');
const todoDueDate = document.getElementById('todoDueDate');
const todoSearchInput = document.getElementById('todoSearchInput');
const addTodoBtn = document.getElementById('addTodoBtn');
const todoList = document.getElementById('todoList');
const clearCompletedBtn = document.getElementById('clearCompletedBtn');
const todoProgressFill = document.getElementById('todoProgressFill');
const todoProgressText = document.getElementById('todoProgressText');
const deleteModal = document.getElementById('deleteConfirmModal');
const timerBadge = document.getElementById('deleteTimerBadge');
const confirmBtn = document.getElementById('confirmDeleteBtn');
const cancelBtn = document.getElementById('cancelDeleteBtn');
const memoryInput = document.getElementById('memoryInput');
const saveBtn = document.getElementById('saveBtn');
const moodTriggerBtn = document.getElementById('moodTriggerBtn');
const moodTriggerEmoji = document.getElementById('moodTriggerEmoji');
const moodTriggerName = document.getElementById('moodTriggerName');
const moodPickerOverlay = document.getElementById('moodPickerOverlay');
const moodPickerPopup = document.getElementById('moodPickerPopup');
const moodOptionsContainer = document.getElementById('moodOptionsContainer');
const memoryRevealOverlay = document.getElementById('memoryRevealOverlay');
const memoryRevealBubble = document.getElementById('memoryRevealBubble');
const memoryRevealMood = document.getElementById('memoryRevealMood');
const memoryRevealBadge = document.getElementById('memoryRevealBadge');
const memoryRevealText = document.getElementById('memoryRevealText');
const memoryRevealMeta = document.getElementById('memoryRevealMeta');
const todoModalOverlay = document.getElementById('todoModalOverlay');
const todoBottomSheet = document.getElementById('todoBottomSheet');
const closeTodoSheetBtn = document.getElementById('closeTodoSheetBtn');
const openTodoHistoryBtn = document.getElementById('openTodoHistoryBtn');
const todoHistoryModalOverlay = document.getElementById('todoHistoryModalOverlay');
const todoHistoryBottomSheet = document.getElementById('todoHistoryBottomSheet');
const closeTodoHistorySheetBtn = document.getElementById('closeTodoHistorySheetBtn');
const todoHistoryList = document.getElementById('todoHistoryList');
const mainPageReminder = document.getElementById('mainPageReminder');
const openTodoFromBanner = document.getElementById('openTodoFromBanner');
const storyModalOverlay = document.getElementById('storyModalOverlay');
const storyBottomSheet = document.getElementById('storyBottomSheet');
const closeStorySheetBtn = document.getElementById('closeStorySheetBtn');
const storyTitleInput = document.getElementById('storyTitleInput');
const storyTextInput = document.getElementById('storyTextInput');
const publishStoryBtn = document.getElementById('publishStoryBtn');
const storiesFeed = document.getElementById('storiesFeed');

let isSignUpMode = false;
let selectedMood = '💖';
let selectedBadge = 'Love';
let currentUser = null;
let deleteTimerInterval = null;
let allMemories = [];
let revealAutoCloseTimer = null;
let started = false;
let unsubHist = null;

function getCleanUsername(user) {
  if (!user || !user.email) return "User";
  const raw = user.email.split('@')[0];
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

// ============================================================
// MOOD PICKER POPUP
// ============================================================
function renderMoodOptions() {
  if (!moodOptionsContainer) return;
  moodOptionsContainer.innerHTML = '';
  BADGES.forEach(([emoji, name], i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `mood-btn ${i === 0 ? 'active' : ''}`;
    btn.setAttribute('data-mood', emoji);
    btn.setAttribute('data-name', name);
    btn.innerHTML = `<span class="bd-ring">${emoji}</span><span class="bd-name">${name}</span>`;
    moodOptionsContainer.appendChild(btn);
  });
}
function openMoodPicker() {
  moodPickerOverlay?.classList.add('active');
  moodPickerPopup?.classList.add('active');
}
function closeMoodPicker() {
  moodPickerOverlay?.classList.remove('active');
  moodPickerPopup?.classList.remove('active');
}
moodTriggerBtn?.addEventListener('click', openMoodPicker);
moodPickerOverlay?.addEventListener('click', closeMoodPicker);
function setupMoodPickers() {
  const moodBtns = document.querySelectorAll('.mood-btn');
  moodBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      moodBtns.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      selectedMood = btn.getAttribute('data-mood');
      selectedBadge = btn.getAttribute('data-name') || '';
      if (moodTriggerEmoji) moodTriggerEmoji.textContent = selectedMood;
      if (moodTriggerName) moodTriggerName.textContent = selectedBadge;
      closeMoodPicker();
    });
  });
}

// ============================================================
// MEMORY REVEAL OVERLAY
// ============================================================
function showMemoryReveal({ mood, badge, text, author, dateStr }, mode) {
  if (!memoryRevealOverlay) return;
  clearTimeout(revealAutoCloseTimer);
  if (memoryRevealMood) memoryRevealMood.textContent = mood || '💖';
  if (memoryRevealBadge) {
    memoryRevealBadge.textContent = badge || '';
    memoryRevealBadge.style.display = badge ? '' : 'none';
  }
  if (memoryRevealText) memoryRevealText.textContent = text || '';
  if (memoryRevealMeta) memoryRevealMeta.innerHTML = `${shineName(author || 'User')} · ${esc(dateStr || '')}`;
  memoryRevealOverlay.classList.remove('posting');
  if (memoryRevealBubble) void memoryRevealBubble.offsetWidth;
  if (mode === 'post') {
    memoryRevealOverlay.classList.add('posting', 'active');
    revealAutoCloseTimer = setTimeout(closeMemoryReveal, 2100);
  } else {
    memoryRevealOverlay.classList.add('active');
  }
}
function closeMemoryReveal() {
  clearTimeout(revealAutoCloseTimer);
  memoryRevealOverlay?.classList.remove('active', 'posting');
}
memoryRevealOverlay?.addEventListener('click', closeMemoryReveal);

// ============================================================
// MEMORIES
// ============================================================
function loadMemories() {
  const q = query(collection(db, "memories"), orderBy("createdAt", "desc"));
  onSnapshot(q, (snapshot) => {
    allMemories = snapshot.docs.map((docSnap) => ({ id: docSnap.id, data: docSnap.data() }));
    window.dispatchEvent(new Event('memories-updated'));
  }, (err) => console.warn('memories listener', err));
}

saveBtn?.addEventListener('click', async () => {
  const text = memoryInput?.value.trim() || '';
  if (!text) return toast("Write a memory first.", "error");
  if (!currentUser) return;
  const displayName = getCleanUsername(currentUser);
  try {
    await addDoc(collection(db, "memories"), {
      text,
      mood: selectedMood,
      badge: selectedBadge,
      author: displayName,
      photo: window.OS?.photo?.() || '',
      pinned: false,
      createdAt: serverTimestamp()
    });
    showMemoryReveal({ mood: selectedMood, badge: selectedBadge, text, author: displayName, dateStr: formatDMY(new Date()) }, 'post');
    memoryInput.value = '';
    window.OS?.clearPhoto?.();
  } catch (err) {
    console.error("Error saving memory:", err);
    toast("Couldn't save memory. Try again.", "error");
  }
});

// ============================================================
// TO-DO LIST
// ============================================================
let allTodos = [];

async function checkAndResetDailyTodos() {
  const todayKey = getTodayDateKey();
  try {
    const snapshot = await getDocs(collection(db, "todos"));
    for (const docSnap of snapshot.docs) {
      const data = docSnap.data();
      if (!data.dateKey || data.dateKey === todayKey) continue;
      try {
        if (!data.historyLogged) {
          await setDoc(doc(db, "todo_history", "t_" + docSnap.id), {
            task: data.task,
            completed: !!data.completed,
            status: data.completed ? 'done' : 'unconfirmed',
            priority: data.priority || 'medium',
            dueDate: data.dueDate || '',
            createdBy: data.createdBy,
            createdAt: data.createdAt || serverTimestamp(),
            completedAt: data.completedAt || null,
            dateKey: data.dateKey,
            archivedAt: serverTimestamp()
          }, { merge: true });
        }
        await deleteDoc(doc(db, "todos", docSnap.id));
      } catch (e) {
        console.warn('todo rollover', e);
      }
    }
  } catch (e) {
    console.warn('todo rollover scan', e);
  }
}

let resetKey = null;
const rollover = () => {
  const k = getTodayDateKey();
  if (resetKey === null) { resetKey = k; return; }
  if (k !== resetKey) { resetKey = k; checkAndResetDailyTodos(); }
};
rollover();
setInterval(rollover, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) rollover(); });

todoInput?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); addTodoBtn?.click(); }
});

addTodoBtn?.addEventListener('click', async () => {
  const text = todoInput.value.trim();
  if (!text) return toast("Write a task first.", "error");
  if (!currentUser) return;
  try {
    await addDoc(collection(db, "todos"), {
      task: text,
      completed: false,
      priority: todoPriority?.value || 'medium',
      dueDate: todoDueDate?.value || '',
      historyLogged: false,
      createdBy: getCleanUsername(currentUser),
      createdAt: serverTimestamp(),
      dateKey: getTodayDateKey()
    });
    todoInput.value = '';
    toast("Task added ✅", "success");
    setTimeout(() => {
      const sc = document.querySelector('#todoBottomSheet .td-scroll');
      if (sc) sc.scrollTop = sc.scrollHeight;
    }, 350);
  } catch (e) {
    console.error("Error adding todo:", e);
    toast("Couldn't add task. Try again.", "error");
  }
});

function buildTaskCard(docId, data) {
  const card = document.createElement('div');
  card.className = `td-item ${data.completed ? 'completed' : ''}`;
  const when = data.createdAt ? formatTimeHM(tsToDate(data.createdAt)) : 'Just now';
  const done = data.completed && data.completedAt ? ` · Done ${formatTimeHM(tsToDate(data.completedAt))}` : '';
  card.innerHTML = `
    <label class="td-chk"><input type="checkbox" ${data.completed ? 'checked' : ''} id="check-${esc(docId)}"><i></i></label>
    <div class="td-body"><span class="todo-text" id="text-${esc(docId)}">${esc(data.task)}</span><small>${esc(data.createdBy || 'User')} · ${when}${done}</small></div>
    <button type="button" class="todo-icon-btn" id="edit-todo-${esc(docId)}" title="Edit" aria-label="Edit">✎</button>
    <button type="button" class="todo-icon-btn" id="del-todo-${esc(docId)}" title="Delete" aria-label="Delete">&times;</button>`;

  card.querySelector(`#check-${CSS.escape(docId)}`)?.addEventListener('change', async (e) => {
    const isNowCompleted = e.target.checked;
    const updates = { completed: isNowCompleted };
    card.classList.toggle('completed', isNowCompleted);
    if (isNowCompleted) {
      updates.completedAt = serverTimestamp();
      if (!data.historyLogged) {
        try {
          await setDoc(doc(db, "todo_history", "t_" + docId), {
            task: data.task,
            completed: true,
            status: 'done',
            priority: data.priority || 'medium',
            dueDate: data.dueDate || '',
            createdBy: data.createdBy,
            createdAt: data.createdAt || serverTimestamp(),
            completedAt: serverTimestamp(),
            dateKey: data.dateKey || getTodayDateKey(),
            archivedAt: serverTimestamp()
          }, { merge: true });
          updates.historyLogged = true;
        } catch (err) { console.error("Error logging to history:", err); }
      }
    }
    await updateDoc(doc(db, "todos", docId), updates);
  });

  card.querySelector(`#del-todo-${CSS.escape(docId)}`)?.addEventListener('click', async () => {
    await deleteDoc(doc(db, "todos", docId));
    toast("Task deleted", "info");
  });

  card.querySelector(`#edit-todo-${CSS.escape(docId)}`)?.addEventListener('click', () => {
    const textSpan = card.querySelector(`#text-${CSS.escape(docId)}`);
    if (!textSpan) return;
    const currentText = textSpan.textContent;
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'todo-text-input';
    input.value = currentText;
    textSpan.replaceWith(input);
    input.focus();
    input.select();
    let committed = false;
    const commit = async () => {
      if (committed) return;
      committed = true;
      const newText = input.value.trim();
      if (newText && newText !== currentText) await updateDoc(doc(db, "todos", docId), { task: newText });
      else renderTodoList();
    };
    input.addEventListener('blur', commit);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); input.blur(); } });
  });

  return card;
}

function updateTodoDate() {
  const d = new Date();
  const a = document.getElementById('tdDay');
  const b = document.getElementById('tdDate');
  if (a) a.textContent = d.toLocaleDateString([], { weekday: 'long' });
  if (b) b.textContent = d.toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' });
}
updateTodoDate();
setInterval(updateTodoDate, 30000);

function renderTodoList() {
  if (!todoList) return;
  const searchTerm = (todoSearchInput?.value || '').trim().toLowerCase();
  const visible = allTodos.filter(({ data }) => !searchTerm || String(data.task || '').toLowerCase().includes(searchTerm));
  visible.sort((a, b) => (tsSecs(a.data.createdAt) || 9e15) - (tsSecs(b.data.createdAt) || 9e15));
  todoList.innerHTML = '';
  if (visible.length === 0) {
    todoList.innerHTML = `<div class="td-empty"><span>✨</span><b>Nothing here yet</b><i>Write your first task below and tap ✓</i></div>`;
  } else {
    const frag = document.createDocumentFragment();
    visible.forEach(({ id, data }) => frag.appendChild(buildTaskCard(id, data)));
    todoList.appendChild(frag);
  }
  const allCompleted = allTodos.filter((t) => t.data.completed).length;
  const totalCount = allTodos.length;
  const pct = totalCount === 0 ? 0 : Math.round((allCompleted / totalCount) * 100);
  if (todoProgressFill) todoProgressFill.style.width = `${pct}%`;
  if (todoProgressText) todoProgressText.textContent = `${allCompleted} of ${totalCount} done today`;
  renderReminders();
}

// ============================================================
// SWIPEABLE REMINDERS
// ============================================================
let unconfirmed = [];
let unconfOn = false;
let rmSig = '';
let rmRaf = 0;

function listenUnconfirmed() {
  if (unconfOn) return;
  unconfOn = true;
  onSnapshot(query(collection(db, "todo_history"), where("status", "==", "unconfirmed")), (snap) => {
    unconfirmed = snap.docs.map((d) => ({ id: d.id, data: d.data() }));
    renderReminders();
  }, (e) => console.warn('reminders', e));
}

async function markTodoDone(docId, data) {
  const updates = { completed: true, completedAt: serverTimestamp() };
  if (!data.historyLogged) {
    try {
      await setDoc(doc(db, "todo_history", "t_" + docId), {
        task: data.task,
        completed: true,
        status: 'done',
        priority: data.priority || 'medium',
        dueDate: data.dueDate || '',
        createdBy: data.createdBy,
        createdAt: data.createdAt || serverTimestamp(),
        completedAt: serverTimestamp(),
        dateKey: data.dateKey || getTodayDateKey(),
        archivedAt: serverTimestamp()
      }, { merge: true });
      updates.historyLogged = true;
    } catch (err) { console.error("Error logging to history:", err); }
  }
  await updateDoc(doc(db, "todos", docId), updates);
  toast("Marked as done ✅", "success");
}

async function markTodoMissed(docId, data) {
  await setDoc(doc(db, "todo_history", "t_" + docId), {
    task: data.task,
    completed: false,
    status: 'missed',
    priority: data.priority || 'medium',
    dueDate: data.dueDate || '',
    createdBy: data.createdBy,
    createdAt: data.createdAt || serverTimestamp(),
    completedAt: null,
    dateKey: data.dateKey || getTodayDateKey(),
    archivedAt: serverTimestamp()
  }, { merge: true });
  await deleteDoc(doc(db, "todos", docId));
  toast("Marked as not done", "info");
}

function rmSlideHtml(i) {
  const d = i.data;
  const hist = i.k === 'hist';
  const dt = d.createdAt ? formatDMY(tsToDate(d.createdAt)) : (d.dateKey || '');
  const meta = hist ? `From ${esc(dt)} · did you finish it?` : `${esc(d.createdBy || 'Us')} · ${esc(d.priority || 'medium')} priority`;
  return `<div class="rm-slide" data-k="${i.k}" data-id="${esc(i.id)}"><div class="rm-body"><span class="rm-ic">${hist ? '⏳' : '📌'}</span>` +
    `<div class="rm-tx"><b>${esc(d.task)}</b><i>${meta}</i></div></div>` +
    `<div class="rm-acts"><button type="button" class="rm-no" data-a="no" aria-label="Not done">✕</button><button type="button" class="rm-ok" data-a="ok" aria-label="Done">✓</button></div></div>`;
}

function rmMeta(n) {
  const track = document.getElementById('rmTrack');
  const cnt = document.getElementById('rmCount');
  const dots = document.getElementById('rmDots');
  if (!track || !cnt || !dots) return;
  const i = Math.min(n - 1, Math.max(0, Math.round(track.scrollLeft / Math.max(1, track.clientWidth))));
  cnt.textContent = n > 1 ? `${i + 1} / ${n}` : '';
  const shown = Math.min(n, 8);
  dots.innerHTML = n > 1
    ? Array.from({ length: shown }, (_, k) => `<i${k === Math.min(i, shown - 1) ? ' class="on"' : ''}></i>`).join('')
    : '';
}

function renderReminders() {
  const card = mainPageReminder;
  const track = document.getElementById('rmTrack');
  if (!card || !track) return;
  const items = [
    ...unconfirmed.slice().sort((a, b) => tsSecs(a.data.archivedAt) - tsSecs(b.data.archivedAt)).map((x) => ({ k: 'hist', ...x })),
    ...allTodos.filter((t) => !t.data.completed).map((x) => ({ k: 'todo', ...x }))
  ];
  document.getElementById('bnSlot')?.classList.toggle('empty', !items.length);
  card.classList.toggle('hidden', !items.length);
  if (!items.length) { track.innerHTML = ''; rmSig = ''; return; }
  const sig = items.map((i) => i.k + i.id + (i.data.task || '')).join('|');
  if (sig !== rmSig) {
    const idx = Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
    rmSig = sig;
    track.innerHTML = items.map(rmSlideHtml).join('');
    track.scrollLeft = Math.min(idx, items.length - 1) * track.clientWidth;
  }
  rmMeta(items.length);
}

document.getElementById('rmTrack')?.addEventListener('scroll', () => {
  cancelAnimationFrame(rmRaf);
  rmRaf = requestAnimationFrame(() => rmMeta(document.getElementById('rmTrack').children.length));
}, { passive: true });

document.getElementById('rmTrack')?.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-a]');
  if (!b) return;
  const slide = b.closest('.rm-slide');
  const k = slide.dataset.k;
  const id = slide.dataset.id;
  const ok = b.dataset.a === 'ok';
  slide.classList.add('out');
  navigator.vibrate?.(10);
  try {
    if (k === 'hist') {
      await updateDoc(doc(db, "todo_history", id), ok ? { completed: true, status: 'done', completedAt: serverTimestamp() } : { status: 'missed' });
      toast(ok ? "Marked as done ✅" : "Marked as not done", ok ? "success" : "info");
    } else {
      const t = allTodos.find((x) => x.id === id);
      if (!t) return;
      if (ok) await markTodoDone(id, t.data);
      else await markTodoMissed(id, t.data);
    }
  } catch (err) {
    console.error(err);
    slide.classList.remove('out');
    toast("Couldn't save. Try again.", "error");
  }
});

function listenTodoList() {
  if (!todoList) return;
  checkAndResetDailyTodos();
  const q = query(collection(db, "todos"), orderBy("createdAt", "desc"));
  onSnapshot(q, (snapshot) => {
    allTodos = snapshot.docs.map((docSnap) => ({ id: docSnap.id, data: docSnap.data() }));
    renderTodoList();
  }, (err) => console.warn('todos listener', err));
  listenUnconfirmed();
}

todoSearchInput?.addEventListener('input', debounce(renderTodoList));
clearCompletedBtn?.addEventListener('click', async () => {
  const q = query(collection(db, "todos"), where("completed", "==", true));
  const snapshot = await getDocs(q);
  if (snapshot.empty) return toast("No completed tasks to clear.", "info");
  await Promise.all(snapshot.docs.map((d) => deleteDoc(doc(db, "todos", d.id))));
  toast("Cleared completed tasks", "success");
});

const openTodoModal = () => {
  closeDrawer();
  updateTodoDate();
  todoBottomSheet?.classList.add('active');
  todoModalOverlay?.classList.add('active');
};
openTodoFromBanner?.addEventListener('click', openTodoModal);
const closeTodoSheet = () => {
  todoBottomSheet?.classList.remove('active');
  todoModalOverlay?.classList.remove('active');
};
closeTodoSheetBtn?.addEventListener('click', closeTodoSheet);
todoModalOverlay?.addEventListener('click', closeTodoSheet);

const openTodoHistoryModal = () => {
  closeDrawer();
  todoHistoryBottomSheet?.classList.add('active');
  todoHistoryModalOverlay?.classList.add('active');
  loadTodoHistory();
};
openTodoHistoryBtn?.addEventListener('click', openTodoHistoryModal);
const closeTodoHistorySheet = () => {
  todoHistoryBottomSheet?.classList.remove('active');
  todoHistoryModalOverlay?.classList.remove('active');
};
closeTodoHistorySheetBtn?.addEventListener('click', closeTodoHistorySheet);
todoHistoryModalOverlay?.addEventListener('click', closeTodoHistorySheet);

function loadTodoHistory() {
  if (!todoHistoryList) return;
  const q = query(collection(db, "todo_history"), orderBy("archivedAt", "desc"));
  unsubHist?.();
  unsubHist = onSnapshot(q, (snapshot) => {
    todoHistoryList.innerHTML = '';
    if (snapshot.empty) {
      todoHistoryList.innerHTML = `<div class="td-empty"><span>📜</span><b>No history yet</b><i>Finished and past tasks will live here</i></div>`;
      return;
    }
    const keyOf = (data) => {
      if (data.dateKey) return data.dateKey;
      const t = data.completedAt || data.createdAt;
      if (!t) return 'older';
      const d = tsToDate(t);
      return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
    };
    const groups = new Map();
    snapshot.docs.forEach((docSnap) => {
      const data = docSnap.data();
      const k = keyOf(data);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push({ id: docSnap.id, data });
    });
    const frag = document.createDocumentFragment();
    groups.forEach((rows, k) => {
      const sec = document.createElement('section');
      sec.className = 'th-day';
      let title = 'Earlier';
      if (k !== 'older') {
        const [y, m, d] = k.split('-').map(Number);
        title = new Date(y, m - 1, d).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
      }
      const done = rows.filter((r) => r.data.completed).length;
      sec.innerHTML = `<div class="th-head"><b>${esc(title)}</b><span>${done} of ${rows.length} done</span></div>`;
      rows.forEach(({ id, data }) => {
        const st = data.completed ? 'done' : (data.status === 'missed' ? 'missed' : 'wait');
        const t = data.completedAt || data.createdAt;
        const time = t ? formatTimeHM(tsToDate(t)) : '';
        const row = document.createElement('div');
        row.className = `th-item ${st}`;
        row.innerHTML = `<span class="th-ic">${st === 'done' ? '✓' : st === 'missed' ? '×' : '…'}</span><div class="th-body"><span class="th-text">${esc(data.task)}</span><small>${esc(data.createdBy || 'User')}${time ? ' · ' + (data.completed ? 'Done ' : '') + time : ''}</small></div>`;
        if (data.status === 'unconfirmed') {
          const acts = document.createElement('div');
          acts.className = 'th-acts';
          acts.innerHTML = '<button type="button" class="th-no" aria-label="Not done">×</button><button type="button" class="th-ok" aria-label="Done">✓</button>';
          acts.querySelector('.th-ok').onclick = () => updateDoc(doc(db, "todo_history", id), { completed: true, status: 'done', completedAt: serverTimestamp() });
          acts.querySelector('.th-no').onclick = () => updateDoc(doc(db, "todo_history", id), { status: 'missed' });
          row.appendChild(acts);
        }
        sec.appendChild(row);
      });
      frag.appendChild(sec);
    });
    todoHistoryList.appendChild(frag);
  }, (err) => console.warn('history listener', err));
}

// ============================================================
// STORY BOOK
// ============================================================
const openStoryModal = () => {
  closeDrawer();
  storyBottomSheet?.classList.add('active');
  storyModalOverlay?.classList.add('active');
};
const closeStorySheet = () => {
  storyBottomSheet?.classList.remove('active');
  storyModalOverlay?.classList.remove('active');
};
closeStorySheetBtn?.addEventListener('click', closeStorySheet);
storyModalOverlay?.addEventListener('click', closeStorySheet);

publishStoryBtn?.addEventListener('click', async () => {
  const title = storyTitleInput.value.trim();
  const text = storyTextInput.value.trim();
  if (!title || !text) return toast("Please write a title and story content!", "error");
  if (!currentUser) return;
  const displayName = getCleanUsername(currentUser);
  try {
    await addDoc(collection(db, "stories"), { title, text, author: displayName, createdAt: serverTimestamp() });
    storyTitleInput.value = '';
    storyTextInput.value = '';
    toast("Chapter added 📖", "success");
  } catch (err) {
    console.error("Error adding story chapter:", err);
    toast("Couldn't add chapter.", "error");
  }
});

function loadStories() {
  if (!storiesFeed) return;
  const q = query(collection(db, "stories"), orderBy("createdAt", "desc"));
  onSnapshot(q, (snapshot) => {
    storiesFeed.innerHTML = '';
    if (snapshot.empty) {
      storiesFeed.innerHTML = `<div class="empty-state"><span class="empty-emoji">📖</span>No chapters yet — write your first one above.</div>`;
      return;
    }
    snapshot.docs.forEach((docSnap) => {
      const data = docSnap.data();
      const accordion = document.createElement('div');
      accordion.className = 'story-accordion-card';
      const dateStr = data.createdAt ? formatDMY(tsToDate(data.createdAt)) : 'Recently';
      accordion.innerHTML = `
        <div class="story-accordion-header">
          <div>
            <div class="story-accordion-title glowing-story-title">${esc(data.title)}</div>
            <div class="story-by-sub">By: ${shineName(data.author)} • ${dateStr}</div>
          </div>
          <span class="chevron">&rsaquo;</span>
        </div>
        <div class="story-accordion-body">
          <div class="story-book-author-bar">
            <span>By: ${shineName(data.author)}</span>
            <button type="button" class="del-story-btn" style="background:none;border:none;cursor:pointer;font-size:1.1rem;" aria-label="Delete chapter">🗑️</button>
          </div>
          <p class="story-book-text">${esc(data.text)}</p>
        </div>`;
      accordion.querySelector('.story-accordion-header').addEventListener('click', () => accordion.classList.toggle('open'));
      accordion.querySelector('.del-story-btn')?.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (confirm("Are you sure you want to delete this story chapter?")) {
          await deleteDoc(doc(db, 'stories', docSnap.id));
        }
      });
      storiesFeed.appendChild(accordion);
    });
  }, (err) => console.warn('stories listener', err));
}

// ============================================================
// AUTH
// ============================================================
const isReturning = () => {
  try { return localStorage.getItem('os_member') === '1'; } catch { return false; }
};
function showAuthIfNeeded() {
  if (!splashDone || !authKnown || currentUser) return;
  if (authToggleWrap) authToggleWrap.style.display = isReturning() ? 'none' : '';
  authOverlay?.classList.add('active');
}
authToggleBtn?.addEventListener('click', () => {
  isSignUpMode = !isSignUpMode;
  if (isSignUpMode) {
    authTitle.textContent = "Create Account";
    authSub.textContent = "Create an account for our space";
    authSubmitBtn.textContent = "Sign Up ✨";
    authToggleBtn.textContent = "Login";
  } else {
    authTitle.textContent = "Welcome Back";
    authSub.textContent = "Enter details to unlock our space";
    authSubmitBtn.textContent = "Unlock Space ✨";
    authToggleBtn.textContent = "Sign Up";
  }
});
authSubmitBtn?.addEventListener('click', async () => {
  const inputVal = authEmail.value.trim().toLowerCase();
  const password = authPassword.value.trim();
  if (!inputVal || !password) return toast("Please enter both username and password.", "error");
  const email = inputVal.includes('@') ? inputVal : `${inputVal}@ourspace.com`;
  try {
    if (isSignUpMode) await createUserWithEmailAndPassword(auth, email, password);
    else await signInWithEmailAndPassword(auth, email, password);
  } catch (error) {
    toast(error.message, "error");
  }
});
onAuthStateChanged(auth, (user) => {
  authKnown = true;
  if (user) {
    currentUser = user;
    authOverlay?.classList.remove('active');
    try { localStorage.setItem('os_member', '1'); } catch {}
    const displayName = getCleanUsername(user);
    if (currentUserLabel) currentUserLabel.innerHTML = shineName(displayName);
    if (!started) {
      started = true;
      renderMoodOptions();
      setupMoodPickers();
      loadMemories();
      loadStories();
      listenTodoList();
    }
  } else {
    currentUser = null;
    showAuthIfNeeded();
  }
});

// ============================================================
// DRAWER / ACCOUNT
// ============================================================
hamburgerBtn?.addEventListener('click', () => {
  menuDrawer?.classList.add('active');
  menuOverlay?.classList.add('active');
});
const closeDrawer = () => {
  menuDrawer?.classList.remove('active');
  menuOverlay?.classList.remove('active');
};
closeDrawerBtn?.addEventListener('click', closeDrawer);
menuOverlay?.addEventListener('click', closeDrawer);

logoutBtn?.addEventListener('click', async () => {
  clearInterval(deleteTimerInterval);
  await signOut(auth);
  closeDrawer();
});

permDeleteSubBtn?.addEventListener('click', () => {
  closeDrawer();
  deleteModal?.classList.add('active');
  let timeLeft = 7;
  if (timerBadge) timerBadge.textContent = timeLeft;
  if (confirmBtn) {
    confirmBtn.disabled = true;
    confirmBtn.classList.remove('ready');
    confirmBtn.textContent = `Wait ${timeLeft}s...`;
  }
  clearInterval(deleteTimerInterval);
  deleteTimerInterval = setInterval(() => {
    timeLeft--;
    if (timerBadge) timerBadge.textContent = timeLeft;
    if (timeLeft > 0) {
      if (confirmBtn) confirmBtn.textContent = `Wait ${timeLeft}s...`;
    } else {
      clearInterval(deleteTimerInterval);
      if (timerBadge) timerBadge.textContent = '✓';
      if (confirmBtn) {
        confirmBtn.disabled = false;
        confirmBtn.classList.add('ready');
        confirmBtn.textContent = 'Continue & Delete Permanently';
      }
    }
  }, 1000);
});

cancelBtn?.addEventListener('click', () => {
  clearInterval(deleteTimerInterval);
  deleteModal?.classList.remove('active');
});

async function deleteMyData(uid) {
  const { getDocs, where, doc } = await import("https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js");
  const all = async (...q) => (await getDocs(query(...q))).docs;
  const wipe = async (refs) => { for (const r of refs) await deleteDoc(r); };
  const partners = new Set();

  for (const d of await all(collection(db, 'chats'), where('members', 'array-contains', uid))) {
    d.data().members.forEach((m) => m !== uid && partners.add(m));
    // only what this person sent; the friend's own messages stay
    for (const sub of ['blobs', 'messages']) {
      await wipe((await all(collection(db, 'chats', d.id, sub), where('from', '==', uid))).map((x) => x.ref));
    }
  }
  for (const [mine, other] of [['from', 'to'], ['to', 'from']]) {
    for (const d of await all(collection(db, 'chatRequests'), where(mine, '==', uid))) {
      partners.add(d.data()[other]);
      await deleteDoc(d.ref);
    }
  }
  await wipe([...partners].map((p) => doc(db, 'chatProfiles', `${uid}_${p}`)));
  await wipe((await all(collection(db, 'usernames'), where('uid', '==', uid))).map((x) => x.ref));
  await wipe(['vaultUser', 'badges', 'chatPrivate', 'chatPresence', 'chatUsers'].map((c) => doc(db, c, uid)));
}

confirmBtn?.addEventListener('click', async () => {
  if (confirmBtn.disabled || !auth.currentUser) return;
  const user = auth.currentUser;
  // Firebase only deletes a login after a recent sign-in, so check before wiping anything
  if (Date.now() - Date.parse(user.metadata.lastSignInTime) > 4 * 60 * 1000) {
    toast("Please log out, log back in, then delete within 4 minutes.", "error");
    return;
  }
  confirmBtn.disabled = true;
  confirmBtn.textContent = 'Deleting your data...';
  try {
    await deleteMyData(user.uid);
    await deleteUser(user);
    toast("Account permanently deleted.", "success");
    deleteModal?.classList.remove('active');
  } catch (err) {
    console.error(err);
    toast("Could not delete everything. Check your internet and try again.", "error");
    confirmBtn.disabled = false;
    confirmBtn.textContent = 'Try again';
  }
});

// ============================================================
// Bridge for features.js (leave this at the very bottom)
// ============================================================
window.OS = {
  db,
  auth,
  toast,
  name: () => getCleanUsername(currentUser),
  memories: () => allMemories,
  todos: () => allTodos,
  reveal: showMemoryReveal,
  fmt: formatDMY,
  today: getTodayDateKey,
  openTodo: openTodoModal,
  openStory: openStoryModal,
  openTodoHistory: openTodoHistoryModal
};


