import { firebaseConfigured, observeAuth, read, patch } from './firebase.js';

const ADMIN_EMAIL = 'admin@mahakesher2nekuda0.com';
const $ = selector => document.querySelector(selector);
const isAdmin = user => user?.email?.toLowerCase() === ADMIN_EMAIL;
const dateText = value => { const date = new Date(value); return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat('he-IL', { dateStyle: 'short', timeStyle: 'short' }).format(date); };
const escapeHtml = value => String(value ?? '').replace(/[&<>'"]/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', "'":'&#39;', '"':'&quot;' }[char]));

async function markRead(id) { try { await patch(`feedback/${id}`, { read: true, readAt: new Date().toISOString() }); await loadFeedback(); } catch { alert('לא הצלחנו לסמן את המשוב כנקרא.'); } }
async function loadFeedback() {
  const target = $('#feedback-library'); const count = $('#feedback-count'); if (!target || !firebaseConfigured) return;
  target.replaceChildren();
  try {
    const entries = Object.entries((await read('feedback')) || {}).map(([id, item]) => ({ id, ...item })).sort((a, b) => String(b.submittedAt || '').localeCompare(String(a.submittedAt || '')));
    const unread = entries.filter(item => !item.read).length;
    count.textContent = unread ? `${unread} חדשים` : 'אין חדשים';
    if (!entries.length) { target.innerHTML = '<p class="empty">עדיין לא התקבל משוב.</p>'; return; }
    entries.forEach(item => {
      const card = document.createElement('article'); card.className = 'puzzle-item feedback-item';
      const name = item.playerName?.trim() || 'אורח/ת';
      const outcome = item.solved ? 'נפתרה' : 'נחשף פתרון';
      card.innerHTML = `<div><h3>${escapeHtml(name)}${item.read ? '' : ' <span class="feedback-new">חדש</span>'}</h3><p>חידה ${escapeHtml(item.puzzleNumber)} · ${escapeHtml(item.puzzleTitle)} · ${outcome} · ${escapeHtml(dateText(item.submittedAt))}</p><p class="feedback-message">${escapeHtml(item.message)}</p></div>`;
      if (!item.read) { const button = document.createElement('button'); button.className = 'secondary'; button.type = 'button'; button.textContent = 'סימון כנקרא'; button.addEventListener('click', () => markRead(item.id)); card.append(button); }
      target.append(card);
    });
  } catch { target.innerHTML = '<p class="empty">לא ניתן לטעון משובים. בדקו את כללי Firebase.</p>'; }
}

function showSolveOrders(group) {
  const existing = $('#solve-orders-dialog');
  if (existing) existing.remove();
  const dialog = document.createElement('dialog');
  dialog.id = 'solve-orders-dialog';
  dialog.setAttribute('aria-labelledby', 'solve-orders-heading');
  dialog.style.cssText = 'width:min(92vw,680px);max-height:85vh;overflow:auto;border:1px solid #d8d6cf;border-radius:10px;padding:24px;box-shadow:0 18px 60px #0005;text-align:right;direction:rtl';
  const heading = document.createElement('h2');
  heading.id = 'solve-orders-heading';
  heading.textContent = `סדר פתרון · ${group.number ? `חידה ${group.number}` : group.title}`;
  dialog.append(heading);
  const successes = group.entries.filter(item => item.solved);
  if (!successes.length) {
    const empty = document.createElement('p');
    empty.textContent = 'עדיין אין ניסיונות מוצלחים.';
    dialog.append(empty);
  }
  successes.forEach(item => {
    const row = document.createElement('div');
    row.style.cssText = 'border:1px solid #d8d6cf;border-radius:7px;padding:12px;margin:10px 0;overflow-wrap:anywhere';
    const name = document.createElement('strong');
    name.textContent = `${item.playerKind === 'named' && item.playerName?.trim() ? item.playerName.trim() : 'אורח/ת'} · ${Number(item.mistakes || 0)} טעויות`;
    const order = document.createElement('p');
    order.style.margin = '8px 0 0';
    order.textContent = Array.isArray(item.categoryOrder) && item.categoryOrder.length === 4 ? item.categoryOrder.join(' ← ') : 'סדר הקטגוריות לא נשמר בניסיון הזה.';
    row.append(name, order);
    dialog.append(row);
  });
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'secondary';
  close.textContent = 'סגירה';
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  dialog.append(close);
  document.body.append(dialog);
  dialog.showModal();
}

async function loadResults() {
  const target = $('#results-library');
  if (!target || !firebaseConfigured) return;
  target.replaceChildren();
  try {
    const puzzleById = (await read('puzzles')) || {};
    const groups = await Promise.all(Object.entries(puzzleById).map(async ([puzzleId, puzzle]) => {
      const results = await read(`stats/${puzzleId}`);
      const entries = Object.values(results || {})
        .filter(item => item?.finished)
        .sort((a, b) => String(b.finishedAt || '').localeCompare(String(a.finishedAt || '')));
      return { puzzleId, number: Number(puzzle.number || 0), title: puzzle.title || 'חידה ללא כותרת', entries };
    }));
    const visibleGroups = groups.filter(group => group.entries.length).sort((a, b) => b.number - a.number || b.puzzleId.localeCompare(a.puzzleId));
    if (!visibleGroups.length) { target.innerHTML = '<p class="empty">עדיין אין תוצאות שמורות.</p>'; return; }
    visibleGroups.forEach(group => {
      const card = document.createElement('article'); card.className = 'puzzle-item results-puzzle';
      const heading = document.createElement('h3'); heading.textContent = `${group.number ? `חידה ${group.number} · ` : ''}${group.title}`; card.append(heading);
      const successes = group.entries.filter(item => item.solved);
      const playerKeys = new Set();
      let unidentified = 0;
      group.entries.forEach(item => {
        if (item.playerKind === 'named' && item.playerName?.trim()) playerKeys.add(`name:${item.playerName.trim().toLocaleLowerCase('he')}`);
        else if (item.guestPuzzleId) playerKeys.add(`guest:${item.guestPuzzleId}`);
        else unidentified += 1;
      });
      const summary = document.createElement('p'); summary.className = 'result-summary'; summary.textContent = `${group.entries.length} ניסיונות שהסתיימו · ${successes.length} הצליחו · ${playerKeys.size} שחקנים מזוהים בקירוב${unidentified ? ` · ${unidentified} ניסיונות ישנים ללא זיהוי שחקן` : ''}`; card.append(summary);
      const breakdown = document.createElement('p'); breakdown.className = 'result-summary'; breakdown.textContent = 'הצלחות לפי טעויות: ' + [0, 1, 2, 3, 4].map(count => `${count}: ${successes.filter(item => Number(item.mistakes) === count).length}`).join(' · '); card.append(breakdown);
      const ordersButton = document.createElement('button'); ordersButton.type = 'button'; ordersButton.className = 'secondary'; ordersButton.textContent = 'סדר פתרון הרביעיות'; ordersButton.addEventListener('click', () => showSolveOrders(group)); card.append(ordersButton);
      const attempts = document.createElement('div'); attempts.className = 'result-attempts';
      group.entries.filter(item => item.playerKind === 'named' && item.playerName?.trim()).forEach(item => {
        const row = document.createElement('div'); row.className = `result-item ${item.solved ? 'solved' : 'failed'}`;
        const name = document.createElement('p'); name.className = 'result-name'; name.textContent = item.playerName.trim(); row.append(name);
        const outcome = document.createElement('p'); outcome.className = `result-result ${item.solved ? 'solved' : 'failed'}`; outcome.textContent = `${Number(item.mistakes || 0)} טעויות`; row.append(outcome);
        attempts.append(row);
      });
      card.append(attempts);
      target.append(card);
    });
  } catch {
    target.innerHTML = '<p class="empty">לא ניתן לטעון תוצאות. בדקו את כללי Firebase.</p>';
  }
}

$('#refresh-feedback')?.addEventListener('click', loadFeedback);
$('#refresh-results')?.addEventListener('click', loadResults);
if (firebaseConfigured) observeAuth(user => { if (isAdmin(user)) { void loadFeedback(); void loadResults(); } });
