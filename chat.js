'use strict';

const chatById = id => document.getElementById(id);
let chatUser = null;
let chatSocket = null;
let manualChatClose = false;
let banNoticeShown = false;
let reconnectDelay = 1000;
let reconnectTimer = null;

function setChatStatus(message, isError = false) {
  const status = chatById('chatStatus');
  status.textContent = message;
  status.dataset.state = isError ? 'error' : 'normal';
}

function setAuthError(message) {
  chatById('error').textContent = message;
}

function setChatPresence(online) {
  const presence = chatById('chatPresence');
  presence.textContent = online ? online + ' online' : 'Offline';
  presence.dataset.online = String(online > 0);
}

function setSignedOut(message, isError = false) {
  chatUser = null;
  chatById('chatRoom').hidden = true;
  chatById('chatAuthForm').hidden = false;
  chatById('chatMessages').replaceChildren();
  setChatPresence(0);
  setChatStatus(message, isError);
}

function renderChatMessage(message) {
  if (!message || typeof message.username !== 'string' ||
      typeof message.text !== 'string' || typeof message.sentAt !== 'string') {
    return;
  }
  const item = document.createElement('li');
  item.className = 'chat-message';
  const meta = document.createElement('div');
  meta.className = 'chat-message-meta';
  const username = document.createElement('strong');
  username.textContent = message.username;
  const time = document.createElement('time');
  const date = new Date(message.sentAt);
  time.dateTime = Number.isNaN(date.getTime()) ? '' : date.toISOString();
  time.textContent = Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  meta.append(username, time);
  const text = document.createElement('p');
  text.textContent = message.text;
  item.append(meta, text);
  chatById('chatMessages').append(item);
  chatById('chatMessages').scrollTop = chatById('chatMessages').scrollHeight;
}

function socketAddress() {
  const address = new URL('/chat', window.location.href);
  address.protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return address.toString();
}

function connectChat() {
  if (!chatUser || manualChatClose || chatSocket) return;
  setChatStatus('Connecting to live chat…');
  let socket;
  try {
    socket = new WebSocket(socketAddress());
  } catch (error) {
    console.error('Could not open live chat:', error);
    setChatStatus('Could not connect to live chat. Check that the server is running.', true);
    return;
  }
  chatSocket = socket;

  socket.addEventListener('open', () => {
    reconnectDelay = 1000;
    setChatStatus('Connected. Be respectful—swearing permanently bans the account.');
  });
  socket.addEventListener('message', event => {
    let payload;
    try {
      payload = JSON.parse(event.data);
    } catch (error) {
      console.error('Live chat returned invalid data:', error);
      setChatStatus('Received an unreadable chat update.', true);
      return;
    }

    if (payload.type === 'history' && Array.isArray(payload.messages)) {
      chatById('chatMessages').replaceChildren();
      payload.messages.forEach(renderChatMessage);
      setChatPresence(Number(payload.online) || 0);
    } else if (payload.type === 'message') {
      renderChatMessage(payload.message);
    } else if (payload.type === 'presence') {
      setChatPresence(Number(payload.online) || 0);
    } else if (payload.type === 'error') {
      setChatStatus(payload.message || 'Chat message could not be sent.', true);
    } else if (payload.type === 'banned') {
      banNoticeShown = true;
      setSignedOut(payload.message || 'This account has been permanently banned from chat.', true);
    }
  });
  socket.addEventListener('close', event => {
    if (chatSocket === socket) chatSocket = null;
    if (banNoticeShown || event.code === 4003) {
      banNoticeShown = false;
      setSignedOut('This account is permanently banned from chat for swearing.', true);
      return;
    }
    if (manualChatClose || !chatUser) return;
    if (event.code === 4001 || event.code === 4401) {
      setSignedOut('Your chat session ended. Sign in again to continue.', true);
      return;
    }
    setChatStatus('Connection lost. Reconnecting…', true);
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(() => {
      reconnectDelay = Math.min(reconnectDelay * 2, 15000);
      connectChat();
    }, reconnectDelay);
  });
  socket.addEventListener('error', () => {
    setChatStatus('Live chat connection failed. Check the server and try again.', true);
  });
}

async function responseJson(response) {
  try {
    return await response.json();
  } catch {
    throw new Error(
      response.status === 404
        ? 'Live chat backend not found. Start the app with `npm start`.'
        : 'The server returned an unreadable response.'
    );
  }
}

async function getChessCsrf() {
  const response = await fetch('/auth/csrf', { credentials: 'same-origin' });
  const body = await responseJson(response);
  if (!response.ok || typeof body.token !== 'string' ||
      typeof body.headerName !== 'string') {
    throw new Error(body.error || 'Could not prepare a secure sign-in request.');
  }
  chatById('csrfToken').content = body.token;
  chatById('csrfHeader').content = body.headerName;
  return body;
}

function setSignedIn(user) {
  if (!user || typeof user.username !== 'string') {
    setSignedOut('The server returned an invalid account response.', true);
    return;
  }
  chatUser = user;
  manualChatClose = false;
  chatById('chatAuthForm').hidden = true;
  chatById('chatRoom').hidden = false;
  chatById('chatAccountName').textContent = user.username;
  chatById('chatMessages').replaceChildren();
  connectChat();
}

async function checkChatSession() {
  try {
    await getChessCsrf();
    const response = await fetch('/api/me', { credentials: 'same-origin' });
    if (!response.ok) {
      setSignedOut('Live chat backend not found. Start the app with `npm start`.', true);
      return;
    }
    const body = await responseJson(response);
    if (body.user === null) {
      setSignedOut('Sign in with email or Google to join live chat.');
      return;
    }
    setSignedIn(body.user);
  } catch (error) {
    setSignedOut(error.message || 'Could not reach the live chat server.', true);
  }
}

chatById('chatSendForm').addEventListener('submit', event => {
  event.preventDefault();
  const text = chatById('chatMessage').value.trim();
  if (!text || !chatSocket || chatSocket.readyState !== WebSocket.OPEN) {
    setChatStatus('Chat is not connected yet. Wait for it to reconnect.', true);
    return;
  }
  if (text.length > 280) {
    setChatStatus('Messages must be 280 characters or fewer.', true);
    return;
  }
  chatSocket.send(JSON.stringify({ type: 'chat', text }));
  chatById('chatMessage').value = '';
});

chatById('chatLogout').addEventListener('click', async () => {
  manualChatClose = true;
  clearTimeout(reconnectTimer);
  if (chatSocket) {
    chatSocket.close();
    chatSocket = null;
  }
  try {
    const csrf = await getChessCsrf();
    const response = await fetch('/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { [csrf.headerName]: csrf.token }
    });
    const body = await responseJson(response);
    if (!response.ok) {
      manualChatClose = false;
      setChatStatus(body.error || 'Could not sign out.', true);
      connectChat();
      return;
    }
    if (typeof window.firebaseSignOut === 'function') {
      await window.firebaseSignOut();
    }
    setSignedOut('You have signed out of live chat.');
  } catch (error) {
    manualChatClose = false;
    setChatStatus(error.message || 'Could not contact the server to sign out.', true);
    connectChat();
  }
});

window.setChatStatus = setChatStatus;
window.setAuthError = setAuthError;
window.setSignedIn = setSignedIn;
window.setSignedOut = setSignedOut;
window.getChessCsrf = getChessCsrf;
window.checkChatSession = checkChatSession;

checkChatSession();
