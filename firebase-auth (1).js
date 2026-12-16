// Sign up, sign in and usernames, using Firebase directly from the browser.
import { firebaseConfig } from './firebase-config.js';
import { hasBlockedWord } from './word-filter.js';

const SDK = 'https://www.gstatic.com/firebasejs/13.5.1/';
const $ = id => document.getElementById(id);
const dialog = $('authDialog');
const listeners = new Set();

// account.status is one of:
// unconfigured, loading, unavailable, signedOut, needsName, needsVerification, ready
let account = { status: 'loading', user: null, name: '' };
let fb = null;
let auth = null;
let db = null;
let pendingName = '';
let creatingAccount = false;

export const getFirebase = () => ({ fb, db });

export function onAccount(callback) {
  listeners.add(callback);
  callback(account);
}

function setAccount(next) {
  account = { user: null, name: '', ...next };
  renderAccountButton();
  listeners.forEach(callback => callback(account));
}

const errorText = {
  'auth/email-already-in-use': 'That email already has an account. Sign in instead.',
  'auth/invalid-email': 'Enter a full email address, like name@example.com.',
  'auth/invalid-credential': 'The email or password is wrong.',
  'auth/wrong-password': 'The email or password is wrong.',
  'auth/user-not-found': 'The email or password is wrong.',
  'auth/user-disabled': 'This account has been turned off.',
  'auth/weak-password': 'Use at least 6 characters for the password.',
  'auth/missing-password': 'Enter your password.',
  'auth/too-many-requests': 'Too many tries. Wait a few minutes, then try again.',
  'auth/network-request-failed': 'No connection to Firebase. Check your internet and try again.',
  'auth/popup-blocked': 'Your browser blocked the Google window. Allow pop-ups for this site and try again.',
  'auth/popup-closed-by-user': 'The Google window was closed before sign-in finished.',
  'auth/cancelled-popup-request': 'The Google window was closed before sign-in finished.',
  'auth/operation-not-allowed': 'This sign-in method is off. Turn it on in Firebase under Authentication > Sign-in method.',
  'auth/unauthorized-domain': 'Add this site\'s address in Firebase under Authentication > Settings > Authorized domains.'
};

function explain(error) {
  console.error(error);
  return errorText[error.code] || error.message || 'Something went wrong. Try again.';
}

/* ---------- dialog ---------- */

const views = {
  signin: { title: 'Sign in', submit: 'Sign in' },
  signup: { title: 'Create your account', submit: 'Create account' },
  reset: { title: 'Reset your password', submit: 'Send reset email' },
  name: { title: 'Choose a username', submit: 'Save username' },
  verify: { title: 'Check your email', submit: 'I have verified my email' },
  account: { title: 'Your account', submit: '' }
};
let view = 'signin';

function showView(next) {
  view = next;
  dialog.dataset.view = next;
  $('authTitle').textContent = views[next].title;
  $('authSubmit').textContent = views[next].submit;
  $('authPassword').autocomplete = next === 'signup' ? 'new-password' : 'current-password';
  setMessage('');
  dialog.querySelectorAll('[data-for]').forEach(element => {
    element.hidden = !element.dataset.for.split(' ').includes(next);
    element.querySelectorAll('input').forEach(input => { input.disabled = element.hidden; });
  });
  if (account.user) {
    $('verifyEmail').textContent = account.user.email || '';
    $('accountSummary').textContent = account.name || account.user.email || '';
  }
}

function setMessage(text, kind = 'error') {
  $('authMessage').textContent = text;
  $('authMessage').dataset.kind = kind;
}

function setBusy(busy) {
  dialog.querySelectorAll('button:not(.dialog-close)').forEach(button => { button.disabled = busy; });
}

export function openAccount(requested) {
  const byStatus = {
    needsName: 'name',
    needsVerification: 'verify',
    ready: 'account'
  };
  showView(byStatus[account.status] || requested || 'signin');
  if (account.status === 'unconfigured' || account.status === 'unavailable') {
    setMessage(account.status === 'unconfigured'
      ? 'Accounts are not switched on yet. You can still play, learn and solve puzzles without signing in.'
      : 'Could not load Firebase. Check your internet connection and reload the page.',
    account.status === 'unconfigured' ? 'info' : 'error');
    setBusy(true);
  } else {
    setBusy(account.status === 'loading');
  }
  if (!dialog.open) dialog.showModal();
}

async function run(task) {
  setBusy(true);
  setMessage('');
  try {
    await task();
  } catch (error) {
    setMessage(explain(error));
  } finally {
    setBusy(false);
  }
}

function checkName(name) {
  if (!/^[A-Za-z0-9_]{3,20}$/.test(name)) {
    return 'Use 3 to 20 letters, numbers or underscores.';
  }
  return hasBlockedWord(name.replace(/_/g, ' ')) ? 'Choose a different username.' : '';
}

/* ---------- account steps ---------- */

async function claimName(user, name) {
  const problem = checkName(name);
  if (problem) throw new Error(problem);
  const key = name.toLowerCase();
  const taken = await fb.get(fb.ref(db, 'usernames/' + key));
  if (taken.exists()) throw new Error('That username is taken. Try another one.');
  await fb.update(fb.ref(db), {
    ['usernames/' + key]: user.uid,
    ['users/' + user.uid]: { name, createdAt: fb.serverTimestamp() }
  });
}

async function refreshAccount(user) {
  if (!user) {
    setAccount({ status: 'signedOut' });
    return;
  }
  const profile = await fb.get(fb.ref(db, 'users/' + user.uid));
  if (auth.currentUser !== user) return;
  const name = profile.exists() ? profile.val().name : '';
  if (!name) setAccount({ status: 'needsName', user });
  else if (!user.emailVerified) setAccount({ status: 'needsVerification', user, name });
  else setAccount({ status: 'ready', user, name });
}

function continueAfterSignIn() {
  if (account.status === 'ready') {
    dialog.close();
    document.dispatchEvent(new CustomEvent('chat:open'));
  } else if (account.status !== 'signedOut') {
    openAccount();
  }
}

const submitters = {
  async signin() {
    const result = await fb.signInWithEmailAndPassword(auth, $('authEmail').value.trim(), $('authPassword').value);
    await refreshAccount(result.user);
    continueAfterSignIn();
  },

  async signup() {
    pendingName = $('authName').value.trim();
    const problem = checkName(pendingName);
    if (problem) throw new Error(problem);
    creatingAccount = true;
    try {
      const { user } = await fb.createUserWithEmailAndPassword(auth, $('authEmail').value.trim(), $('authPassword').value);
      let nameError = null;
      try {
        await claimName(user, pendingName);
      } catch (error) {
        nameError = error;
      }
      await fb.sendEmailVerification(user);
      await refreshAccount(user);
      continueAfterSignIn();
      if (nameError) setMessage(explain(nameError));
    } finally {
      creatingAccount = false;
    }
  },

  async reset() {
    await fb.sendPasswordResetEmail(auth, $('authEmail').value.trim());
    setMessage('If that email has an account, a reset link is on its way.', 'ok');
  },

  async name() {
    await claimName(auth.currentUser, $('authName').value.trim());
    await refreshAccount(auth.currentUser);
    continueAfterSignIn();
  },

  async verify() {
    await auth.currentUser.reload();
    if (!auth.currentUser.emailVerified) {
      throw new Error('Not verified yet. Open the link in the email, then come back here.');
    }
    // The database rules read this from the token, so it must be refreshed.
    await auth.currentUser.getIdToken(true);
    await refreshAccount(auth.currentUser);
    continueAfterSignIn();
  },

  async account() {}
};

async function signOutOfSite() {
  listeners.forEach(callback => callback({ status: 'signingOut', user: null, name: '' }));
  await fb.signOut(auth);
  dialog.close();
}

/* ---------- page wiring ---------- */

function renderAccountButton() {
  const button = $('accountButton');
  const labels = { needsName: 'Finish sign-up', needsVerification: 'Verify email', ready: account.name };
  button.textContent = labels[account.status] || 'Sign in';
  button.dataset.signedIn = String(account.status === 'ready');
}

$('accountButton').addEventListener('click', () => openAccount('signin'));
$('authForm').addEventListener('submit', event => {
  event.preventDefault();
  run(submitters[view]);
});
$('authGoogle').addEventListener('click', () => run(async () => {
  const result = await fb.signInWithPopup(auth, new fb.GoogleAuthProvider());
  await refreshAccount(result.user);
  continueAfterSignIn();
}));
$('authResend').addEventListener('click', () => run(async () => {
  await fb.sendEmailVerification(auth.currentUser);
  setMessage('Sent again. Check your spam folder too.', 'ok');
}));
dialog.querySelectorAll('[data-view-link]').forEach(button => {
  button.addEventListener('click', () => showView(button.dataset.viewLink));
});
dialog.querySelectorAll('[data-sign-out]').forEach(button => {
  button.addEventListener('click', () => run(signOutOfSite));
});
dialog.querySelector('.dialog-close').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', event => {
  if (event.target === dialog) dialog.close();
});

async function start() {
  renderAccountButton();
  if (Object.values(firebaseConfig).some(value => !value || value.includes('PASTE_'))) {
    // Site owner: fill in firebase-config.js (see README.md) to turn on sign-in and chat.
    console.info('NBA HUB Chess: Firebase is not configured, so sign-in and chat are off.');
    setAccount({ status: 'unconfigured' });
    return;
  }
  try {
    const [app, authSdk, dbSdk] = await Promise.all([
      import(SDK + 'firebase-app.js'),
      import(SDK + 'firebase-auth.js'),
      import(SDK + 'firebase-database.js')
    ]);
    fb = { ...app, ...authSdk, ...dbSdk };
    const firebaseApp = fb.initializeApp(firebaseConfig);
    auth = fb.getAuth(firebaseApp);
    db = fb.getDatabase(firebaseApp);
  } catch (error) {
    console.error('Firebase could not start:', error);
    setAccount({ status: 'unavailable' });
    return;
  }
  fb.onAuthStateChanged(auth, async user => {
    if (creatingAccount) return;
    try {
      await refreshAccount(user);
    } catch (error) {
      console.error('Could not load the account:', error);
      setAccount({ status: 'unavailable' });
    }
  });
}

start();
