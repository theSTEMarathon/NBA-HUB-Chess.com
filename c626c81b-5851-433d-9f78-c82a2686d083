'use strict';

require('dotenv').config();

const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { WebSocketServer, WebSocket } = require('ws');
const { Filter } = require('bad-words');
const {
  applicationDefault,
  getApps,
  initializeApp
} = require('firebase-admin/app');
const { getAuth: getFirebaseAdminAuth } = require('firebase-admin/auth');

const ROOT = __dirname;
const DATA_FILE = path.resolve(
  process.env.CHESS_DATA_FILE || path.join(ROOT, 'data', 'store.json')
);
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_CHAT_LENGTH = 280;
const MAX_CHAT_HISTORY = 100;
const cookieName = 'nbaChessSession';
const csrfCookieName = 'nbaChessCsrf';
const csrfHeaderName = 'X-CSRF-Token';
const profanityFilter = new Filter();
const sessions = new Map();
const messageLimits = new Map();
const loginLimits = new Map();
const userSockets = new Map();
const firebaseWebConfig = {
  apiKey: process.env.FIREBASE_API_KEY || '',
  authDomain: process.env.FIREBASE_AUTH_DOMAIN || '',
  projectId: process.env.FIREBASE_PROJECT_ID || '',
  appId: process.env.FIREBASE_APP_ID || ''
};
const firebaseWebConfigured = Object.values(firebaseWebConfig).every(Boolean);
let firebaseAdminAuth = null;

function loadStore() {
  try {
    const data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    if (!data || !Array.isArray(data.messages) ||
        (data.accounts !== undefined && !Array.isArray(data.accounts))) {
      throw new Error('Chess chat data file has an invalid structure.');
    }
    if (!Array.isArray(data.accounts)) data.accounts = [];
    if (!Array.isArray(data.bannedUids)) data.bannedUids = [];
    return data;
  } catch (error) {
    if (error.code === 'ENOENT') {
      return { accounts: [], messages: [], bannedUids: [] };
    }
    throw error;
  }
}

let store = loadStore();

function saveStore() {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  const temporaryFile = DATA_FILE + '.' + process.pid + '.tmp';
  fs.writeFileSync(temporaryFile, JSON.stringify(store), { mode: 0o600 });
  fs.renameSync(temporaryFile, DATA_FILE);
}

function setSecurityHeaders(response) {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('X-Frame-Options', 'DENY');
  response.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
}

function sendJson(response, status, value, headers = {}) {
  setSecurityHeaders(response);
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers
  });
  response.end(JSON.stringify(value));
}

function readJson(request, maxBytes = 8192) {
  return new Promise((resolve, reject) => {
    let body = '';
    let tooLarge = false;
    request.setEncoding('utf8');
    request.on('data', chunk => {
      if (tooLarge) return;
      body += chunk;
      if (Buffer.byteLength(body, 'utf8') > maxBytes) {
        tooLarge = true;
        reject(Object.assign(new Error('Request body is too large.'), { status: 413 }));
      }
    });
    request.on('end', () => {
      if (tooLarge) return;
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        reject(Object.assign(new Error('Request body must be valid JSON.'), { status: 400 }));
      }
    });
    request.on('error', reject);
  });
}

function sameOrigin(request) {
  const origin = request.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === request.headers.host;
  } catch {
    return false;
  }
}

function clientKey(request) {
  return request.socket.remoteAddress || 'unknown';
}

function allowRequest(map, key, limit, windowMs) {
  const now = Date.now();
  const previous = map.get(key);
  if (!previous || now - previous.start >= windowMs) {
    map.set(key, { start: now, count: 1 });
    return true;
  }
  previous.count += 1;
  return previous.count <= limit;
}

function parseCookies(header = '') {
  const cookies = new Map();
  header.split(';').forEach(part => {
    const separator = part.indexOf('=');
    if (separator > 0) {
      cookies.set(part.slice(0, separator).trim(), part.slice(separator + 1).trim());
    }
  });
  return cookies;
}

function sessionForRequest(request) {
  const token = parseCookies(request.headers.cookie).get(cookieName);
  if (!token) return null;
  const session = sessions.get(token);
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    sessions.delete(token);
    return null;
  }
  if (store.bannedUids.includes(session.userId)) {
    sessions.delete(token);
    return null;
  }
  return { token, user: session.user };
}

function sessionCookie(token, request) {
  const secure = isSecureRequest(request) ? '; Secure' : '';
  return `${cookieName}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_TTL_MS / 1000}${secure}`;
}

function clearSessionCookie(request) {
  const secure = isSecureRequest(request) ? '; Secure' : '';
  return `${cookieName}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure}`;
}

function csrfCookie(token, request) {
  const secure = isSecureRequest(request) ? '; Secure' : '';
  return `${csrfCookieName}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=3600${secure}`;
}

function csrfMatches(request) {
  const cookie = parseCookies(request.headers.cookie).get(csrfCookieName) || '';
  const header = request.headers[csrfHeaderName.toLowerCase()] || '';
  if (typeof header !== 'string' || !cookie || cookie.length !== header.length) return false;
  return crypto.timingSafeEqual(Buffer.from(cookie), Buffer.from(header));
}

function isSecureRequest(request) {
  return Boolean(
    request.socket.encrypted ||
    (process.env.TRUST_PROXY === '1' && request.headers['x-forwarded-proto'] === 'https')
  );
}

function createSession(user) {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, {
    userId: user.id,
    user,
    expiresAt: Date.now() + SESSION_TTL_MS
  });
  return token;
}

function publicAccount(user) {
  return { id: user.id, username: user.username };
}

function getAdminAuth() {
  if (!firebaseWebConfigured) {
    throw Object.assign(new Error('Firebase web configuration is missing on the server.'), { status: 503 });
  }
  if (!firebaseAdminAuth) {
    const app = getApps().find(item => item.name === 'nba-hub-auth') ||
      initializeApp({
        credential: applicationDefault(),
        projectId: firebaseWebConfig.projectId
      }, 'nba-hub-auth');
    firebaseAdminAuth = getFirebaseAdminAuth(app);
  }
  return firebaseAdminAuth;
}

async function handleApi(request, response, pathname) {
  if (pathname !== '/api/me' && !sameOrigin(request)) {
    sendJson(response, 403, { error: 'Requests must come from this site.' });
    return;
  }

  if (request.method === 'GET' && pathname === '/auth/firebase-config') {
    sendJson(response, 200, {
      enabled: firebaseWebConfigured,
      firebaseConfig: firebaseWebConfigured ? firebaseWebConfig : null
    });
    return;
  }

  if (request.method === 'GET' && pathname === '/auth/csrf') {
    const token = crypto.randomBytes(32).toString('hex');
    sendJson(response, 200, { token, headerName: csrfHeaderName }, {
      'Set-Cookie': csrfCookie(token, request)
    });
    return;
  }

  if (request.method === 'GET' && pathname === '/api/me') {
    const session = sessionForRequest(request);
    if (!session) {
      sendJson(response, 200, { user: null });
      return;
    }
    sendJson(response, 200, { user: publicAccount(session.user) });
    return;
  }

  if (request.method === 'POST' && pathname === '/auth/session') {
    if (!csrfMatches(request)) {
      sendJson(response, 403, { error: 'The security token expired. Refresh the page and try again.' });
      return;
    }
    if (!allowRequest(loginLimits, 'firebase-auth:' + clientKey(request), 20, 15 * 60 * 1000)) {
      sendJson(response, 429, { error: 'Too many sign-in attempts. Try again later.' });
      return;
    }
    const body = await readJson(request);
    if (typeof body.idToken !== 'string' || body.idToken.length > 10000) {
      sendJson(response, 400, { error: 'A valid Firebase ID token is required.' });
      return;
    }

    let auth;
    try {
      auth = getAdminAuth();
    } catch (error) {
      if (error.status) {
        sendJson(response, error.status, { error: error.message });
        return;
      }
      console.error('Firebase Admin could not initialize:', error);
      sendJson(response, 503, { error: 'Firebase server credentials are not configured.' });
      return;
    }

    let claims;
    try {
      claims = await auth.verifyIdToken(body.idToken, true);
    } catch (error) {
      if (typeof error.code === 'string' && error.code.startsWith('auth/')) {
        sendJson(response, 401, { error: 'Firebase could not verify this sign-in. Please log in again.' });
        return;
      }
      console.error('Firebase ID token verification failed:', error);
      sendJson(response, 503, { error: 'Firebase sign-in verification is temporarily unavailable.' });
      return;
    }
    if (!claims.uid) {
      sendJson(response, 401, { error: 'Firebase returned an invalid user identity.' });
      return;
    }
    if (claims.email && claims.email_verified !== true) {
      sendJson(response, 403, { error: 'Verify your email address before signing in.' });
      return;
    }
    if (store.bannedUids.includes(claims.uid)) {
      sendJson(response, 403, {
        error: 'This Firebase account is permanently banned from chat.',
        banned: true
      }, { 'Set-Cookie': clearSessionCookie(request) });
      return;
    }

    const displayName = typeof claims.name === 'string'
      ? claims.name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 40)
      : '';
    const user = {
      id: claims.uid,
      username: displayName || 'Player ' + claims.uid.slice(0, 8)
    };
    const token = createSession(user);
    sendJson(response, 200, { user: publicAccount(user) }, {
      'Set-Cookie': sessionCookie(token, request)
    });
    return;
  }

  if (request.method === 'POST' && pathname === '/auth/logout') {
    if (!csrfMatches(request)) {
      sendJson(response, 403, { error: 'The security token expired. Refresh the page and try again.' });
      return;
    }
    const session = sessionForRequest(request);
    if (session) sessions.delete(session.token);
    sendJson(response, 200, { ok: true }, {
      'Set-Cookie': clearSessionCookie(request)
    });
    return;
  }

  sendJson(response, 404, { error: 'API route not found.' });
}

function staticFile(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const relative = path.normalize(decoded.replace(/^[/\\]+/, ''));
  const firstPart = relative.split(path.sep)[0];
  if (!['index.html', 'style.css', 'script.js', 'chat.js', 'firebase-auth.js', 'chess.min.js', 'assets', 'engine'].includes(firstPart)) {
    return null;
  }
  const file = path.resolve(ROOT, relative);
  if (file !== ROOT && !file.startsWith(ROOT + path.sep)) return null;
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return null;
  return file;
}

const contentTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm'
};

const httpServer = http.createServer(async (request, response) => {
  let url;
  try {
    url = new URL(request.url, `http://${request.headers.host || 'localhost'}`);
  } catch {
    sendJson(response, 400, { error: 'Invalid request URL.' });
    return;
  }

  if (url.pathname === '/health' && request.method === 'GET') {
    sendJson(response, 200, { status: 'ok' });
    return;
  }
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/')) {
    try {
      await handleApi(request, response, url.pathname);
    } catch (error) {
      if (response.headersSent) {
        response.destroy(error);
        return;
      }
      if (error.status) {
        sendJson(response, error.status, { error: error.message });
        return;
      }
      console.error('API request failed:', error);
      sendJson(response, 500, { error: 'The server could not complete that request.' });
    }
    return;
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    sendJson(response, 405, { error: 'Method not allowed.' }, { Allow: 'GET, HEAD' });
    return;
  }
  const file = staticFile(url.pathname === '/' ? '/index.html' : url.pathname);
  if (!file) {
    sendJson(response, 404, { error: 'Page not found.' });
    return;
  }
  setSecurityHeaders(response);
  response.setHeader('Cache-Control', 'no-cache');
  response.setHeader(
    'Content-Type',
    contentTypes[path.extname(file).toLowerCase()] || 'application/octet-stream'
  );
  const stream = fs.createReadStream(file);
  stream.on('error', error => {
    console.error('Static file read failed:', error);
    if (!response.headersSent) sendJson(response, 500, { error: 'Could not load this file.' });
    else response.destroy(error);
  });
  if (request.method === 'HEAD') {
    stream.destroy();
    response.end();
    return;
  }
  stream.pipe(response);
});

const webSocketServer = new WebSocketServer({ noServer: true, maxPayload: 2048 });

function sendSocket(socket, payload) {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(payload));
}

function broadcast(payload) {
  userSockets.forEach(sockets => {
    sockets.forEach(socket => sendSocket(socket, payload));
  });
}

function onlineCount() {
  return userSockets.size;
}

function permanentlyBan(user, triggeringSocket) {
  const alreadyBanned = store.bannedUids.includes(user.id);
  if (!alreadyBanned) store.bannedUids.push(user.id);
  try {
    saveStore();
  } catch (error) {
    if (!alreadyBanned) {
      store.bannedUids = store.bannedUids.filter(uid => uid !== user.id);
    }
    throw error;
  }

  for (const [token, session] of sessions.entries()) {
    if (session.userId === user.id) sessions.delete(token);
  }

  const sockets = userSockets.get(user.id) || new Set();
  sockets.forEach(socket => {
    const sendBan = () => socket.close(4003, 'Permanent account ban');
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({
        type: 'banned',
        message: 'This account is permanently banned from chat for swearing.'
      }), sendBan);
    } else {
      sendBan();
    }
  });
  if (!sockets.has(triggeringSocket) && triggeringSocket.readyState === WebSocket.OPEN) {
    triggeringSocket.close(4003, 'Permanent account ban');
  }
}

webSocketServer.on('connection', (socket, user) => {
  socket.userId = user.id;
  const sockets = userSockets.get(user.id) || new Set();
  sockets.add(socket);
  userSockets.set(user.id, sockets);
  sendSocket(socket, {
    type: 'history',
    messages: store.messages.slice(-50),
    online: onlineCount()
  });
  broadcast({ type: 'presence', online: onlineCount() });

  socket.on('message', raw => {
    let payload;
    try {
      payload = JSON.parse(raw.toString());
    } catch {
      sendSocket(socket, { type: 'error', message: 'Send a valid chat message.' });
      return;
    }
    if (!payload || payload.type !== 'chat' || typeof payload.text !== 'string') {
      sendSocket(socket, { type: 'error', message: 'Send a valid chat message.' });
      return;
    }
    const text = payload.text.trim();
    if (!text || text.length > MAX_CHAT_LENGTH) {
      sendSocket(socket, { type: 'error', message: 'Messages must be 1–280 characters.' });
      return;
    }
    if (profanityFilter.isProfane(text)) {
      try {
        permanentlyBan(user, socket);
      } catch (error) {
        console.error('Could not persist a chat ban:', error);
        sendSocket(socket, { type: 'error', message: 'The ban could not be saved. Please try again later.' });
      }
      return;
    }
    if (!allowRequest(messageLimits, user.id, 5, 10_000)) {
      sendSocket(socket, { type: 'error', message: 'Slow down and try again in a few seconds.' });
      return;
    }

    const message = {
      id: crypto.randomUUID(),
      username: user.username,
      text,
      sentAt: new Date().toISOString()
    };
    const previousMessages = store.messages;
    store.messages = [...store.messages, message].slice(-MAX_CHAT_HISTORY);
    try {
      saveStore();
    } catch (error) {
      store.messages = previousMessages;
      console.error('Could not persist a chat message:', error);
      sendSocket(socket, { type: 'error', message: 'Your message could not be saved. Please try again.' });
      return;
    }
    broadcast({ type: 'message', message });
  });

  socket.on('close', () => {
    const activeSockets = userSockets.get(user.id);
    if (activeSockets) {
      activeSockets.delete(socket);
      if (!activeSockets.size) userSockets.delete(user.id);
    }
    broadcast({ type: 'presence', online: onlineCount() });
  });
  socket.on('error', error => {
    console.error('Chat socket error:', error);
  });
});

httpServer.on('upgrade', (request, socket, head) => {
  let pathname;
  try {
    pathname = new URL(request.url, `http://${request.headers.host || 'localhost'}`).pathname;
  } catch {
    socket.destroy();
    return;
  }
  if (pathname !== '/chat' || !sameOrigin(request)) {
    socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }
  const session = sessionForRequest(request);
  if (!session) {
    socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }
  webSocketServer.handleUpgrade(request, socket, head, upgradedSocket => {
    webSocketServer.emit('connection', upgradedSocket, session.user);
  });
});

httpServer.listen(PORT, HOST, () => {
  console.log(`NBA HUB Chess Academy running at http://${HOST}:${PORT}`);
});
