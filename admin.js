// Developer-only admin panel: see players, ban and unban.
import { getFirebase, onAccount } from './firebase-auth.js';
import { isDeveloper } from './admin-config.js';
import { banUser, unbanUser } from './moderation.js';

const $ = id => document.getElementById(id);
const dialog = $('adminDialog');
const toggle = $('adminToggle');

let me = null;          // { uid, email } while a developer is signed in
let players = [];       // [{ uid, name, createdAt }]
let bans = {};          // uid -> { reason, at, by }
let loading = false;

function setMessage(text, kind = 'error') {
  $('adminMessage').textContent = text;
  $('adminMessage').dataset.kind = kind;
}

function explain(error) {
  console.error(error);
  if (error && /permission/i.test(error.code + ' ' + error.message)) {
    return 'Permission denied. Check that the latest database.rules.json is published and that you are signed in with a developer email.';
  }
  return (error && error.message) || 'Something went wrong. Try again.';
}

const nameOf = uid => (players.find(player => player.uid === uid) || {}).name || uid;

function formatDate(ms) {
  return typeof ms === 'number' ? new Date(ms).toLocaleString([], { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'unknown date';
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function actionButton(label, danger, handler) {
  const button = el('button', 'button button-small' + (danger ? ' button-danger' : ''), label);
  button.type = 'button';
  button.addEventListener('click', async () => {
    button.disabled = true;
    setMessage('');
    try {
      await handler();
      await load();
    } catch (error) {
      setMessage(explain(error));
      button.disabled = false;
    }
  });
  return button;
}

/* ---------- drawing ---------- */

function renderPlayers() {
  const query = $('adminSearch').value.trim().toLowerCase();
  const list = $('adminPlayerList');
  list.replaceChildren();
  const shown = players.filter(player => !query || player.name.toLowerCase().includes(query));
  if (!shown.length) {
    const empty = el('li');
    empty.append(el('span', 'empty', players.length ? 'No player matches that search.' : 'No players yet.'));
    list.append(empty);
    return;
  }
  shown.forEach(player => {
    const row = el('li');
    const who = el('div', 'admin-who');
    who.append(el('strong', '', player.name), el('small', '', 'Joined ' + formatDate(player.createdAt)));
    row.append(who);
    const banned = Boolean(bans[player.uid]);
    if (banned) row.append(el('span', 'badge', 'Banned'));
    if (player.uid === me.uid) {
      row.append(el('small', '', 'You'));
    } else if (banned) {
      row.append(actionButton('Unban', false, () => unbanUser(player.uid)));
    } else {
      row.append(actionButton('Ban', true, () => banUser(player.uid, $('adminBanReason').value, me.uid)));
    }
    list.append(row);
  });
}

function renderBans() {
  const list = $('adminBanList');
  list.replaceChildren();
  const entries = Object.entries(bans).sort((a, b) => (b[1].at || 0) - (a[1].at || 0));
  if (!entries.length) {
    const empty = el('li');
    empty.append(el('span', 'empty', 'Nobody is banned.'));
    list.append(empty);
    return;
  }
  entries.forEach(([uid, ban]) => {
    const row = el('li');
    const who = el('div', 'admin-who');
    who.append(
      el('strong', '', nameOf(uid)),
      el('small', '', (ban.reason || 'No reason given') + ' · ' + formatDate(ban.at) + (ban.by ? ' · by ' + nameOf(ban.by) : ' · automatic'))
    );
    row.append(who, actionButton('Unban', false, () => unbanUser(uid)));
    list.append(row);
  });
}

function renderAll(online) {
  $('adminPlayers').textContent = String(players.length);
  $('adminBanned').textContent = String(Object.keys(bans).length);
  if (online !== undefined) $('adminOnline').textContent = String(online);
  renderPlayers();
  renderBans();
}

/* ---------- loading ---------- */

async function load() {
  if (!me || loading) return;
  loading = true;
  const { fb, db } = getFirebase();
  try {
    const [usersSnap, bansSnap, presenceSnap] = await Promise.all([
      fb.get(fb.ref(db, 'users')),
      fb.get(fb.ref(db, 'bans')),
      fb.get(fb.ref(db, 'presence'))
    ]);
    players = [];
    usersSnap.forEach(child => {
      const value = child.val();
      if (value && typeof value.name === 'string') players.push({ uid: child.key, name: value.name, createdAt: value.createdAt });
    });
    players.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
    bans = bansSnap.val() || {};
    renderAll(presenceSnap.size);
  } catch (error) {
    setMessage(explain(error));
  } finally {
    loading = false;
  }
}

/* ---------- events ---------- */

function selectTab(name) {
  const showPlayers = name === 'players';
  $('adminTabPlayers').setAttribute('aria-selected', String(showPlayers));
  $('adminTabBans').setAttribute('aria-selected', String(!showPlayers));
  $('adminPlayersPane').hidden = !showPlayers;
  $('adminBansPane').hidden = showPlayers;
}

$('adminTabPlayers').addEventListener('click', () => selectTab('players'));
$('adminTabBans').addEventListener('click', () => selectTab('bans'));
$('adminSearch').addEventListener('input', renderPlayers);
$('adminRefresh').addEventListener('click', () => { setMessage(''); load(); });

$('adminBanForm').addEventListener('submit', async event => {
  event.preventDefault();
  if (!me) return;
  const { fb, db } = getFirebase();
  const name = $('adminBanName').value.trim().toLowerCase();
  setMessage('');
  try {
    const found = await fb.get(fb.ref(db, 'usernames/' + name));
    if (!found.exists()) {
      setMessage('No player has the username "' + $('adminBanName').value.trim() + '".');
      return;
    }
    const uid = found.val();
    if (uid === me.uid) {
      setMessage('You cannot ban yourself.');
      return;
    }
    await banUser(uid, $('adminBanReason').value, me.uid);
    $('adminBanName').value = '';
    setMessage('Banned ' + nameOf(uid) + '.', 'ok');
    await load();
  } catch (error) {
    setMessage(explain(error));
  }
});

toggle.addEventListener('click', () => {
  if (!me) return;
  setMessage('');
  selectTab('players');
  $('adminWho').textContent = 'Signed in as ' + me.email + '.';
  if (!dialog.open) dialog.showModal();
  load();
});
dialog.querySelector('.dialog-close').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });

onAccount(account => {
  const developer = account.status === 'ready' && isDeveloper(account.user);
  me = developer ? { uid: account.user.uid, email: account.user.email } : null;
  toggle.hidden = !developer;
  if (!developer) {
    if (dialog.open) dialog.close();
    players = [];
    bans = {};
  }
});
