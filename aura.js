/* Aura AI, phase 1: interface only. No data is read, saved or sent. */
const G = [
['Diary & Capture', [
['🎙️','Voice-to-Diary Dictation','Turns speech into a diary draft you confirm before saving.','Your dictated words will appear here…'],
['🖌️','Quick Polish & Style','Tidies grammar while keeping your voice and slang.','Paste a note to polish…'],
['😊','Mood & Tag Suggestions','Suggests moods, tags, activity icons and photo pairings.','Describe the moment…'],
['🔤','Multilingual & Slang','Translates or preserves bilingual notes, nicknames and inside jokes.','Write in any language…']]],
['Story Book & Co-authoring', [
['📕','Chapter Draft Generation','Drafts Story Book chapters for you to review.','What should this chapter cover?'],
['✒️','Titles & Prompts','Suggests chapter titles and gentle journaling prompts.','What is the chapter about?'],
['🔗','Thread & Callback Memory','Connects recurring places, jokes and ongoing stories.','Which story or joke?'],
['🖼️','Media & Keepsake Curation','Groups media by event, drafts captions and plans layouts.','Which event?']]],
['Context, Search & Recall', [
['🔍','Memory & Milestone Search','Answers questions about memories and tracks countdowns.','When did we take that trip?'],
['📅','Recaps & On This Day','Gathers past memories and weekly or monthly highlights.','Recap which week or month?'],
['🧭','Context & Continuity','Links old entries to current projects and milestones.','Which project or timeline?'],
['💬','Chat Thread Summaries','Opt-in summaries of missed chat, with draft replies.','Chat access is off',1]]],
['Boundaries, System & Wellbeing', [
['🔒','Privacy & Guardrails','No raw keys, no auto-sharing, and every save needs your approval.','Ask about your privacy…'],
['☑️','Shared Rituals & Check-ins','Light prompts such as “one high, one low” and date ideas.','What kind of evening?'],
['💗','Gentle Wellbeing & Pacing','Low-effort options for quiet times, with no nagging.','How is today going?'],
['🗃️','Archive & Export','Organizes chapters, printable backups, duplicates and gaps.','What should be organized?']]]];

const make = (id, cls, html) => {
  const el = document.createElement('div');
  el.id = id; el.className = cls; el.setAttribute('aria-hidden', 'true'); el.innerHTML = html;
  document.body.appendChild(el);
  return el;
};
const show = (el, on) => { el.classList.toggle('active', on); el.setAttribute('aria-hidden', String(!on)); };
const head = (id, title) => `<header class="au-top"><button type="button" class="au-back" id="${id}" aria-label="Back">‹</button><b>${title}</b></header>`;

function initAura(tries = 0) {
  if (document.getElementById('dkAura') || document.getElementById('auraPage')) return;
  if (!document.getElementById('dkFr') || !window.OSDock) {
    if (tries < 40) return setTimeout(() => initAura(tries + 1), 250);
    console.error('Aura: dock or OSDock missing. Check chat.js.');
    window.OS?.toast?.('Aura AI could not load. Please reload.', 'error');
    return;
  }
  let n = 0;
  const page = make('auraPage', 'au', head('auClose', 'Aura') + `<div class="au-body"><div class="au-orb">Aura</div><p class="au-note">Preview · AI not connected yet</p>${
    G.map(([name, items], g) => `<h3>${name}</h3><div class="au-grid">${items.map((c, i) =>
      `<button type="button" class="au-card" data-g="${g}" data-i="${i}"><small>${String(++n).padStart(2, '0')}</small><span>${c[0]}</span><b>${c[1]}</b></button>`).join('')}</div>`).join('')
  }<p class="au-foot">Opt-in only · Nothing publishes without your approval</p></div>`);
  const talk = make('auraTalk', 'au au-talk', head('auTalkClose', '<span id="auName"></span>') +
    '<div class="au-body"><div class="au-msg" id="auDesc"></div><div class="au-msg" id="auState"></div></div>' +
    '<div class="au-comp"><textarea id="auInput" rows="1" aria-label="Message Aura"></textarea><button type="button" disabled aria-label="Send (not connected yet)">➤</button></div>');
  const $ = (id) => document.getElementById(id);

  const tile = document.createElement('button');
  tile.type = 'button'; tile.id = 'dkAura'; tile.setAttribute('aria-label', 'Aura AI');
  tile.innerHTML = '<svg viewBox="0 0 48 48" aria-hidden="true"><defs><radialGradient id="auG"><stop offset="0" stop-color="#8a6330"/><stop offset=".7" stop-color="#6d4b2f" stop-opacity=".85"/><stop offset="1" stop-color="#ffe3a6"/></radialGradient></defs><circle cx="24" cy="24" r="17" fill="url(#auG)"/><g fill="none" stroke="#ffe3a6" stroke-width=".9"><ellipse cx="24" cy="24" rx="23" ry="9" transform="rotate(28 24 24)"/><ellipse cx="24" cy="24" rx="23" ry="9" transform="rotate(-28 24 24)"/></g><g fill="#fff6dc"><circle cx="8" cy="13" r="1.4"/><circle cx="41" cy="33" r="1.4"/><circle cx="31" cy="6" r="1"/></g><g fill="#fff6dc" text-anchor="middle" font-weight="700"><text x="24" y="24" font-size="11">Aura</text><text x="24" y="33" font-size="8">AI</text></g></svg><span class="dk-lab">Aura AI</span>';
  const friends = document.getElementById('dkFr');
  friends?.before(tile);

  const closeTalk = () => show(talk, false);
  const close = () => {
    if (!page.classList.contains('active')) return;
    closeTalk(); show(page, false);
    if (tile.classList.contains('on')) window.OSDock('dkHome');
    if (!$('chatApp')?.classList.contains('active') && !$('frPage')?.classList.contains('active') && !$('postPage')?.classList.contains('active')) document.documentElement.style.overflow = '';
  };
  tile.onclick = () => {
    if (page.classList.contains('active')) return closeTalk();
    $('dkHome').click(); // closes Friends / Post first
    show(page, true); window.OSDock('dkAura'); document.documentElement.style.overflow = 'hidden';
  };
  ['dkHome', 'dkFr', 'dkPost'].forEach((id) => $(id)?.addEventListener('click', close));
  // a notification can open another screen underneath Aura, so step aside
  ['chatApp', 'memNotes', 'todoBottomSheet', 'storyBottomSheet'].forEach((id) => {
    const el = $(id);
    if (el) new MutationObserver(() => { if (el.classList.contains('active')) close(); }).observe(el, { attributes: true, attributeFilter: ['class'] });
  });
  $('auClose').onclick = close;
  $('auTalkClose').onclick = closeTalk;
  page.onclick = (e) => {
    const b = e.target.closest('.au-card'); if (!b) return;
    const [, name, desc, hint, locked] = G[b.dataset.g][1][b.dataset.i];
    $('auName').textContent = name;
    $('auDesc').textContent = desc;
    $('auState').textContent = locked
      ? 'Off. Your chats are end-to-end encrypted, and Aura cannot read them.'
      : 'Aura is not connected yet, so it cannot reply. Nothing you type is saved or sent.';
    const t = $('auInput'); t.value = ''; t.placeholder = hint; t.disabled = !!locked;
    show(talk, true);
  };
  window.OSBack?.add(page, close);
  window.OSBack?.add(talk, closeTalk);
}
initAura();
