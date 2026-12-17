import { firebaseConfigured, firebaseAuth, read, write } from './firebase.js';

const $ = selector => document.querySelector(selector);
const COLORS = ['#a6d883', '#8dd4ee', '#b897df', '#dc5b5b'];

async function hashPin(pin) {
  const bytes = new TextEncoder().encode(pin);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

function readEditorDraft() {
  return {
    title: $('#puzzle-title-input')?.value.trim() || '',
    hint: { words: [$('#puzzle-hint-word-1')?.value.trim() || '', $('#puzzle-hint-word-2')?.value.trim() || ''] },
    groups: [...document.querySelectorAll('.group-card')].map((card, index) => ({
      title: card.querySelector('.group-title')?.value.trim() || '',
      color: card.querySelector('.group-color')?.value || COLORS[index],
      words: [...card.querySelectorAll('.group-word')].map(input => input.value.trim())
    })),
    updatedAt: new Date().toISOString()
  };
}

function setDraftState(text, urgent = false) {
  const target = $('#draft-state');
  if (!target) return;
  target.textContent = text;
  target.style.background = urgent ? '#f8dfdf' : '';
  target.style.color = urgent ? '#8d3030' : '';
}

async function saveDraftEvenIfIncomplete(event) {
  event.preventDefault();
  event.stopImmediatePropagation();
  try {
    if (!firebaseConfigured || !firebaseAuth()?.currentUser) throw new Error('not-signed-in');
    await write('games/draft', readEditorDraft());
    setDraftState('הטיוטה נשמרה ב־Firebase — אפשר לפתוח אותה בארגז החול.');
  } catch (error) {
    console.error(error);
    setDraftState('לא הצלחנו לשמור את הטיוטה. ודאו שאתם מחוברים כמנהל/ת.', true);
  }
}

async function renderPinState() {
  const state = $('#sandbox-state');
  if (!state || !firebaseConfigured) return;
  try { state.textContent = (await read('games/sandboxPinHash')) ? 'קוד כבר הוגדר. אפשר להחליף אותו בכל עת.' : 'עדיין לא הוגדר קוד.'; }
  catch { state.textContent = 'לא ניתן לטעון את מצב הקוד.'; }
}

async function saveSandboxPin() {
  const input = $('#sandbox-pin');
  const pin = input?.value.trim() || '';
  if (!/^\d{4,12}$/.test(pin)) { $('#sandbox-state').textContent = 'בחרו קוד של 4–12 ספרות.'; return; }
  try {
    if (!firebaseConfigured || !firebaseAuth()?.currentUser) throw new Error('not-signed-in');
    await write('games/sandboxPinHash', await hashPin(pin));
    input.value = '';
    $('#sandbox-state').textContent = 'הקוד נשמר. ארגז החול מוכן לפתיחה.';
  } catch (error) {
    console.error(error);
    $('#sandbox-state').textContent = 'לא הצלחנו לשמור את הקוד. ודאו שאתם מחוברים כמנהל/ת.';
  }
}

document.addEventListener('click', event => {
  if (event.target.closest('#save-draft')) void saveDraftEvenIfIncomplete(event);
}, true);
$('#save-sandbox-pin')?.addEventListener('click', saveSandboxPin);
if (firebaseConfigured) setTimeout(() => { void renderPinState(); }, 800);
