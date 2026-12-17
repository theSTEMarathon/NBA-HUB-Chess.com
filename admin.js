// The admin page. database.rules.json decides who is an admin and what they
// can change; everything here is refused by Firebase for anyone else.
import { isConfigured, startFirebase } from './firebase-start.js';
import { clockName, judge } from './game-state.js';

const $ = id => document.getElementById(id);
const MESSAGES = 200;
const GAMES = 50;
const PAGE = 50;

let fb = null;
let db = null;
let user = null;
let stopListening = [];
let stopWatchingRole = () => {};
let serverOffset = 0;
let shownPlayers = PAGE;

const state = { users: {}, bans: {}, presence: {}, admins: {}, messages: {}, games: {}, chatPaused: false };
const ref = path => fb.ref(db, path);
const isOnline = uid => Boolean(uid && state.presence[uid]);
const nameOf = uid => (state.users[uid] ? state.users[uid].name : 'Deleted player');

/* ---------- getting in ---------- */

function showGate(text, { uid = '', link = false } = {}) {
  $('dashboard').hidden = true;
  $('gate').hidden = false;
  $('gateText').textContent = text;
  $('gateUid').hidden = !uid;
  $('uid').textContent = uid;
  $('gateLink').hidden = !link;
}

function leave() {
  stopListening.forEach(stop => stop());
  stopListening = [];
}

function open() {
  $('gate').hidden = true;
  $('dashboard').hidden = false;

  const watch = (target, key, empty) => {
    stopListening.push(fb.onValue(target, snapshot => {
      state[key] = snapshot.val() ?? empty;
      queueRender();
    }, error => {
      console.error('Could not read ' + key + ':', error);
      say('Some data could not load. Publish the latest database.rules.json in Firebase, then reload.', 'error');
    }));
  };
  watch(ref('users'), 'users', {});
  watch(ref('bans'), 'bans', {});
  watch(ref('presence'), 'presence', {});
  watch(ref('admins'), 'admins', {});
  watch(ref('settings/chatPaused'), 'chatPaused', false);
  watch(fb.query(ref('messages'), fb.orderByKey(), fb.limitToLast(MESSAGES)), 'messages', {});
  watch(fb.query(ref('games'), fb.orderByChild('createdAt'), fb.limitToLast(GAMES)), 'games', {});
  stopListening.push(fb.onValue(ref('.info/serverTimeOffset'), offset => { serverOffset = offset.val() || 0; }));
}

function follow(nextUser) {
  leave();
  stopWatchingRole();
  stopWatchingRole = () => {};
  user = nextUser;
  $('adminName').textContent = '';
  if (!user) {
    showGate('Sign in on the site with your admin account, then come back to this page.', { link: true });
    return;
  }
  showGate('Checking your account…');
  const account = user;
  stopWatchingRole = fb.onValue(ref('admins/' + account.uid), snapshot => {
    if (user !== account) return;
    if (snapshot.val() === true) {
      if ($('dashboard').hidden) open();
      return;
    }
    leave();
    showGate('You are signed in as ' + (account.email || 'a player') + ', which is not an admin account.', { uid: account.uid });
  }, error => {
    console.error('Could not check the account:', error);
    showGate('Could not check your account. Publish the latest database.rules.json in Firebase, then reload.');
  });
  fb.get(ref('users/' + account.uid + '/name')).then(snapshot => {
    if (user === account) $('adminName').textContent = snapshot.val() || account.email || '';
  }).catch(error => console.error('Could not read your name:', error));
}

/* ---------- actions ---------- */

function say(text, kind = 'ok') {
  $('message').textContent = text;
  $('message').dataset.kind = kind;
}

async function act(task, done) {
  try {
    await task();
    say(done);
  } catch (error) {
    console.error(error);
    say('That did not work. Check your connection, and that the latest database.rules.json is published.', 'error');
  }
}

function ask({ title, text, yes, ban = false }) {
  const dialog = $('confirm');
  $('confirmTitle').textContent = title;
  $('confirmText').textContent = text;
  $('confirmYes').textContent = yes;
  $('banFields').hidden = !ban;
  $('banReason').required = ban;
  $('banReason').value = '';
  $('banMessages').checked = false;
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise(resolve => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'yes'), { once: true });
  });
}

async function ban(uid) {
  const name = nameOf(uid);
  const yes = await ask({
    title: 'Ban ' + name + '?',
    text: 'They will not be able to read or post in the chat until you lift the ban. They can still play games.',
    yes: 'Ban from chat',
    ban: true
  });
  if (!yes) return;
  const changes = {
    ['bans/' + uid]: { at: fb.serverTimestamp(), reason: $('banReason').value.trim() || 'Breaking the chat rules' }
  };
  if ($('banMessages').checked) {
    Object.entries(state.messages).forEach(([key, message]) => {
      if (message.uid === uid) changes['messages/' + key] = null;
    });
  }
  await act(() => fb.update(ref('/'), changes), name + ' is banned from chat.');
}

const unban = uid => act(() => fb.remove(ref('bans/' + uid)), nameOf(uid) + ' can use the chat again after reloading the page.');
const removeMessage = key => act(() => fb.remove(ref('messages/' + key)), 'Message removed.');

async function removeGame(code, live) {
  const yes = await ask({
    title: 'Delete game ' + code + '?',
    text: live ? 'It is still being played. Both players will be sent back to the start.' : 'The moves and the result will be gone for good.',
    yes: 'Delete game'
  });
  if (yes) await act(() => fb.remove(ref('games/' + code)), 'Game ' + code + ' deleted.');
}

async function clearChat() {
  const yes = await ask({
    title: 'Clear the chat?',
    text: 'Every message will be deleted for everyone. This cannot be undone.',
    yes: 'Delete all messages'
  });
  if (!yes) return;
  await act(async () => {
    // Read again here so that messages older than the ones on screen go too.
    const all = await fb.get(ref('messages'));
    const changes = {};
    all.forEach(message => { changes[message.key] = null; });
    if (Object.keys(changes).length) await fb.update(ref('messages'), changes);
  }, 'Chat cleared.');
}

/* ---------- drawing ---------- */

function element(tag, text = '', className = '') {
  const item = document.createElement(tag);
  if (text) item.textContent = text;
  if (className) item.className = className;
  return item;
}

function button(text, action, danger = false) {
  const item = element('button', text, 'button button-small' + (danger ? ' button-danger' : ''));
  item.type = 'button';
  item.addEventListener('click', action);
  return item;
}

function status(text, kind) {
  const item = element('span', text, 'status');
  item.dataset.state = kind;
  return item;
}

function when(time) {
  if (typeof time !== 'number') return '';
  const date = new Date(time);
  const today = date.toDateString() === new Date().toDateString();
  return date.toLocaleString([], today
    ? { hour: 'numeric', minute: '2-digit' }
    : { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

function row(...cells) {
  const item = document.createElement('tr');
  cells.forEach(content => {
    const cell = document.createElement('td');
    cell.append(...[].concat(content));
    item.append(cell);
  });
  return item;
}

function renderPlayers() {
  const search = $('playerSearch').value.trim().toLowerCase();
  const filter = $('playerFilter').value;
  const found = Object.entries(state.users)
    .filter(([uid, player]) => player.name.toLowerCase().includes(search) &&
      (filter !== 'online' || isOnline(uid)) && (filter !== 'banned' || state.bans[uid]))
    .sort(([a, first], [b, second]) => isOnline(b) - isOnline(a) || second.createdAt - first.createdAt);

  $('players').replaceChildren(...found.slice(0, shownPlayers).map(([uid, player]) => {
    const banned = state.bans[uid];
    const label = [player.name];
    if (state.admins[uid]) label.push(element('small', uid === user.uid ? 'Admin, you' : 'Admin'));
    const cell = [banned ? status('Banned', 'bad') : isOnline(uid) ? status('Online', 'good') : status('Offline', 'off')];
    if (banned) cell.push(element('small', banned.reason));
    const action = banned
      ? button('Lift ban', () => unban(uid))
      : state.admins[uid] ? '' : button('Ban', () => ban(uid), true);
    return row(label, when(player.createdAt), cell, action);
  }));
  $('playersEmpty').hidden = found.length > 0;
  $('playersEmpty').textContent = Object.keys(state.users).length ? 'No players match.' : 'Nobody has signed up yet.';
  $('morePlayers').hidden = found.length <= shownPlayers;
}

function renderMessages() {
  const keys = Object.keys(state.messages).sort().reverse();
  $('messages').replaceChildren(...keys.map(key => {
    const message = state.messages[key];
    const item = document.createElement('li');
    const meta = element('div', '', 'chat-meta');
    meta.append(element('strong', message.name), element('time', when(message.at)));
    const actions = element('div', '', 'message-actions');
    actions.append(button('Remove', () => removeMessage(key)));
    if (!state.admins[message.uid] && !state.bans[message.uid]) actions.append(button('Ban', () => ban(message.uid), true));
    item.append(meta, element('p', message.text), actions);
    return item;
  }));
  $('messagesEmpty').hidden = keys.length > 0;
  $('clearChat').disabled = keys.length === 0;
  $('pauseChat').textContent = state.chatPaused ? 'Open chat' : 'Pause chat';
  $('pauseChat').setAttribute('aria-pressed', String(state.chatPaused));
  $('pausedNote').hidden = !state.chatPaused;

  const midnight = new Date().setHours(0, 0, 0, 0);
  const today = keys.filter(key => state.messages[key].at >= midnight).length;
  $('statMessages').textContent = today + (today === MESSAGES ? '+' : '');
}

function describeGame(game) {
  if (!game.startedAt) return { text: 'Waiting for a friend', kind: 'wait', moves: 0 };
  const result = judge(game, Date.now() + serverOffset);
  const moves = result.moves.length;
  if (result.over) return { text: result.over.text, kind: 'off', moves };
  const here = game.online || {};
  if (here.w && here.b) return { text: 'Playing now', kind: 'good', moves, live: true };
  return { text: here.w || here.b ? 'One player is away' : 'Both players are away', kind: 'wait', moves };
}

function renderGames() {
  let live = 0;
  const games = Object.entries(state.games).sort(([, a], [, b]) => b.createdAt - a.createdAt);
  $('games').replaceChildren(...games.map(([code, game]) => {
    const now = describeGame(game);
    if (now.live) live += 1;
    const players = game.players || {};
    const actions = [];
    if (game.startedAt) {
      const watch = element('a', 'Watch', 'button button-small');
      watch.href = 'index.html?game=' + code;
      actions.push(watch);
    }
    actions.push(button('Delete', () => removeGame(code, now.live), true));
    return row(
      players.w ? players.w.name : 'Open seat',
      players.b ? players.b.name : 'Open seat',
      clockName(game.minutes, game.increment),
      String(now.moves),
      when(game.createdAt),
      status(now.text, now.kind),
      actions
    );
  }));
  $('gamesEmpty').hidden = games.length > 0;
  $('statLive').textContent = live;
}

let queued = false;
function queueRender() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    if ($('dashboard').hidden) return;
    renderPlayers();
    renderMessages();
    renderGames();
    $('statOnline').textContent = Object.keys(state.presence).length;
    $('statPlayers').textContent = Object.keys(state.users).length;
    $('statBans').textContent = Object.keys(state.bans).length;
  });
}

/* ---------- page wiring ---------- */

$('playerSearch').addEventListener('input', () => {
  shownPlayers = PAGE;
  renderPlayers();
});
$('playerFilter').addEventListener('change', () => {
  shownPlayers = PAGE;
  renderPlayers();
});
$('morePlayers').addEventListener('click', () => {
  shownPlayers += PAGE;
  renderPlayers();
});
$('pauseChat').addEventListener('click', () => {
  const pause = !state.chatPaused;
  act(() => fb.set(ref('settings/chatPaused'), pause), pause ? 'Chat is paused.' : 'Chat is open again.');
});
$('clearChat').addEventListener('click', clearChat);
$('copyUid').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('uid').textContent);
    $('copyUid').textContent = 'Copied';
  } catch (error) {
    console.error(error);
  }
});
// Games that run out of time change status without anyone writing to the database.
setInterval(queueRender, 15000);

if (!isConfigured) {
  showGate('Firebase is not set up yet. Add your settings to firebase-config.js, then reload this page.');
} else {
  startFirebase().then(started => {
    fb = started.fb;
    db = started.db;
    fb.onAuthStateChanged(started.auth, follow);
  }).catch(error => {
    console.error('Firebase could not start:', error);
    showGate('Could not load Firebase. Check your internet connection and reload the page.');
  });
}
