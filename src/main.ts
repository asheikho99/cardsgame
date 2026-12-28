import '@fontsource/caveat-brush/latin-400.css';
import '@fontsource-variable/nunito/wght.css';
import './ui/style.css';
import { MAX_PLAYERS } from './game/rules';
import { type Profile, Session, cleanRoom, heartbeat, randomRoom } from './net/session';
import type { Transport } from './net/transport';
import { type Screen, h, useFaces } from './ui/dom';
import { lobbyScreen, menuScreen, waitScreen } from './ui/menu';
import { overScreen } from './ui/over';
import { tableScreen } from './ui/table';

// ---- who is playing ---------------------------------------------------------------

const newId = () => Array.from(crypto.getRandomValues(new Uint32Array(3)), n => n.toString(36)).join('');
const hold = (id: string) => new Promise<boolean>(done => {
  if (!navigator.locks) { done(true); return; }
  void navigator.locks.request(`smudge:${id}`, { ifAvailable: true }, lock => { done(!!lock); return lock ? new Promise<void>(() => {}) : undefined; });
});
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

/** The id lasts as long as the tab, so a reload keeps the seat. Duplicating a tab copies it, so each tab locks its own. */
async function claimId() {
  const id = sessionStorage.getItem('smudge:id');
  if (id && (await hold(id) || (await wait(300), await hold(id)))) return id;
  const fresh = newId();
  sessionStorage.setItem('smudge:id', fresh);
  sessionStorage.removeItem('smudge:room');
  await hold(fresh);
  return fresh;
}
function savedProfile(): Profile {
  try {
    const p = JSON.parse(sessionStorage.getItem('smudge:profile') ?? localStorage.getItem('smudge:profile') ?? '') as Profile;
    if (typeof p.name === 'string' && Number.isInteger(p.color)) return { ...p, face: typeof p.face === 'string' ? p.face : '' };
  } catch { /* nothing saved yet */ }
  return { name: '', color: Math.floor(Math.random() * 8) };
}
function save(p: Profile) {
  profile = p;
  // For the next visit, and for this tab, so that two tabs do not swap faces when one is reloaded.
  try { for (const store of [localStorage, sessionStorage]) store.setItem('smudge:profile', JSON.stringify(p)); } catch { /* it still works for this visit */ }
}

// ---- rooms ---------------------------------------------------------------------------

const { VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: key } = import.meta.env as Record<string, string | undefined>;
// Without Supabase settings, rooms work between tabs of this browser.
let loading: Promise<Transport> | null = null;
const transport = () => (loading ??= url && key ? import('./net/supabase').then(m => m.supabaseTransport(url, key)) : import('./net/tabs').then(m => m.tabTransport));

const me = await claimId();
let profile = savedProfile(), session: Session | null = null, message = '', links = true, closedAt = -1000;

async function enter(room: string, create: boolean) {
  session?.close();
  const s = session = new Session(room, me, profile, create);
  message = '';
  sessionStorage.setItem('smudge:room', room);
  if (create) sessionStorage.setItem('smudge:made', room);
  history.replaceState(null, '', `#${room}`);
  s.onChange = queue;
  useFaces(s.faces);
  queue();
  try {
    const t = await transport();
    links = t.links;
    await wait(Math.max(0, closedAt + 400 - performance.now())); // the last room says goodbye first
    if (session === s) await s.open(t);
  } catch {
    loading = null;
    if (session === s) quit('Couldn’t connect. Check your internet connection and try again.');
  }
}
function quit(why = '') {
  const room = session?.room ?? '';
  session?.close();
  session = null;
  closedAt = performance.now();
  message = why;
  sessionStorage.removeItem('smudge:room');
  history.replaceState(null, '', why && room ? `#${room}` : location.pathname);
  queue();
}

// ---- the screen --------------------------------------------------------------------------

const app = document.querySelector<HTMLElement>('#app')!;
const offline = h('div', { class: 'offline', role: 'status', hidden: true }, 'Connection lost. Reconnecting.');
document.body.append(offline);
let screen: Screen | null = null, showing = '', queued = false;

function queue() {
  if (queued) return;
  queued = true;
  queueMicrotask(() => { queued = false; render(); });
}
function waiting() {
  const m = session?.match;
  if (!m) return `Looking for room ${session?.room ?? ''}`;
  if (m.phase !== 'lobby') return 'This match has already started. You can join when the players are back in the lobby.';
  return m.players.length >= MAX_PLAYERS ? 'This room is full. You can join when someone leaves.' : 'Taking a seat';
}
function render() {
  const s = session, m = s?.match;
  if (s?.missing && !m) {
    // Whoever made an empty room and reloaded the page gets the same room back.
    if (sessionStorage.getItem('smudge:made') === s.room) { session = null; s.close(); closedAt = performance.now(); void enter(s.room, true); return; }
    quit(`Nobody is in room ${s.room}. Check the ID, or create a match.`);
    return;
  }
  const next = !s ? `menu:${message}:${location.hash}` : !m || s.seat < 0 ? 'wait' : m.phase === 'lobby' || m.phase === 'over' ? m.phase : 'table';
  if (screen && next === showing) { screen.update?.(); return; }
  showing = next;
  screen?.close?.();
  const leave = () => quit();
  screen = !s ? menuScreen(profile, cleanRoom(location.hash), message, start, keepFace)
    : next === 'wait' ? waitScreen(waiting, leave)
    : next === 'lobby' ? lobbyScreen(s, links, leave, keepFace)
    : next === 'over' ? overScreen(s, leave)
    : tableScreen(s, leave);
  app.replaceChildren(screen.el);
}
function keepFace(face: string) {
  save({ ...profile, face });
  session?.setFace(face);
}
function start(p: Profile, room: string | null) {
  save(p);
  void enter(room ?? randomRoom(), !room);
}

heartbeat(200, () => {
  session?.tick();
  screen?.beat?.(performance.now());
  offline.hidden = !session?.match || session.online;
});
addEventListener('hashchange', () => { if (!session) queue(); });

const last = sessionStorage.getItem('smudge:room');
if (last && last === cleanRoom(location.hash)) void enter(last, false); else render();
