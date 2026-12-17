// Live chat, stored in Firebase Realtime Database.
import { getFirebase, onAccount, openAccount } from './firebase-auth.js';
import { hasBlockedWord } from './word-filter.js';

const HISTORY = 50;
const MAX_LENGTH = 280;
const $ = id => document.getElementById(id);
const panel = $('chatPanel');
const list = $('chatMessages');

let me = null;
let isAdmin = false;
let unread = 0;
let stopListening = [];
let connectionRef = null;

/* ---------- panel ---------- */

function openChat() {
  panel.dataset.open = 'true';
  panel.inert = false;
  $('chatToggle').setAttribute('aria-expanded', 'true');
  unread = 0;
  renderUnread();
  list.scrollTop = list.scrollHeight;
  if (me) $('chatMessage').focus({ preventScroll: true });
}

function closeChat() {
  panel.dataset.open = 'false';
  panel.inert = true;
  $('chatToggle').setAttribute('aria-expanded', 'false');
}

const isOpen = () => panel.dataset.open === 'true';

function renderUnread() {
  $('chatUnread').hidden = unread === 0;
  $('chatUnread').textContent = unread > 9 ? '9+' : String(unread);
}

function setStatus(text, kind = 'normal') {
  $('chatStatus').textContent = text;
  $('chatStatus').dataset.kind = kind;
}

function setOnline(count) {
  $('chatPresence').textContent = count === null ? 'Offline' : count + ' online';
  $('chatPresence').dataset.online = String(count !== null);
}

/* ---------- messages ---------- */

function messageElement(key, message) {
  const item = document.createElement('li');
  item.className = 'chat-message';
  item.dataset.key = key;
  item.dataset.mine = String(message.uid === me.uid);

  const meta = document.createElement('div');
  meta.className = 'chat-meta';
  const name = document.createElement('strong');
  name.textContent = message.name;
  const time = document.createElement('time');
  const sent = new Date(message.at);
  time.dateTime = sent.toISOString();
  time.textContent = sent.toLocaleString([], sent.toDateString() === new Date().toDateString()
    ? { hour: 'numeric', minute: '2-digit' }
    : { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  meta.append(name, time);

  const text = document.createElement('p');
  text.textContent = message.text;
  item.append(meta, text);

  // An invite posted by multiplayer.js, such as "5 min, code BK7M2R".
  const invite = message.text.match(/, code ([BCDFGHJKLMNPQRSTVWXZ2-9]{6})$/);
  if (invite && message.uid !== me.uid) {
    const play = document.createElement('button');
    play.type = 'button';
    play.className = 'button button-primary button-small';
    play.textContent = 'Join game';
    play.addEventListener('click', () => {
      closeChat();
      document.dispatchEvent(new CustomEvent('game:join', { detail: invite[1] }));
    });
    item.append(play);
  }

  if (isAdmin) {
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'chat-remove';
    remove.textContent = 'Remove';
    remove.addEventListener('click', async () => {
      const { fb, db } = getFirebase();
      try {
        await fb.remove(fb.ref(db, 'messages/' + key));
      } catch (error) {
        console.error('Could not remove the message:', error);
        setStatus('That message could not be removed.', 'error');
      }
    });
    meta.append(remove);
  }
  return item;
}

function addMessage(snapshot, previousKey, startedAt) {
  const message = snapshot.val();
  if (!message || typeof message.text !== 'string' || typeof message.at !== 'number') return;
  const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
  const element = messageElement(snapshot.key, message);
  const previous = previousKey && list.querySelector('[data-key="' + CSS.escape(previousKey) + '"]');
  if (previous) previous.after(element);
  else if (previousKey) list.append(element);
  else list.prepend(element);

  if (nearBottom || message.uid === me.uid) list.scrollTop = list.scrollHeight;
  if (!isOpen() && message.uid !== me.uid && message.at > startedAt) {
    unread += 1;
    renderUnread();
  }
}

export async function sendMessage(text) {
  if (!me) throw new Error('Join the chat first.');
  const { fb, db } = getFirebase();
  const key = fb.push(fb.ref(db, 'messages')).key;
  await fb.update(fb.ref(db), {
    ['messages/' + key]: { uid: me.uid, name: me.name, text, at: fb.serverTimestamp() },
    ['lastSent/' + me.uid]: fb.serverTimestamp()
  });
}

async function banMyself() {
  const { fb, db } = getFirebase();
  await fb.set(fb.ref(db, 'bans/' + me.uid), {
    at: fb.serverTimestamp(),
    reason: 'Swearing in chat'
  });
}

/* ---------- connecting ---------- */

function leave() {
  stopListening.forEach(stop => stop());
  stopListening = [];
  if (connectionRef) {
    const { fb } = getFirebase();
    fb.remove(connectionRef).catch(() => {});
    connectionRef = null;
  }
  me = null;
  isAdmin = false;
  unread = 0;
  renderUnread();
  list.replaceChildren();
  setOnline(null);
  $('chatRoom').hidden = true;
  $('chatGate').hidden = false;
}

function showGate(text, button = '', view = 'signin') {
  $('chatGateText').textContent = text;
  $('chatGateButton').hidden = !button;
  $('chatGateButton').textContent = button;
  $('chatGateButton').onclick = () => openAccount(view);
}

async function join(account) {
  const { fb, db } = getFirebase();
  me = { uid: account.user.uid, name: account.name };
  const current = me;
  $('chatGate').hidden = true;
  $('chatRoom').hidden = false;
  setStatus('Connecting…');

  isAdmin = account.isAdmin;

  stopListening.push(fb.onValue(fb.ref(db, 'bans/' + me.uid), snapshot => {
    if (!snapshot.exists()) return;
    leave();
    showGate('This account is banned from chat. Reason: ' + snapshot.val().reason + '.');
  }));

  stopListening.push(fb.onValue(fb.ref(db, 'settings/chatPaused'), snapshot => {
    const paused = snapshot.val() === true;
    const locked = paused && !isAdmin;
    $('chatMessage').disabled = locked;
    $('chatSend').disabled = locked;
    $('chatMessage').placeholder = locked ? 'Chat is paused' : 'Write a message';
    $('chatPaused').hidden = !paused;
  }));

  stopListening.push(fb.onValue(fb.ref(db, '.info/connected'), snapshot => {
    if (snapshot.val() !== true) {
      setOnline(null);
      setStatus('Connecting…');
      return;
    }
    setStatus('');
    connectionRef = fb.push(fb.ref(db, 'presence/' + current.uid));
    fb.onDisconnect(connectionRef).remove();
    fb.set(connectionRef, true).catch(error => console.error('Could not show you as online:', error));
  }));

  stopListening.push(fb.onValue(fb.ref(db, 'presence'), snapshot => {
    setOnline(Math.max(1, snapshot.size));
  }));

  const recent = fb.query(fb.ref(db, 'messages'), fb.orderByKey(), fb.limitToLast(HISTORY));
  const startedAt = Date.now();
  stopListening.push(fb.onChildAdded(recent,
    (snapshot, previousKey) => addMessage(snapshot, previousKey, startedAt),
    error => {
      console.error('Chat could not load:', error);
      setStatus('Chat could not load. Check that the database rules are published.', 'error');
    }));
  stopListening.push(fb.onChildRemoved(recent, snapshot => {
    const element = list.querySelector('[data-key="' + CSS.escape(snapshot.key) + '"]');
    if (element) element.remove();
  }));
}

onAccount(account => {
  leave();
  const gates = {
    loading: ['Loading chat…'],
    signingOut: ['Signing out…'],
    unconfigured: ['Chat is not set up yet. Add your Firebase settings to firebase-config.js to turn it on.'],
    unavailable: ['Chat could not connect to Firebase. Check your internet connection, and that the database rules are published, then reload.'],
    signedOut: ['Sign in to read the chat and talk to other players.', 'Sign in'],
    needsName: ['Choose a username before you join the chat.', 'Choose a username'],
    needsVerification: ['Verify your email address to join the chat.', 'Finish verifying']
  };
  if (account.status === 'ready') {
    join(account).catch(error => {
      console.error('Could not join chat:', error);
      setStatus('Could not join the chat. Reload the page to try again.', 'error');
    });
  } else {
    showGate(...gates[account.status]);
  }
});

$('chatSendForm').addEventListener('submit', async event => {
  event.preventDefault();
  const input = $('chatMessage');
  const text = input.value.trim();
  if (!text || !me) return;
  if (text.length > MAX_LENGTH) {
    setStatus('Messages can be up to 280 characters.', 'error');
    return;
  }
  $('chatSend').disabled = true;
  try {
    if (hasBlockedWord(text)) {
      input.value = '';
      await banMyself();
      return;
    }
    await sendMessage(text);
    input.value = '';
    setStatus('');
  } catch (error) {
    console.error('Could not send the message:', error);
    setStatus('That did not send. Wait two seconds between messages, then try again.', 'error');
  } finally {
    $('chatSend').disabled = input.disabled;
    if (me) input.focus();
  }
});

$('chatToggle').addEventListener('click', () => (isOpen() ? closeChat() : openChat()));
document.querySelectorAll('[data-open-chat]').forEach(button => button.addEventListener('click', openChat));
$('chatClose').addEventListener('click', () => {
  closeChat();
  $('chatToggle').focus();
});
document.addEventListener('chat:open', openChat);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && isOpen() && !$('authDialog').open) closeChat();
});
