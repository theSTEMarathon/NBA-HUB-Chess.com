// Games between two people: a friend or a stranger online through Firebase, or two on one screen.
import { getFirebase, onAccount, openAccount } from './firebase-auth.js';
import { sendMessage } from './chat.js';
import { clockName, judge, other } from './game-state.js';
import { rememberFriendGame } from './reel-stats.js';
import { isHere, serverNow, stayHere } from './presence.js';

const $ = id => document.getElementById(id);
const table = window.chessTable;
const card = $('play');
const colour = { w: 'White', b: 'Black' };
const LAST_GAME = 'nbaChessLastGame';
const pageTitle = document.title;

let account = { status: 'loading', user: null, name: '' };
let opponent = 'stockfish'; // stockfish, friend, random or local
let online = null;          // { code, data, side, stop, shown, random } while an online game is open
let search = null;          // while looking for a random opponent; see startSearch
let clearingTable = false;  // true while this file itself clears the board
let needsNewGame = false;   // the Stockfish game was cleared to make room for a friend game
let wantedCode = readCode(new URLSearchParams(location.search).get('game') || '');

/* ---------- small helpers ---------- */

// No vowels or look-alike characters, so codes are easy to read out and never spell a word.
function newCode() {
  const letters = 'BCDFGHJKLMNPQRSTVWXZ23456789';
  return [...crypto.getRandomValues(new Uint32Array(6))].map(number => letters[number % letters.length]).join('');
}

function readCode(text) {
  const found = text.toUpperCase().match(/[BCDFGHJKLMNPQRSTVWXZ2-9]{6}(?![A-Z0-9])/);
  return found ? found[0] : '';
}

function gameLink(code) {
  const link = new URL(location.href);
  link.search = '?game=' + code;
  link.hash = '';
  return link.toString();
}

function setAddress(code) {
  const link = new URL(location.href);
  if (code) link.searchParams.set('game', code);
  else link.searchParams.delete('game');
  history.replaceState(null, '', link);
}

function formatClock(ms) {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

function say(text, kind = 'error') {
  $('friendMessage').textContent = text;
  $('friendMessage').dataset.kind = kind;
}

const choice = name => document.querySelector('input[name="' + name + '"]:checked').value;

/* ---------- online games ---------- */

const gameRef = path => {
  const { fb, db } = getFirebase();
  return fb.ref(db, 'games/' + path);
};

async function createGame(side, minutes, increment, rematchOf = '', { open = true } = {}) {
  const { fb } = getFirebase();
  const code = newCode();
  await fb.set(gameRef(code), {
    host: account.user.uid,
    createdAt: fb.serverTimestamp(),
    minutes,
    increment,
    players: { [side]: { uid: account.user.uid, name: account.name } }
  });
  if (rematchOf) await fb.set(gameRef(rematchOf + '/rematch'), code);
  if (open) await openGame(code, { random: Boolean(online && online.random) });
  return code;
}

// random: the game came from matchmaking. Then a taken seat is an error, not a reason to watch.
async function openGame(code, { random = false } = {}) {
  const { fb, db } = getFirebase();
  closeGame();
  const snapshot = await fb.get(gameRef(code));
  if (!snapshot.exists()) {
    setAddress('');
    throw new Error('There is no game with the code ' + code + '. Check it with your friend.');
  }
  const data = snapshot.val();
  const uid = account.user.uid;
  const players = data.players;
  let side = ['w', 'b'].find(key => players[key] && players[key].uid === uid) || null;
  if (random && !side && data.startedAt) throw new Error('That opponent was already playing someone else.');
  if (!side && !data.startedAt) {
    side = players.w ? 'b' : 'w';
    try {
      await fb.update(gameRef(code), {
        ['players/' + side]: { uid, name: account.name },
        startedAt: fb.serverTimestamp()
      });
    } catch (error) {
      // Someone else took the seat a moment earlier, so watch instead.
      const again = await fb.get(gameRef(code));
      if (!again.exists() || !again.val().startedAt || random) throw error;
      side = null;
    }
  }

  const opened = { code, side, data: null, shown: false, stop: [], random };
  online = opened;
  setAddress(code);
  opened.stop.push(fb.onValue(gameRef(code), update => {
    if (online !== opened) return;
    if (!update.exists()) {
      closeGame();
      say('That game was cancelled.');
      return;
    }
    opened.data = update.val();
    showOnline();
  }, error => {
    console.error('Lost the game:', error);
    say('Could not load the game. Check that the latest database rules are published.');
  }));
  if (side) opened.stop.push(stayHere(fb, db, 'games/' + code + '/online/' + side));
}

function closeGame() {
  if (!online) return;
  const closing = online;
  online = null;
  closing.stop.forEach(stop => stop());
  setAddress('');
  document.title = pageTitle;
  if (closing.shown) {
    clearingTable = true;
    table.leaveMatch();
    clearingTable = false;
  }
  render();
}

function showOnline() {
  const { data, side, code } = online;
  if (!data.startedAt) {
    render();
    return;
  }
  if (search) endSearch();
  if (!online.shown) {
    online.shown = true;
    localStorage.setItem(LAST_GAME, code);
    table.startMatch({
      kind: 'online',
      sides: side ? [side] : [],
      names: { w: data.players.w.name, b: data.players.b.name },
      onMove: sendMove,
      onResign: resignOnline
    });
    say('');
    $('board').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  tick();
}

// Refresh everything that depends on the time as well as on the moves.
function tick() {
  if (!online || !online.shown) return;
  const state = judge(online.data, serverNow());
  online.state = state;
  table.setMoves(state.moves);
  table.setOver(state.over);
  if (state.over && localStorage.getItem(LAST_GAME) === online.code) localStorage.removeItem(LAST_GAME);
  if (state.over && online.side && !online.saved) {
    online.saved = true;
    rememberFriendGame({
      id: online.code,
      side: online.side,
      opponent: online.data.players[other[online.side]].name,
      result: !state.over.winner ? 'draw' : state.over.winner === online.side ? 'win' : 'loss',
      mate: state.over.text.startsWith('Checkmate'),
      moves: state.moves,
      completedAt: new Date().toISOString()
    });
  }
  document.title = document.hidden && !state.over && state.turn === online.side ? 'Your move! ' + pageTitle : pageTitle;
  render();
}
setInterval(() => {
  if (online && online.shown && online.data.minutes && !online.state.over) tick();
}, 250);
// Without a clock, still notice when the other player goes quiet.
setInterval(() => {
  if (online && online.shown) tick();
}, 5000);
document.addEventListener('visibilitychange', tick);

async function sendMove(move) {
  const { fb } = getFirebase();
  const n = table.moves.length - 1;
  try {
    await fb.set(gameRef(online.code + '/moves/' + n), {
      n,
      m: move.from + move.to + (move.promotion || ''),
      at: fb.serverTimestamp()
    });
  } catch (error) {
    console.error('Move refused:', error);
    say('That move did not go through, so it was taken back.');
    tick();
  }
}

let resignTimer = null;
function resetResign() {
  clearTimeout(resignTimer);
  resignTimer = null;
  $('resign').textContent = 'Resign';
}

async function resignOnline() {
  if (!resignTimer) {
    $('resign').textContent = 'Confirm resign';
    resignTimer = setTimeout(resetResign, 4000);
    return;
  }
  resetResign();
  await attempt(() => getFirebase().fb.set(gameRef(online.code + '/resign'), account.user.uid));
}

async function attempt(task) {
  say('');
  try {
    await task();
  } catch (error) {
    console.error(error);
    say(String(error.message).includes('PERMISSION_DENIED')
      ? 'Firebase refused that. Check that the latest database rules are published, then try again.'
      : error.message);
  }
  render();
}

/* ---------- playing someone random ---------- */

// Everyone looking for a game has an entry at lobby/<their uid>, refreshed every
// 20 seconds. The newer of two waiting players does the pairing: it creates a
// game, marks itself taken, then marks the older player taken with that game's
// code. Both marks are transactions, so a player can only be taken once. The
// older player sees the code under its own entry and joins.

const LOBBY_FRESH = 45000;
const HOST_WAIT = 15000;

const lobbyRef = path => {
  const { fb, db } = getFirebase();
  return fb.ref(db, 'lobby/' + path);
};

const waitingFor = (entry, minutes, increment, now) =>
  entry && !entry.game && entry.minutes === minutes && entry.increment === increment && now - entry.seen < LOBBY_FRESH;

async function startSearch(minutes, increment) {
  const { fb, db } = getFirebase();
  closeGame();
  stopSearch();
  const uid = account.user.uid;
  const mine = lobbyRef(uid);
  const looking = { minutes, increment, since: Date.now(), entries: {}, stop: [], busy: false, hosting: null };
  search = looking;
  const enter = () => fb.set(mine, { name: account.name, minutes, increment, at: fb.serverTimestamp(), seen: fb.serverTimestamp() });

  looking.stop.push(fb.onValue(fb.ref(db, '.info/connected'), state => {
    if (state.val() !== true || search !== looking) return;
    fb.onDisconnect(mine).remove();
    // Firebase may have removed the entry while the connection was down.
    fb.get(mine).then(entry => (entry.exists() ? null : enter())).catch(error => console.error(error));
  }));
  await enter();
  const timer = setInterval(() => {
    fb.update(mine, { seen: fb.serverTimestamp() }).catch(error => console.error('Could not stay in the queue:', error));
  }, 20000);
  looking.stop.push(() => clearInterval(timer));
  looking.stop.push(fb.onValue(lobbyRef(''), snapshot => {
    looking.entries = snapshot.val() || {};
    tryPairing(looking);
    render();
  }, error => {
    console.error(error);
    say('Could not look for players. Check that the latest database.rules.json is published.');
    stopSearch();
  }));
  looking.stop.push(fb.onValue(lobbyRef(uid + '/game'), snapshot => {
    looking.offered = snapshot.val();
    if (looking.offered && looking.offered !== looking.hosting) acceptPairing(looking, looking.offered);
  }));
  render();
}

// Joins the game that a newer player made for us.
async function acceptPairing(looking, code) {
  if (looking.busy || search !== looking) return;
  looking.busy = true;
  const { fb } = getFirebase();
  try {
    const game = (await fb.get(gameRef(code))).val();
    const host = game && (await fb.get(lobbyRef(game.host))).val();
    // Only join if the host is still here and still holding this game.
    if (!host || host.game !== code || serverNow() - host.seen > LOBBY_FRESH) throw new Error('The other player left.');
    await openGame(code, { random: true });
  } catch (error) {
    console.info('Pairing fell through:', error.message);
    if (search === looking) await fb.set(lobbyRef(account.user.uid + '/game'), null).catch(() => {});
  } finally {
    looking.busy = false;
  }
}

async function tryPairing(looking) {
  if (looking.busy || search !== looking || looking.hosting) return;
  const uid = account.user.uid;
  const me = looking.entries[uid];
  const now = serverNow();
  if (!me || me.game) return;
  const older = Object.entries(looking.entries)
    .filter(([id, entry]) => id !== uid && waitingFor(entry, looking.minutes, looking.increment, now) &&
      (entry.at < me.at || (entry.at === me.at && id < uid)))
    .sort(([, a], [, b]) => a.at - b.at);
  if (!older.length) return;

  looking.busy = true;
  const { fb } = getFirebase();
  let code = null;
  try {
    const side = crypto.getRandomValues(new Uint8Array(1))[0] % 2 ? 'w' : 'b';
    code = await createGame(side, looking.minutes, looking.increment, '', { open: false });
    looking.hosting = code;
    const claim = path => fb.runTransaction(lobbyRef(path), current => (current ? undefined : code))
      .then(result => result.committed, () => false);
    if (!(await claim(uid + '/game'))) throw new Error('Someone paired with us first.');
    for (const [id] of older) {
      if (search !== looking) return;
      if (await claim(id + '/game')) {
        await openGame(code, { random: true });
        setTimeout(() => giveUpHosting(looking, code), HOST_WAIT);
        return;
      }
    }
    await fb.set(lobbyRef(uid + '/game'), null);
    throw new Error('Everyone was taken.');
  } catch (error) {
    console.info('Pairing fell through:', error.message);
    if (code) await fb.remove(gameRef(code)).catch(() => {});
    if (looking.hosting === code) looking.hosting = null;
  } finally {
    looking.busy = false;
    // Someone may have paired with us while we were busy.
    if (looking.offered && looking.offered !== looking.hosting) acceptPairing(looking, looking.offered);
  }
}

// The other player never joined, so go back to looking.
async function giveUpHosting(looking, code) {
  if (search !== looking || looking.hosting !== code || (online && online.data && online.data.startedAt)) return;
  const { fb } = getFirebase();
  closeGame();
  looking.hosting = null;
  await fb.remove(gameRef(code)).catch(() => {});
  await fb.set(lobbyRef(account.user.uid + '/game'), null).catch(() => {});
  render();
  tryPairing(looking);
}

function endSearch() {
  const ended = search;
  search = null;
  if (!ended) return;
  ended.stop.forEach(stop => stop());
  const { fb } = getFirebase();
  const mine = lobbyRef(account.user.uid);
  fb.onDisconnect(mine).cancel().catch(() => {});
  fb.remove(mine).catch(() => {});
}

function stopSearch() {
  const stopped = search;
  if (!stopped) return;
  endSearch();
  if (stopped.hosting && online && online.code === stopped.hosting && !online.shown) {
    closeGame();
    getFirebase().fb.remove(gameRef(stopped.hosting)).catch(() => {});
  }
  render();
}

/* ---------- two players, one screen ---------- */

function startLocal() {
  closeGame();
  const names = { w: 'White', b: 'Black' };
  const settle = () => {
    const position = new window.Chess();
    table.moves.forEach(move => position.move({ from: move.slice(0, 2), to: move.slice(2, 4), promotion: move[4] || 'q' }));
    if (position.game_over()) {
      table.setOver(position.in_checkmate()
        ? { winner: other[position.turn()], text: 'Checkmate. ' + names[other[position.turn()]] + ' wins.' }
        : { winner: null, text: position.in_stalemate() ? 'Stalemate. The game is a draw.' : 'The game is a draw.' });
    } else {
      table.setOver(null);
    }
    if ($('turnBoard').checked && !position.game_over()) {
      setTimeout(() => { if (table.match && table.match.kind === 'local') table.setFlipped(position.turn() === 'b'); }, 320);
    }
    render();
  };
  table.startMatch({
    kind: 'local',
    sides: ['w', 'b'],
    names,
    onMove: settle,
    onUndo: settle,
    onResign: () => {
      const side = table.moves.length % 2 ? 'b' : 'w';
      table.setOver({ winner: other[side], text: names[side] + ' resigned. ' + names[other[side]] + ' wins.' });
      render();
    }
  });
  render();
}

/* ---------- screen ---------- */

const headings = {
  stockfish: ['Play Stockfish', 'You have the white pieces. Pick a strength and start.'],
  friend: ['Play a friend', 'Create a game and send the link, or type in a code.'],
  random: ['Play someone new', 'Pick a clock. You play the next person looking for the same one.'],
  local: ['Two players', 'Share this screen and take turns.']
};

const gates = {
  loading: ['Loading…'],
  signingOut: ['Signing out…'],
  unconfigured: ['Online games are not set up yet. Add your Firebase settings to firebase-config.js. You can still play two players on this screen.'],
  unavailable: ['Could not connect to Firebase. Check your internet connection and reload the page.'],
  signedOut: ['Sign in so your friend can see who they are playing.', 'Sign in'],
  needsName: ['Choose a username before you play.', 'Choose a username'],
  needsVerification: ['Verify your email address to play online.', 'Finish verifying']
};

function showPart(id, visible) {
  if ($(id).hidden === visible) $(id).hidden = !visible;
}

function setText(id, text) {
  if ($(id).textContent !== text) $(id).textContent = text;
}

function render() {
  const match = table.match;
  const friend = opponent === 'friend';
  const random = opponent === 'random';
  const needsAccount = friend || random;
  const ready = account.status === 'ready';
  const waiting = Boolean(online && online.data && !online.data.startedAt);
  const playing = Boolean(online && online.shown);

  card.dataset.opponent = opponent;
  card.dataset.match = match ? (match.over ? 'over' : 'live') : 'none';
  card.dataset.matchKind = match ? match.kind : 'none';
  setText('board-title', headings[opponent][0]);
  setText('playIntro', headings[opponent][1]);
  document.querySelectorAll('[data-pick-opponent]').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.pickOpponent === opponent));
  });

  showPart('friendGate', needsAccount && !ready);
  if (needsAccount && !ready) {
    const [text, button] = gates[account.status];
    setText('friendGateText', wantedCode && button ? 'You have been invited to a game. ' + text : random ? text.replace('so your friend can see who they are playing', 'to play people online') : text);
    showPart('friendGateButton', Boolean(button));
    setText('friendGateButton', button || '');
  }
  showPart('friendSetup', friend && ready && !waiting && !playing);
  const last = localStorage.getItem(LAST_GAME);
  showPart('returnGame', Boolean(last) && friend);
  if (last) setText('returnGame', 'Return to game ' + last);

  showPart('friendWaiting', friend && waiting && !online.random);
  renderRandom(random && ready, playing);
  if (waiting) {
    const side = online.side;
    setText('waitingCode', online.code);
    setText('waitingDetails', 'You play ' + colour[side] + '. ' + clockName(online.data.minutes, online.data.increment) + '.');
    showPart('shareLink', typeof navigator.share === 'function');
  }

  if (random && !match) {
    setText('turn', search ? 'Looking' : 'No game yet');
    setText('status', search ? 'The game starts as soon as someone is found.' : 'Pick a clock, then find an opponent.');
  }
  if (friend && !match) {
    setText('turn', waiting ? 'Waiting' : 'No game yet');
    setText('status', waiting ? 'The game starts when your friend joins.' : 'Create a game, or join one with a code.');
  }

  showPart('localSetup', opponent === 'local');
  setText('startLocal', match && match.kind === 'local' ? 'Start again' : 'Start game');

  showPart('friendActions', playing);
  showPart('playerTop', Boolean(match));
  showPart('playerBottom', Boolean(match));
  if (match) {
    const black = $('board').firstElementChild && $('board').firstElementChild.dataset.square === 'h1';
    renderPlayer('playerBottom', black ? 'b' : 'w', match);
    renderPlayer('playerTop', black ? 'w' : 'b', match);
  }
  if (playing) renderActions();
  peekLobby(random && ready && !search && !playing);
}

function renderRandom(show, playing) {
  showPart('randomSetup', show && !search && !playing);
  showPart('randomSearching', show && Boolean(search) && !playing);
  if (!show) return;
  const now = serverNow();
  const entries = search ? search.entries : lobbyCache;
  document.querySelectorAll('input[name="randomClock"]').forEach(input => {
    const [minutes, increment] = input.value.split('+').map(Number);
    const count = Object.entries(entries).filter(([id, entry]) =>
      id !== account.user.uid && waitingFor(entry, minutes, increment, now)).length;
    const label = input.closest('label').querySelector('small');
    const text = count ? count + ' waiting' : 'Nobody waiting';
    if (label.textContent !== text) label.textContent = text;
  });
  if (search) {
    const seconds = Math.floor((Date.now() - search.since) / 1000);
    setText('lookingTime', Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0'));
    setText('lookingDetails', clockName(search.minutes, search.increment) + '. ' + (search.hosting
      ? 'Found someone. Starting the game…'
      : 'Keep this page open. You play the next person who looks.'));
  }
}

// Queue counts are shown before you start looking too.
let lobbyCache = {};
let stopLobbyPeek = null;
function peekLobby(on) {
  if (on && !stopLobbyPeek && account.status === 'ready') {
    const { fb } = getFirebase();
    stopLobbyPeek = fb.onValue(lobbyRef(''), snapshot => { lobbyCache = snapshot.val() || {}; render(); }, () => {});
  } else if (!on && stopLobbyPeek) {
    stopLobbyPeek();
    stopLobbyPeek = null;
  }
}

function renderPlayer(id, side, match) {
  const strip = $(id);
  const state = match.kind === 'online' && online ? online.state : null;
  const data = state ? online.data : null;
  const here = !data || isHere((data.online || {})[side]);
  strip.dataset.side = side;
  strip.dataset.here = String(here);
  const turn = state ? state.turn : table.moves.length % 2 ? 'b' : 'w';
  strip.dataset.turn = String(!match.over && turn === side);
  const name = match.names[side] + (data && side === online.side ? ' (you)' : '') + (here ? '' : ', away');
  const label = strip.querySelector('strong');
  if (label.textContent !== name) label.textContent = name;
  const clock = strip.querySelector('time');
  clock.hidden = !(data && data.minutes);
  if (!clock.hidden) {
    const text = formatClock(state.left[side]);
    if (clock.textContent !== text) clock.textContent = text;
    clock.dataset.low = String(state.left[side] < 30000);
  }
}

function renderActions() {
  const { state, side, data } = online;
  const theirOffer = state.offer && state.offer !== side;
  showPart('drawButton', Boolean(side) && !state.over);
  $('drawButton').disabled = state.moves.length === 0 || state.offer === side;
  setText('drawButton', theirOffer ? 'Accept draw' : state.offer === side ? 'Draw offered' : 'Offer draw');
  showPart('rematchButton', Boolean(side && state.over));
  showPart('newOpponent', Boolean(online.random && side && state.over));
  setText('rematchButton', data.rematch ? 'Join the rematch' : 'Rematch');
  const them = side && data.players[other[side]].name;
  setText('friendActionsText', !side
    ? 'You are watching this game.'
    : theirOffer
      ? them + ' offers a draw. Accept it, or play on.'
      : state.over && data.rematch
        ? them + ' wants to play again.'
        : clockName(data.minutes, data.increment) + '. Game ' + online.code + '.');
  if (state.over && resignTimer) resetResign();
}

function pickOpponent(next) {
  if (next === opponent) return;
  if (opponent === 'random') stopSearch();
  if (online && !online.shown && next !== 'friend') closeGame();
  opponent = next;
  say('');
  if (next === 'stockfish' && (table.match || needsNewGame)) $('newGame').click();
  else if (next === 'local') startLocal();
  else if (table.match && table.match.kind === 'local') table.leaveMatch();
  render();
  table.refresh();
}

async function joinWanted() {
  if (!wantedCode || account.status !== 'ready') return;
  const code = wantedCode;
  wantedCode = '';
  await attempt(() => openGame(code));
}

function join(code) {
  wantedCode = code;
  opponent = 'friend';
  if (table.match && table.match.kind === 'local') table.leaveMatch();
  render();
  table.refresh();
  joinWanted();
}

/* ---------- buttons ---------- */

document.querySelectorAll('[data-pick-opponent]').forEach(button => {
  button.addEventListener('click', () => {
    pickOpponent(button.dataset.pickOpponent);
    if (button.hasAttribute('data-go')) card.scrollIntoView({ behavior: 'smooth' });
  });
});

$('friendGateButton').addEventListener('click', () => openAccount('signin'));
$('createForm').addEventListener('submit', event => {
  event.preventDefault();
  const picked = choice('side');
  const side = picked === 'random' ? (crypto.getRandomValues(new Uint8Array(1))[0] % 2 ? 'w' : 'b') : picked;
  const [minutes, increment] = choice('clock').split('+').map(Number);
  attempt(() => createGame(side, minutes, increment));
});
$('joinForm').addEventListener('submit', event => {
  event.preventDefault();
  const code = readCode($('joinCode').value);
  if (!code) {
    say('A game code has 6 letters and numbers, like BK7M2R.');
    return;
  }
  $('joinCode').value = '';
  join(code);
});
$('returnGame').addEventListener('click', () => join(localStorage.getItem(LAST_GAME)));
$('copyLink').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(gameLink(online.code));
    say('Link copied. Send it to your friend.', 'ok');
  } catch (error) {
    console.error(error);
    say('Could not copy. Give your friend the code instead.');
  }
});
$('shareLink').addEventListener('click', () => {
  navigator.share({ title: 'Chess game', text: 'Play chess with me', url: gameLink(online.code) }).catch(() => {});
});
$('inviteChat').addEventListener('click', () => attempt(async () => {
  await sendMessage('Who wants to play me? ' + clockName(online.data.minutes, online.data.increment) + ', code ' + online.code);
  say('Posted in the chat.', 'ok');
  $('inviteChat').disabled = true;
  setTimeout(() => { $('inviteChat').disabled = false; }, 15000);
}));
$('cancelGame').addEventListener('click', () => attempt(async () => {
  const code = online.code;
  closeGame();
  await getFirebase().fb.remove(gameRef(code));
}));
$('drawButton').addEventListener('click', () => attempt(() =>
  getFirebase().fb.set(gameRef(online.code + '/draw/' + online.side), online.state.moves.length)));
$('rematchButton').addEventListener('click', () => attempt(async () => {
  const { data, side, code } = online;
  if (data.rematch) await openGame(data.rematch);
  else await createGame(other[side], data.minutes, data.increment, code);
}));
$('leaveGame').addEventListener('click', () => closeGame());
$('findGame').addEventListener('click', () => {
  const [minutes, increment] = choice('randomClock').split('+').map(Number);
  attempt(() => startSearch(minutes, increment));
});
$('stopLooking').addEventListener('click', () => stopSearch());
$('newOpponent').addEventListener('click', () => {
  const { minutes, increment } = online.data;
  attempt(() => startSearch(minutes, increment));
});
// Keep the waiting time and the queue counts current.
setInterval(() => { if (opponent === 'random') render(); }, 1000);
$('startLocal').addEventListener('click', startLocal);
$('flip').addEventListener('click', render);

// The board was taken over by a puzzle, a lesson or a Stockfish game.
document.addEventListener('match:left', () => {
  needsNewGame = true;
  if (clearingTable) return;
  stopSearch();
  resetResign();
  if (online && online.shown) {
    online.shown = false;
    closeGame();
  } else if (opponent === 'local') {
    opponent = 'stockfish';
  }
  render();
});
document.addEventListener('click', event => {
  if (event.target.closest('#newGame')) needsNewGame = false;
  if (event.target.closest('#newGame, #startPuzzle, #previousPuzzle, #nextPuzzle, #startDailyLesson, #quickNextLesson, .lesson .button')) stopSearch();
  if (event.target.closest('#newGame, #startPuzzle, #previousPuzzle, #nextPuzzle, #startDailyLesson, #quickNextLesson, .lesson .button') && opponent !== 'stockfish') {
    opponent = 'stockfish';
    render();
  }
});
document.addEventListener('game:join', event => join(event.detail));

onAccount(next => {
  account = next;
  if (account.status !== 'ready') {
    if (search) stopSearch();
    if (online) closeGame();
  }
  render();
  joinWanted();
});
if (wantedCode) join(wantedCode);
