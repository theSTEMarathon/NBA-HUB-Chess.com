import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import {
  getAuth,
  setPersistence,
  inMemoryPersistence,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";

const byId = id => document.getElementById(id);
let auth = null;
let authFlowInProgress = false;

function setButtonsDisabled(disabled) {
  ['login', 'signup', 'google'].forEach(id => {
    byId(id).disabled = disabled;
  });
}

async function responseJson(response) {
  try {
    return await response.json();
  } catch {
    throw new Error('The server returned an unreadable authentication response.');
  }
}

async function loadFirebaseConfig() {
  const response = await fetch('/auth/firebase-config', {
    credentials: 'same-origin'
  });
  const body = await responseJson(response);
  if (!response.ok) {
    throw new Error(body.error || 'Could not load Firebase configuration.');
  }
  if (!body.enabled || !body.firebaseConfig) {
    setButtonsDisabled(true);
    byId('error').textContent =
      'Firebase is not configured. Copy .env.example to .env and add your Firebase web-app values.';
    window.setChatStatus('Set up Firebase and server credentials to enable sign-in.', true);
    return null;
  }
  return body.firebaseConfig;
}

async function createServerSession(user) {
  const idToken = await user.getIdToken();
  const csrf = await window.getChessCsrf();
  const response = await fetch('/auth/session', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      [csrf.headerName]: csrf.token
    },
    body: JSON.stringify({ idToken })
  });
  const body = await responseJson(response);
  if (!response.ok) {
    throw new Error(body.error || 'Could not start a secure session.');
  }
  if (!body.user || typeof body.user.username !== 'string') {
    throw new Error('The server returned an invalid account response.');
  }
  window.setSignedIn(body.user);
}

async function finish(signIn) {
  authFlowInProgress = true;
  byId('error').textContent = '';
  window.setChatStatus('Signing in securely…');
  try {
    const credential = await signIn();
    await createServerSession(credential.user);
    await signOut(auth);
  } catch (error) {
    byId('error').textContent = error.message || 'Sign-in failed.';
    window.setChatStatus('Sign-in failed. Check your account and try again.', true);
    if (auth.currentUser) {
      try {
        await signOut(auth);
      } catch (signOutError) {
        console.error('Could not clear the temporary Firebase sign-in:', signOutError);
      }
    }
  } finally {
    authFlowInProgress = false;
  }
}

async function signUp() {
  authFlowInProgress = true;
  byId('error').textContent = '';
  window.setChatStatus('Creating your Firebase account…');
  try {
    const credential = await createUserWithEmailAndPassword(
      auth,
      byId('email').value.trim(),
      byId('password').value
    );
    await sendEmailVerification(credential.user);
    await signOut(auth);
    byId('password').value = '';
    window.setChatStatus('Check your email to verify the account, then log in.');
  } catch (error) {
    byId('error').textContent = error.message || 'Could not create the account.';
    window.setChatStatus('Account creation failed. Check the details and try again.', true);
    if (auth.currentUser) {
      try {
        await signOut(auth);
      } catch (signOutError) {
        console.error('Could not clear the temporary Firebase sign-in:', signOutError);
      }
    }
  } finally {
    authFlowInProgress = false;
  }
}

async function initializeFirebaseAuth() {
  setButtonsDisabled(true);
  try {
    const firebaseConfig = await loadFirebaseConfig();
    if (!firebaseConfig) return;
    auth = getAuth(initializeApp(firebaseConfig));
    await setPersistence(auth, inMemoryPersistence);
    onAuthStateChanged(auth, user => {
      if (user && !authFlowInProgress) {
        window.setChatStatus('Checking your Firebase sign-in…');
      }
    });

    byId('login').addEventListener('click', () => finish(() =>
      signInWithEmailAndPassword(
        auth,
        byId('email').value.trim(),
        byId('password').value
      )
    ));
    byId('signup').addEventListener('click', signUp);
    byId('google').addEventListener('click', () =>
      finish(() => signInWithPopup(auth, new GoogleAuthProvider()))
    );
    window.firebaseSignOut = () => signOut(auth);
    setButtonsDisabled(false);
  } catch (error) {
    console.error('Firebase authentication could not initialize:', error);
    byId('error').textContent = error.message || 'Firebase authentication is unavailable.';
    window.setChatStatus('Firebase authentication could not initialize.', true);
  }
}

initializeFirebaseAuth();
