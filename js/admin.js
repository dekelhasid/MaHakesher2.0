import { firebaseConfigured, firebaseAuth, ensureSignedIn, observeAuth, signOutUser, read, write, patch, erase } from './firebase.js';
import { signInWithEmailAndPassword } from 'https://www.gstatic.com/firebasejs/10.12.4/firebase-auth.js';
import { COLORS, CURRENT_PUZZLE, validatePuzzle } from './puzzle.js';

const ADMIN_EMAIL = 'admin@mahakesher2nekuda0.com';
const DEVELOPMENT_MODE = false;
const $ = selector => document.querySelector(selector);
let editingId = null;
let currentGameId = null;
let library = {};
let initialized = false;

function defaultPuzzle() { return { title: '', hint: { words: ['', ''] }, groups: COLORS.map(color => ({ title: '', color, words: ['', '', '', ''] })) }; }
function escapeHtml(value) { return String(value || '').replace(/[&<>'"]/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', "'":'&#39;', '"':'&quot;' }[char])); }
function status(text, urgent = false) { const target = $('#draft-state'); target.textContent = text; target.style.background = urgent ? '#f8dfdf' : ''; target.style.color = urgent ? '#8d3030' : ''; }
function firebaseFailure(error) { const detail = String(error?.code || error?.message || 'unknown'); if (detail.includes('PERMISSION_DENIED') || detail.includes('permission-denied')) return 'Firebase דחה את הכתיבה. בדקו שהכללים פורסמו ושנכנסתם עם חשבון המנהל.'; if (detail.includes('not-signed-in')) return 'לא נמצאה התחברות מנהל פעילה. התנתקו והתחברו שוב.'; return `Firebase לא שמר את השינוי: ${detail}`; }
function isCurrentPuzzle() { return Boolean(editingId && editingId === currentGameId); }
function updatePrimaryAction() {}

function renderPuzzleHint(puzzle) { let area = $('#puzzle-hint-fields'); if (!area) { area = document.createElement('div'); area.id = 'puzzle-hint-fields'; area.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:16px'; const label = (text, id) => { const node = document.createElement('label'); node.className = 'wide-label'; node.textContent = text; const input = document.createElement('input'); input.id = id; input.maxLength = 40; input.setAttribute('list', 'puzzle-word-options'); input.placeholder = 'הקלידו מילה מהחידה'; node.append(input); return node; }; const options = document.createElement('datalist'); options.id = 'puzzle-word-options'; area.append(label('מילת רמז 1', 'puzzle-hint-word-1'), label('מילת רמז 2', 'puzzle-hint-word-2'), options); $('#puzzle-title-input').closest('label').after(area); } const options = $('#puzzle-word-options'); options.replaceChildren(); (puzzle.groups || []).flatMap(group => group.words || []).filter(Boolean).forEach(word => { const option = document.createElement('option'); option.value = word; options.append(option); }); const words = puzzle.hint?.words || ['', '']; $('#puzzle-hint-word-1').value = words[0] || ''; $('#puzzle-hint-word-2').value = words[1] || ''; }
function renderEditor(puzzle = defaultPuzzle(), message) { $('#puzzle-title-input').value = puzzle.title || ''; renderPuzzleHint(puzzle); const container = $('#groups-editor'); container.replaceChildren(); COLORS.forEach((color, index) => { const group = puzzle.groups?.[index] || { title: '', color, words: ['', '', '', ''] }; const node = $('#group-template').content.cloneNode(true); const card = node.querySelector('.group-card'); const colorInput = node.querySelector('.group-color'); card.style.setProperty('--accent', group.color || color); node.querySelector('.group-number').textContent = index + 1; colorInput.value = group.color || color; colorInput.addEventListener('input', () => card.style.setProperty('--accent', colorInput.value)); node.querySelector('.group-title').value = group.title || ''; const obsolete = node.querySelector('.group-hint') || node.querySelector('.group-description'); if (obsolete) obsolete.closest('label').remove(); const words = node.querySelector('.word-inputs'); for (let wordIndex = 0; wordIndex < 4; wordIndex += 1) { const label = document.createElement('label'); label.textContent = `מילה ${wordIndex + 1}`; const input = document.createElement('input'); input.className = 'group-word'; input.maxLength = 40; input.value = group.words?.[wordIndex] || ''; label.append(input); words.append(label); } container.append(node); }); $('#editor-heading').textContent = isCurrentPuzzle() ? 'תיקון החידה הנוכחית' : editingId ? `עריכת חידה ${editingId}` : 'חידה חדשה'; updatePrimaryAction(); status(message || (isCurrentPuzzle() ? 'החידה הנוכחית נטענה לעריכה' : editingId ? 'חידה שנבחרה לעריכה' : 'טיוטה חדשה')); }
function readEditor() { const puzzle = { title: $('#puzzle-title-input').value.trim(), hint: { words: [$('#puzzle-hint-word-1').value.trim(), $('#puzzle-hint-word-2').value.trim()] }, groups: [...document.querySelectorAll('.group-card')].map(card => ({ title: card.querySelector('.group-title').value.trim(), color: card.querySelector('.group-color').value, words: [...card.querySelectorAll('.group-word')].map(input => input.value.trim()) })) }; if (editingId) puzzle.id = editingId; return puzzle; }
function newId() { return `${new Date().toISOString().slice(0, 10)}-${Math.random().toString(36).slice(2, 7)}`; }
function hasPuzzleNumber(puzzle) { return Number.isInteger(Number(puzzle?.number)) && Number(puzzle.number) > 0; }
function nextPuzzleNumber() { return Math.max(0, ...Object.values(library).map(puzzle => hasPuzzleNumber(puzzle) ? Number(puzzle.number) : 0)) + 1; }
function timestamp(value) { const parsed = Date.parse(value || ''); return Number.isFinite(parsed) ? parsed : 0; }
function puzzleTimestamp(puzzle) { return timestamp(puzzle?.updatedAt || puzzle?.publishedAt || puzzle?.createdAt); }

async function saveDraft() { const puzzle = readEditor(); puzzle.updatedAt = new Date().toISOString(); try { if (!firebaseAuth()?.currentUser) throw new Error('not-signed-in'); await write('games/draft', puzzle); status('הטיוטה נשמרה ב־Firebase'); } catch (error) { console.error(error); status(firebaseFailure(error), true); } }
async function publish(mode) {
  const puzzle = readEditor();
  const error = validatePuzzle(puzzle);
  if (error) return status(error, true);
  const updating = mode === 'update';
  if (!confirm(updating ? 'לעדכן את החידה הנוכחית בתוכן שמופיע כעת בעורך?' : 'לפרסם את התוכן שבעורך כחידה חדשה ולהעביר את החידה הנוכחית לארכיון?')) return;
  try {
    if (!firebaseAuth()?.currentUser) throw new Error('not-signed-in');
    const [freshLibrary, previousId] = await Promise.all([read('puzzles'), read('games/currentGameId')]);
    library = freshLibrary || {};
    if (updating && !previousId) return status('אין חידה נוכחית לעדכון. אפשר לפרסם חידה חדשה.', true);
    const existing = updating ? library[previousId] : null;
    if (updating && !existing) return status('לא ניתן למצוא את החידה הנוכחית לעדכון.', true);
    const id = updating ? previousId : newId();
    const now = new Date().toISOString();
    const number = updating && hasPuzzleNumber(existing) ? Number(existing.number) : nextPuzzleNumber();
    const published = { ...(existing || {}), ...puzzle, id, number, status: 'published', createdAt: existing?.createdAt || now, updatedAt: now, publishedAt: updating ? (existing.publishedAt || now) : now };
    await write(`puzzles/${id}`, published);
    if (!updating && previousId) await patch(`puzzles/${previousId}`, { status: 'archived', archivedAt: now });
    if (!updating) await write('games/currentGameId', id);
    currentGameId = id;
    editingId = id;
    await loadLibrary();
    renderEditor(published, updating ? 'החידה הנוכחית עודכנה.' : `חידה ${number} פורסמה והיא החידה הנוכחית.`);
  } catch (error) { console.error(error); status(firebaseFailure(error), true); }
}

function itemButton(label, className, handler) { const button = document.createElement('button'); button.className = className; button.type = 'button'; button.textContent = label; button.addEventListener('click', handler); return button; }
function renderLibrary() { const container = $('#puzzle-library'); container.replaceChildren(); const entries = Object.values(library).sort((a, b) => Number(b.number || 0) - Number(a.number || 0)); if (!entries.length) { container.innerHTML = '<p class="empty">עדיין לא פורסמו חידות.</p>'; return; } entries.forEach(puzzle => { const item = document.createElement('article'); item.className = 'puzzle-item'; const info = document.createElement('div'); info.innerHTML = `<h3>${escapeHtml(puzzle.title)}</h3><p>חידה ${puzzle.number || 'ללא מספר'} · ${puzzle.id === currentGameId ? 'נוכחית' : 'בארכיון'}</p>`; const actions = document.createElement('div'); actions.className = 'puzzle-item-actions'; actions.append(itemButton('עריכה', 'secondary', () => { editingId = puzzle.id; renderEditor(puzzle); window.scrollTo({ top: 0, behavior: 'smooth' }); })); actions.append(itemButton('פרסום', 'primary', () => republish(puzzle.id))); actions.append(itemButton('שכפול', 'secondary', () => { editingId = null; renderEditor({ ...puzzle, title: `${puzzle.title} — עותק`, groups: puzzle.groups.map(group => ({ ...group, words: [...group.words] })) }); window.scrollTo({ top: 0, behavior: 'smooth' }); })); actions.append(itemButton('מחיקה', 'danger', () => destroy(puzzle.id, puzzle.title))); item.append(info, actions); container.append(item); }); }
async function republish(id) { if (!confirm('להפוך חידה זו לחידה הנוכחית?')) return; try { const previousId = currentGameId || await read('games/currentGameId'); const now = new Date().toISOString(); if (previousId && previousId !== id) await patch(`puzzles/${previousId}`, { status: 'archived', archivedAt: now }); await patch(`puzzles/${id}`, { status: 'published', updatedAt: now }); await write('games/currentGameId', id); currentGameId = id; await loadLibrary(); editingId = id; renderEditor(library[id], 'החידה נבחרה כחידה הנוכחית.'); } catch { alert('הפרסום נכשל.'); } }
async function destroy(id, title) { if (!confirm(`למחוק לצמיתות את „${title}”?`)) return; try { await erase(`puzzles/${id}`); if (currentGameId === id) { await write('games/currentGameId', null); currentGameId = null; } if (editingId === id) { editingId = null; renderEditor(); } await loadLibrary(); } catch { alert('המחיקה נכשלה.'); } }
async function loadPlayers() { const target = $('#players-library'); target.replaceChildren(); try { const players = Object.values((await read('players')) || {}).sort((a, b) => (b.streak || 0) - (a.streak || 0)); if (!players.length) { target.innerHTML = '<p class="empty">עדיין אין שחקנים שמורים.</p>'; return; } players.forEach(player => { const games = Object.values(player.games || {}); const item = document.createElement('article'); item.className = 'puzzle-item'; item.innerHTML = `<div><h3>${escapeHtml(player.name)}</h3><p>${games.length} חידות · רצף נוכחי: ${player.streak || 0}</p></div>`; target.append(item); }); } catch { target.innerHTML = '<p class="empty">לא ניתן לטעון שחקנים.</p>'; } }
async function normalizeLibrary() { currentGameId = await read('games/currentGameId'); const entries = Object.values(library); for (const puzzle of entries) { if (!hasPuzzleNumber(puzzle)) { const number = nextPuzzleNumber(); await patch(`puzzles/${puzzle.id}`, { number }); puzzle.number = number; } } }
async function loadLibrary() { try { library = (await read('puzzles')) || {}; await normalizeLibrary(); renderLibrary(); await loadPlayers(); } catch { $('#puzzle-library').innerHTML = '<p class="empty">לא ניתן לטעון חידות.</p>'; } }
async function loadMostRecentEditor() { await loadLibrary(); const draft = await read('games/draft'); const current = currentGameId ? library[currentGameId] : null; if (draft && timestamp(draft.updatedAt) > puzzleTimestamp(current)) { editingId = draft.id && library[draft.id] ? draft.id : null; renderEditor(draft, 'הטיוטה האחרונה נטענה לעריכה.'); return; } if (current) { editingId = current.id; renderEditor(current, 'החידה הנוכחית נטענה לעריכה.'); return; } editingId = null; renderEditor(CURRENT_PUZZLE, 'טיוטה חדשה'); }

function isAdmin(user) { return DEVELOPMENT_MODE || user?.email?.toLowerCase() === ADMIN_EMAIL; }
function ensureAuthDialog() { const close = $('#auth-dialog .dialog-close'); close?.addEventListener('click', () => $('#auth-dialog').close()); }
function bind() { ensureAuthDialog(); $('#auth-button').addEventListener('click', async () => { if ($('#auth-button').dataset.signedin === 'true') await signOutUser(); else { $('#auth-error').textContent = ''; $('#auth-dialog').showModal(); } }); $('#email-auth-form').addEventListener('submit', async event => { event.preventDefault(); $('#auth-error').textContent = ''; try { await signInWithEmailAndPassword(firebaseAuth(), ADMIN_EMAIL, $('#admin-pin').value); $('#auth-dialog').close(); } catch { $('#auth-error').textContent = 'לא ניתן להתחבר כרגע. נסו שוב.'; } }); $('#save-draft').addEventListener('click', saveDraft); $('#publish-puzzle').addEventListener('click', () => publish('new')); $('#update-current-puzzle').addEventListener('click', () => publish('update')); $('#new-puzzle').addEventListener('click', () => { editingId = null; renderEditor(); }); $('#refresh-library').addEventListener('click', loadLibrary); }
async function init() { bind(); if (!firebaseConfigured) return; await ensureSignedIn(); observeAuth(async user => { const allowed = isAdmin(user); $('#admin-content').hidden = !allowed; $('#access-notice').hidden = allowed; $('#auth-button').dataset.signedin = String(allowed); $('#auth-button').textContent = allowed ? 'התנתקות' : 'התחברות מנהל'; if (!allowed || initialized) return; initialized = true; await loadMostRecentEditor(); }); }
init();
