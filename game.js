import { firebaseConfigured, ensureSignedIn, read } from './firebase.js';
import { CURRENT_PUZZLE, scramble, validatePuzzle } from './puzzle.js';
import { getPlayer, setPlayer, findPlayer, recordPlayerFinish } from './players.js';
import { getStats, recordResult } from './stats.js';
import { openDialog, showMessage } from './dialogs.js';
import { highlight, shake } from './animations.js';
import { shareResult } from './share.js';
import { submitFeedback } from './feedback.js';

const MAX_MISTAKES = 5;
const state = { puzzle: null, words: [], selected: new Set(), solved: [], revealAnswers: false, mistakes: 0, attempts: new Set(), finished: false, saved: false, failureRecorded: false, feedbackSubmitted: false, player: getPlayer() };
const $ = selector => document.querySelector(selector);
let currentGameId = null;

async function loadPuzzle(requestedId = null) {
  let puzzle = null; let gameId = requestedId;
  if (firebaseConfigured) {
    try { await ensureSignedIn(); currentGameId = await read('games/currentGameId'); gameId ||= currentGameId; if (gameId) puzzle = await read(`puzzles/${gameId}`); } catch (error) { console.warn('Could not load Firebase puzzle.', error); }
  }
  state.puzzle = validatePuzzle(puzzle) ? CURRENT_PUZZLE : puzzle;
  state.words = scramble(state.puzzle.groups.flatMap((group, groupIndex) => group.words.map((word, wordIndex) => ({ word, groupIndex, id: `${groupIndex}-${wordIndex}` }))));
  state.selected.clear(); state.solved = []; state.revealAnswers = false; state.mistakes = 0; state.attempts.clear(); state.finished = false; state.saved = false; state.failureRecorded = false; state.feedbackSubmitted = false; $('#result-panel').hidden = true; $('#feedback-panel').hidden = true;
  $('#puzzle-title').textContent = state.puzzle.title;
  $('#puzzle-number').textContent = state.puzzle.number ? `חידה ${state.puzzle.number}` : state.puzzle.id === CURRENT_PUZZLE.id ? 'חידת הבכורה' : 'חידה';
  $('#connection-status').textContent = firebaseConfigured ? 'מחובר ל־Firebase' : 'מצב מקומי';
  setStatus('בחרו ארבע מילים שיש ביניהן קשר.'); render(); await renderArchive(); if (state.player.kind !== 'unknown') await restoreCompletedResult();
}
function puzzleLabel(puzzle) { return puzzle.number ? `חידה ${puzzle.number}` : 'חידה בארכיון'; }
function publishedDate(puzzle) { const value = puzzle.originalPublishedAt || puzzle.firstPublishedAt || puzzle.publishedAt || puzzle.createdAt; if (!value) return 'ללא תאריך'; const date = new Date(value); return Number.isNaN(date.getTime()) ? 'ללא תאריך' : new Intl.DateTimeFormat('he-IL', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(date); }
function archiveOptionLabel(puzzle) { return `${puzzleLabel(puzzle)} — ${puzzle.title} · ${publishedDate(puzzle)}`; }
async function renderArchive() { const section = $('#archive-section'); const select = $('#archive-select'); select.replaceChildren(); if (!firebaseConfigured || !currentGameId) { section.hidden = true; return; } try { const puzzles = Object.values((await read('puzzles')) || {}).sort((a, b) => Number(a.number || 0) - Number(b.number || 0)); const hasArchive = puzzles.some(puzzle => puzzle.id !== currentGameId); if (!hasArchive) { section.hidden = true; return; } puzzles.forEach(puzzle => { const option = document.createElement('option'); option.value = puzzle.id; option.textContent = `${archiveOptionLabel(puzzle)}${puzzle.id === currentGameId ? ' · נוכחית' : ''}`; option.selected = puzzle.id === state.puzzle.id; select.append(option); }); select.onchange = () => { if (select.value !== state.puzzle.id) void loadPuzzle(select.value === currentGameId ? null : select.value); }; section.hidden = false; } catch (error) { console.warn('Could not load archive.', error); section.hidden = true; } }
function render() {
  const board = $('#board'); board.replaceChildren();
  state.words.filter(tile => !state.revealAnswers && !state.solved.includes(tile.groupIndex)).forEach(tile => {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'tile'; button.dataset.id = tile.id; button.textContent = tile.word;
    button.setAttribute('aria-pressed', String(state.selected.has(tile.id))); button.addEventListener('click', () => toggleTile(tile.id)); board.append(button);
  });
  const solvedRows = $('#solved-rows'); solvedRows.replaceChildren(); const visibleGroups = state.revealAnswers ? state.puzzle.groups.map((_, index) => index) : state.solved; visibleGroups.forEach(groupIndex => {
    const group = state.puzzle.groups[groupIndex]; const row = document.createElement('article'); row.className = 'solved-row'; row.style.background = group.color; row.innerHTML = `<h2>${escapeHtml(group.title)}</h2><div class="words">${group.words.map(escapeHtml).join(' · ')}</div>`; solvedRows.append(row);
  });
  const pips = $('#mistakes'); pips.replaceChildren(); for (let index = 0; index < MAX_MISTAKES; index += 1) { const pip = document.createElement('i'); pip.className = `pip ${index < state.mistakes ? 'used' : ''}`; pips.append(pip); }
  $('#submit-button').disabled = state.selected.size !== 4 || state.finished;
  $('#clear-button').disabled = !state.selected.size || state.finished;
  const hint = configuredHint(); $('#hint-button').disabled = state.finished || !hint || state.solved.includes(hint.groupIndex);
  $('#shuffle-button').disabled = state.finished;
}
function escapeHtml(value) { return String(value).replace(/[&<>'"]/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', "'":'&#39;', '"':'&quot;' }[char])); }
function setStatus(message, error = false) { const element = $('#game-status'); element.textContent = message; element.classList.toggle('error', error); }
function renderPlayerButton() { const button = $('#player-button'); const name = state.player.kind === 'named' ? state.player.name.trim() : ''; button.textContent = name || 'שחקן'; button.setAttribute('aria-label', name ? `ניהול שחקן: ${name}` : 'ניהול שחקן'); }
function completionKey() { const identity = state.player.kind === 'named' ? encodeURIComponent(state.player.name.trim().toLocaleLowerCase('he')) : 'guest'; return `mahakesher.completed.${identity}.${state.puzzle.id}`; }
function saveCompletedResult(result) { if (result.solved) localStorage.setItem(completionKey(), JSON.stringify(result)); }
function showCompletedResult(result) { state.selected.clear(); state.solved = state.puzzle.groups.map((_, index) => index); state.revealAnswers = false; state.mistakes = Number(result.mistakes || 0); state.finished = true; state.saved = true; render(); $('#result-panel').hidden = false; $('#result-title').textContent = 'כל הכבוד!'; $('#result-copy').textContent = `כבר פתרתם את החידה עם ${state.mistakes} טעויות.`; setStatus('החידה כבר נפתרה על ידכם.'); showFeedbackPanel(); }
async function restoreCompletedResult() { let result = null; try { const local = JSON.parse(localStorage.getItem(completionKey()) || 'null'); if (local?.finished && local.solved) result = local; } catch { /* Ignore malformed local data. */ } if (state.player.kind === 'named') { try { const player = await findPlayer(state.player.name); const remote = player?.games?.[state.puzzle.id]; if (remote?.finished && remote.solved) result = remote; } catch (error) { console.warn('Could not restore completed game.', error); } } if (result) showCompletedResult(result); }
function configuredHint() { const words = state.puzzle?.hint?.words?.map(word => String(word).trim()).filter(Boolean); const normalize = word => word.toLocaleLowerCase('he'); if (!words || words.length !== 2 || normalize(words[0]) === normalize(words[1])) return null; const groupIndex = state.puzzle.groups.findIndex(group => words.every(word => group.words.some(candidate => normalize(candidate) === normalize(word)))); if (groupIndex < 0) return null; return { words: words.map(word => state.puzzle.groups[groupIndex].words.find(candidate => normalize(candidate) === normalize(word))), groupIndex }; }
function toggleTile(id) { if (state.finished) return; if (state.selected.has(id)) state.selected.delete(id); else if (state.selected.size < 4) state.selected.add(id); else { setStatus('אפשר לבחור עד ארבע מילים.', true); return; } setStatus(state.selected.size === 4 ? 'מוכנים? שלחו את הבחירה.' : 'בחרו ארבע מילים שיש ביניהן קשר.'); render(); }
function selectionKey(selected) { return [...selected].sort().join('|'); }
function submit() {
  if (state.selected.size !== 4 || state.finished) return;
  const selected = state.words.filter(tile => state.selected.has(tile.id)); const key = selectionKey(state.selected);
  const matched = state.puzzle.groups.findIndex((group, groupIndex) => !state.solved.includes(groupIndex) && selected.every(tile => group.words.includes(tile.word)));
  if (matched >= 0) { state.solved.push(matched); state.selected.clear(); setStatus('נכון! מצאתם קבוצה.'); render(); if (state.solved.length === 4) finish(true); return; }
  if (state.attempts.has(key)) { setStatus('כבר ניסיתם את הרביעייה הזאת.', true); return; }
  state.attempts.add(key); const largestMatch = Math.max(...state.puzzle.groups.filter((_, index) => !state.solved.includes(index)).map(group => selected.filter(tile => group.words.includes(tile.word)).length));
  state.mistakes += 1; setStatus(largestMatch === 3 ? 'כמעט, שלוש מארבע.' : 'לא נכון.', true); document.querySelectorAll('.tile[aria-pressed="true"]').forEach(shake); state.selected.clear(); render(); if (state.mistakes >= MAX_MISTAKES) showFailureDialog();
}
function shuffleBoard() { if (state.finished) return; state.words = scramble(state.words); state.selected.clear(); setStatus('המילים עורבבו.'); render(); }
function clearSelection() { state.selected.clear(); setStatus('הבחירה נוקתה.'); render(); }
function giveHint() {
  if (state.finished) return;
  const hint = configuredHint(); if (!hint || state.solved.includes(hint.groupIndex)) { setStatus('הרמז אינו זמין, כי הרביעייה שלו כבר נפתרה.'); render(); return; }
  const pair = hint.words.map(word => state.words.find(tile => tile.groupIndex === hint.groupIndex && tile.word === word)).filter(Boolean);
  state.selected.clear(); pair.forEach(tile => state.selected.add(tile.id)); render();
  pair.forEach(tile => highlight(document.querySelector(`[data-id="${tile.id}"]`)));
  setStatus('הרמז סימן שתי מילים. אפשר להוסיף עוד שתיים ולשלוח את הבחירה.');
}
function guestPuzzleId(puzzleId) {
  const key = `mahakesher.guest-id.${puzzleId}`;
  let id = localStorage.getItem(key);
  if (!id) {
    id = crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    localStorage.setItem(key, id);
  }
  return id;
}
async function recordAttempt(solved) {
  const player = state.player; const result = { finished: true, solved, mistakes: state.mistakes, playerKind: player.kind, playerName: player.name || null, finishedAt: new Date().toISOString(), sessionId: resultId() };
  if (player.kind !== 'named') result.guestPuzzleId = guestPuzzleId(state.puzzle.id);
  if (solved) result.categoryOrder = state.solved.map(index => state.puzzle.groups[index].title);
  saveCompletedResult(result);
  try { await recordPlayerFinish(player, state.puzzle.id, result); } catch (error) { console.warn('Could not save personal result.', error); }
  try { await recordResult(state.puzzle.id, result); } catch (error) { console.warn('Could not save overall result.', error); }
  state.saved = true; return result;
}
async function finish(solved) {
  state.finished = true; state.revealAnswers = !solved; render(); await recordAttempt(solved);
  $('#result-panel').hidden = false; $('#result-title').textContent = solved ? 'כל הכבוד!' : 'לא הפעם'; $('#result-copy').textContent = solved ? `פתרתם את החידה עם ${state.mistakes} טעויות.` : 'לא הצלחתם הפעם. הפתרון המלא מוצג למעלה.'; setStatus(solved ? 'החידה נפתרה.' : 'החידה הסתיימה והפתרון מוצג.', !solved); showFeedbackPanel();
}
function resultId() { return `${state.puzzle.id}-${crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`}`; }
function resetGame(message = 'בחרו ארבע מילים שיש ביניהן קשר.') { state.words = scramble(state.puzzle.groups.flatMap((group, groupIndex) => group.words.map((word, wordIndex) => ({ word, groupIndex, id: `${groupIndex}-${wordIndex}` })))); state.selected.clear(); state.solved = []; state.revealAnswers = false; state.mistakes = 0; state.attempts.clear(); state.finished = false; state.saved = false; state.failureRecorded = false; state.feedbackSubmitted = false; $('#result-panel').hidden = true; $('#feedback-panel').hidden = true; setStatus(message); render(); }
async function recordFailureOnce() { if (state.failureRecorded) return; state.failureRecorded = true; await recordAttempt(false); }
function showFailureDialog() { state.finished = true; render(); void recordFailureOnce(); openDialog('#retry-dialog'); }
function revealFailureSolution() { $('#retry-dialog').close(); state.revealAnswers = true; state.finished = true; render(); $('#result-panel').hidden = false; $('#result-title').textContent = 'לא הפעם'; $('#result-copy').textContent = 'לא הצלחתם הפעם. הפתרון המלא מוצג למעלה.'; setStatus('החידה הסתיימה והפתרון מוצג.', true); showFeedbackPanel(); }
function showFeedbackPanel() { const panel = $('#feedback-panel'); panel.hidden = false; if (!state.feedbackSubmitted) { $('#feedback-message').disabled = false; $('#feedback-submit').disabled = false; $('#feedback-status').textContent = ''; } }
async function saveFeedback() { const message = $('#feedback-message').value.trim(); const feedbackStatus = $('#feedback-status'); if (!message) { feedbackStatus.textContent = 'כתבו משוב לפני השליחה.'; return; } const button = $('#feedback-submit'); button.disabled = true; feedbackStatus.textContent = 'שולחים…'; try { await submitFeedback({ message, playerName: state.player.kind === 'named' ? state.player.name.trim() : null, playerKind: state.player.kind, puzzleId: state.puzzle.id, puzzleNumber: state.puzzle.number ?? null, puzzleTitle: state.puzzle.title, solved: state.solved.length === state.puzzle.groups.length, mistakes: state.mistakes, submittedAt: new Date().toISOString(), read: false }); state.feedbackSubmitted = true; $('#feedback-message').disabled = true; feedbackStatus.textContent = 'תודה, המשוב נשלח.'; } catch (error) { console.warn('Could not submit feedback.', error); button.disabled = false; feedbackStatus.textContent = 'לא הצלחנו לשמור את המשוב. נסו שוב.'; } }
function shareFailure() { void (async () => { try { showMessage('שיתוף', await shareResult({ title: state.puzzle.title, mistakes: state.mistakes, solved: false })); } catch (error) { if (error.name !== 'AbortError') showMessage('שיתוף', 'לא הצלחנו לשתף כרגע.'); } })(); }
function chooseRetry(event) { event.preventDefault(); const choice = event.submitter?.value; if (choice === 'reveal') { revealFailureSolution(); return; } $('#retry-dialog').close(); resetGame('ניסיון חדש לאותה חידה. בהצלחה!'); }
async function renderStats() { const stats = await getStats(state.puzzle.id); $('#stats-content').replaceChildren(); const total = document.createElement('p'); total.textContent = stats.total ? `${stats.total} ניסיונות שהסתיימו, כולל אורחים.` : 'עדיין אין תוצאות שמורות.'; $('#stats-content').append(total); stats.rows.forEach(row => { const element = document.createElement('div'); element.className = 'stat-row'; element.innerHTML = `<span>${row.label}</span><span class="bar"><i style="width:${row.percent}%"></i></span><strong>${row.percent}%</strong>`; $('#stats-content').append(element); }); openDialog('#stats-dialog'); }
async function continueAsGuest() { state.player = setPlayer({ kind: 'guest', name: '' }); renderPlayerButton(); $('#player-dialog').close(); setStatus('ממשיכים כאורח/ת.'); await restoreCompletedResult(); }
async function savePlayerFromDialog(event) { event.preventDefault(); const action = event.submitter?.value; if (action === 'guest') { await continueAsGuest(); return; }
  const name = $('#player-name').value.trim(); if (!name) { showMessage('חסר שם', 'אפשר לכתוב שם או לבחור בהמשך כאורח/ת.'); return; } state.player = setPlayer({ kind: 'named', name }); renderPlayerButton(); $('#player-dialog').close(); setStatus(`שלום ${name}, בהצלחה!`); await restoreCompletedResult();
}
let nameCheck;
function checkKnownName() { clearTimeout(nameCheck); nameCheck = setTimeout(async () => { const name = $('#player-name').value.trim(); const existing = await findPlayer(name); $('#known-player-question').classList.toggle('hidden', !existing); $('#known-player-name').textContent = existing?.name || ''; }, 400); }
function configurePlayerDialog() { const player = state.player; $('#player-name').value = player.kind === 'named' ? player.name : ''; $('#rename-player').hidden = player.kind !== 'named'; $('#rename-player').onclick = () => { $('#player-name').value = ''; $('#player-name').focus(); }; $('#known-player-question').classList.add('hidden'); openDialog('#player-dialog'); }
function bind() { $('#submit-button').addEventListener('click', submit); $('#shuffle-button').addEventListener('click', shuffleBoard); $('#clear-button').addEventListener('click', clearSelection); $('#hint-button').addEventListener('click', giveHint); $('#new-game-button').addEventListener('click', resetGame); $('#share-button').addEventListener('click', async () => { try { showMessage('שיתוף', await shareResult({ title: state.puzzle.title, mistakes: state.mistakes, solved: state.solved.length === 4 })); } catch (error) { if (error.name !== 'AbortError') showMessage('שיתוף', 'לא הצלחנו לשתף כרגע.'); } }); $('#feedback-submit').addEventListener('click', saveFeedback); $('#stats-button').addEventListener('click', renderStats); $('#player-button').addEventListener('click', configurePlayerDialog); $('#player-form').addEventListener('submit', savePlayerFromDialog); $('#retry-form').addEventListener('submit', chooseRetry); $('#failure-share').addEventListener('click', shareFailure); $('#retry-dialog').addEventListener('cancel', event => { event.preventDefault(); $('#retry-dialog').close(); resetGame('ניסיון חדש לאותה חידה. בהצלחה!'); }); $('#player-dialog .close').addEventListener('click', event => { event.preventDefault(); void continueAsGuest(); }); $('#player-name').addEventListener('input', checkKnownName); }
async function init() { renderPlayerButton(); bind(); await loadPuzzle(); if (state.player.kind === 'unknown') configurePlayerDialog(); }
init();
