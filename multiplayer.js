// Games between two people: online through Firebase (a friend or a random
// player), or sharing one screen.
import { getFirebase, onAccount, openAccount } from './firebase-auth.js';
import { sendMessage } from './chat.js';
import { clockName, judge, other } from './game-state.js';
import { rememberFriendGame } from './reel-stats.js';

const $ = id => document.getElementById(id);
const table = window.chessTable;
const card = $('play');
const colour = { w: 'White', b: 'Black' };
const LAST_GAME = 'nbaChessLastGame';
const pageTitle = document.title;

let account = { status: 'loading', user: null, name: '' };
let opponent = 'stockfish'; // stockfish, random, friend or local
let online = null;          // { code, data, side, stop, shown } while an online game is open
let seek = null;            // { minutes, increment, code, stop, busy } while looking for a random player
let serverOffset = 0;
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

async function createGame(side, minutes, increment, rematchOf = '') {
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
  await openGame(code);
}

async function openGame(code) {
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
      if (!again.exists() || !again.val().startedAt) throw error;
      side = null;
    }
  }

  const opened = { code, side, data: null, shown: false, stop: [] };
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
  opened.stop.push(fb.onValue(fb.ref(db, '.info/serverTimeOffset'), offset => { serverOffset = offset.val() || 0; }));
  if (side) {
    const mark = gameRef(code + '/online/' + side);
    opened.stop.push(fb.onValue(fb.ref(db, '.info/connected'), state => {
      if (state.val() !== true) return;
      fb.onDisconnect(mark).remove();
      fb.set(mark, true).catch(error => console.error('Could not show you as online:', error));
    }));
    opened.stop.push(() => fb.remove(mark).catch(() => {}));
  }
}

/* ---------- playing a random player ----------
 *
 * Someone who wants a random game opens an ordinary game and lists it in
 * "lobby". Someone else who picked the same time sits down at the oldest
 * listed game, which starts it, exactly like joining a friend's code.
 *
 * Two people searching at the same moment would each open a game and miss each
 * other. To prevent that, a searcher sits down at any game listed before its
 * own, and never at a newer one. The oldest searcher just waits, so someone
 * always ends up sitting at someone else's game.
 */

const lobbyRef = path => {
  const { fb, db } = getFirebase();
  return fb.ref(db, 'lobby' + (path ? '/' + path : ''));
};

const isOlder = (code, entry, than) => entry.at < than.at || (entry.at === than.at && code < than.code);

// Codes of games where someone is waiting for the same time, oldest first.
function waitingPlayers(entries, minutes, increment, than = null) {
  return Object.entries(entries || {})
    .filter(([code, entry]) => entry
      && entry.uid !== account.user.uid
      && entry.minutes === minutes
      && entry.increment === increment
      && (!than || isOlder(code, entry, than)))
    .sort(([codeA, a], [codeB, b]) => a.at - b.at || (codeA < codeB ? -1 : 1))
    .map(([code]) => code);
}

// Sit down at someone's waiting game. Returns false when it was taken or has gone.
async function takeSeat(code) {
  const { fb } = getFirebase();
  const snapshot = await fb.get(gameRef(code));
  const data = snapshot.exists() ? snapshot.val() : null;
  if (!data || data.startedAt) {
    fb.remove(lobbyRef(code)).catch(() => {}); // a stale listing
    return false;
  }
  if (data.host === account.user.uid || (data.players.w && data.players.b)) return false;
  const side = data.players.w ? 'b' : 'w';
  try {
    await fb.update(gameRef(code), {
      ['players/' + side]: { uid: account.user.uid, name: account.name },
      startedAt: fb.serverTimestamp()
    });
  } catch (error) {
    return false; // someone else sat down a moment earlier
  }
  fb.remove(lobbyRef(code)).catch(() => {});
  return true;
}

async function sitAtOneOf(codes) {
  for (const code of codes) {
    if (await takeSeat(code)) {
      await openGame(code);
      return true;
    }
  }
  return false;
}

function stopWatching(search) {
  search.stop.splice(0).forEach(stop => stop());
}

function dropSeek() {
  if (!seek) return;
  const done = seek;
  seek = null;
  stopWatching(done);
}

// Remove the listing and the game of a search that is over. Safe to repeat.
// If someone sat down at the game in the very moment we gave up, the game can
// no longer be deleted, so resign it. Otherwise they would wait for us forever.
async function discard(code) {
  if (!code) return;
  const { fb } = getFirebase();
  await fb.remove(lobbyRef(code)).catch(() => {});
  try {
    await fb.remove(gameRef(code));
  } catch (error) {
    const snapshot = await fb.get(gameRef(code)).catch(() => null);
    if (snapshot && snapshot.exists() && snapshot.val().startedAt) {
      await fb.set(gameRef(code + '/resign'), account.user.uid).catch(() => {});
    }
  }
}

async function findPlayer(minutes, increment) {
  const { fb } = getFirebase();
  const search = { minutes, increment, code: '', stop: [], busy: false };
  seek = search;
  try {
    if (online && online.data && !online.data.startedAt) {
      // An invite for a friend that nobody joined. Close it before starting a new search.
      const unused = online.code;
      closeGame();
      fb.remove(gameRef(unused)).catch(() => {});
    } else {
      closeGame();
    }
    render();

    const lobby = await fb.get(lobbyRef());
    if (await sitAtOneOf(waitingPlayers(lobby.val(), minutes, increment))) {
      if (seek === search) dropSeek();
      return;
    }
    if (seek !== search) return; // stopped while looking
    await hostSearch(search);
  } catch (error) {
    if (seek === search) {
      dropSeek();
      discard(search.code);
    }
    throw error;
  }
}

// Nobody is waiting yet, so open a game and wait for someone to sit down.
async function hostSearch(search) {
  const { fb } = getFirebase();
  const uid = account.user.uid;
  const side = crypto.getRandomValues(new Uint8Array(1))[0] % 2 ? 'w' : 'b';
  const code = newCode();
  search.code = code;
  await fb.set(gameRef(code), {
    host: uid,
    createdAt: fb.serverTimestamp(),
    minutes: search.minutes,
    increment: search.increment,
    players: { [side]: { uid, name: account.name } }
  });
  if (seek !== search) return discard(code);
  await fb.set(lobbyRef(code), {
    uid,
    name: account.name,
    minutes: search.minutes,
    increment: search.increment,
    at: fb.serverTimestamp()
  });
  // If this browser goes away, the listing goes with it. The game itself is
  // never removed this way, because that would also delete a game in progress.
  fb.onDisconnect(lobbyRef(code)).remove().catch(() => {});
  await openGame(code);
  if (seek !== search) {
    closeGame();
    return discard(code);
  }
  search.stop.push(fb.onValue(lobbyRef(), snapshot => lobbyChanged(search, snapshot.val() || {}), error => {
    console.error('Lost the lobby:', error);
    say('Could not look for players. Check that the latest database rules are published.');
  }));
}

function lobbyChanged(search, entries) {
  if (seek !== search || search.busy || !search.code) return;
  const mine = entries[search.code];
  if (!mine) return; // our own listing has not arrived yet
  const older = waitingPlayers(entries, search.minutes, search.increment, { code: search.code, at: mine.at });
  if (!older.length) return;
  search.busy = true;
  moveToOlderGame(search, older).catch(error => {
    console.error(error);
    say('Could not match you with a player. Try again.');
  });
}

// Someone started waiting before us. Give up our game and sit at theirs.
async function moveToOlderGame(search, older) {
  const { fb } = getFirebase();
  const ours = search.code;
  // Leave the lobby first, then stop watching our own game so deleting it
  // does not show a "cancelled" message.
  // (It may already be gone if someone just sat down at our game.)
  await fb.remove(lobbyRef(ours)).catch(() => {});
  closeGame();
  try {
    await fb.remove(gameRef(ours));
  } catch (error) {
    // Someone sat down at our game in the meantime. Play them instead.
    await openGame(ours);
    return;
  }
  stopWatching(search);
  if (seek !== search) return; // stopped while we were moving
  if (await sitAtOneOf(older)) {
    if (seek === search) dropSeek();
    return;
  }
  // Every older game was taken first. Start again from the top.
  await findPlayer(search.minutes, search.increment);
}

async function cancelSearch() {
  const cancelled = seek;
  if (!cancelled) return;
  dropSeek();
  if (online && online.code === cancelled.code) closeGame();
  render();
  await discard(cancelled.code);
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
  if (!online.shown) {
    online.shown = true;
    if (seek && seek.code === code) {
      // Someone sat down at the game we were waiting in. The search is over.
      dropSeek();
      getFirebase().fb.remove(lobbyRef(code)).catch(() => {});
    }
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
  const state = judge(online.data, Date.now() + serverOffset);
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
  random: ['Play a random player', 'Pick a time and we will find someone who is looking for a game.'],
  friend: ['Play a friend', 'Create a game and send the link, or type in a code.'],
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
  const social = friend || random; // both play through Firebase
  const ready = account.status === 'ready';
  const waiting = Boolean(online && online.data && !online.data.startedAt);
  const playing = Boolean(online && online.shown);
  const searching = Boolean(seek) && !playing;

  card.dataset.opponent = opponent;
  card.dataset.searching = String(searching);
  card.dataset.match = match ? (match.over ? 'over' : 'live') : 'none';
  card.dataset.matchKind = match ? match.kind : 'none';
  setText('board-title', headings[opponent][0]);
  setText('playIntro', headings[opponent][1]);
  document.querySelectorAll('[data-pick-opponent]').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.pickOpponent === opponent));
  });

  showPart('friendGate', social && !ready);
  if (social && !ready) {
    const [text, button] = gates[account.status];
    setText('friendGateText', friend && wantedCode && button
      ? 'You have been invited to a game. ' + text
      : random ? text.replace('your friend', 'your opponent') : text);
    showPart('friendGateButton', Boolean(button));
    setText('friendGateButton', button || '');
  }
  showPart('friendSetup', friend && ready && !waiting && !playing);
  showPart('randomSetup', random && ready && !searching && !playing);
  showPart('randomSearching', random && ready && searching);
  if (searching) setText('searchDetails', 'Time: ' + clockName(seek.minutes, seek.increment) + '.');
  const last = localStorage.getItem(LAST_GAME);
  showPart('returnGame', Boolean(last) && friend);
  if (last) setText('returnGame', 'Return to game ' + last);

  showPart('friendWaiting', friend && waiting);
  if (waiting) {
    const side = online.side;
    setText('waitingCode', online.code);
    setText('waitingDetails', 'You play ' + colour[side] + '. ' + clockName(online.data.minutes, online.data.increment) + '.');
    showPart('shareLink', typeof navigator.share === 'function');
  }

  if (friend && !match) {
    setText('turn', waiting ? 'Waiting' : 'No game yet');
    setText('status', waiting ? 'The game starts when your friend joins.' : 'Create a game, or join one with a code.');
  }
  if (random && !match) {
    setText('turn', searching ? 'Searching' : 'No game yet');
    setText('status', searching ? 'The game starts as soon as someone joins.' : 'Pick a time, then find a player.');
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
}

function renderPlayer(id, side, match) {
  const strip = $(id);
  const state = match.kind === 'online' && online ? online.state : null;
  const data = state ? online.data : null;
  const here = !data || Boolean(data.online && data.online[side]);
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
  if (seek) cancelSearch(); // leaving the screen stops the search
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
  if (seek) cancelSearch();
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
$('randomForm').addEventListener('submit', event => {
  event.preventDefault();
  const [minutes, increment] = choice('randomClock').split('+').map(Number);
  attempt(() => findPlayer(minutes, increment));
});
$('cancelSearch').addEventListener('click', () => attempt(cancelSearch));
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
$('startLocal').addEventListener('click', startLocal);
$('flip').addEventListener('click', render);

// The board was taken over by a puzzle, a lesson or a Stockfish game.
document.addEventListener('match:left', () => {
  needsNewGame = true;
  if (clearingTable) return;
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
  if (event.target.closest('#newGame, #startPuzzle, #previousPuzzle, #nextPuzzle, #startDailyLesson, #quickNextLesson, .lesson .button') && opponent !== 'stockfish') {
    if (seek) cancelSearch();
    opponent = 'stockfish';
    render();
  }
});
document.addEventListener('game:join', event => join(event.detail));

onAccount(next => {
  account = next;
  if (account.status !== 'ready') {
    if (seek) dropSeek();
    if (online) closeGame();
  }
  render();
  joinWanted();
});
if (wantedCode) join(wantedCode);
