// Loads Firebase once and shares it between the site and the admin page.
import { firebaseConfig } from './firebase-config.js';

const SDK = 'https://www.gstatic.com/firebasejs/13.5.1/';
let started = null;

export const isConfigured = !Object.values(firebaseConfig).some(value => !value || value.includes('PASTE_'));

async function load() {
  const [app, authSdk, dbSdk] = await Promise.all([
    import(SDK + 'firebase-app.js'),
    import(SDK + 'firebase-auth.js'),
    import(SDK + 'firebase-database.js')
  ]);
  const fb = { ...app, ...authSdk, ...dbSdk };
  const firebaseApp = fb.initializeApp(firebaseConfig);
  return { fb, auth: fb.getAuth(firebaseApp), db: fb.getDatabase(firebaseApp) };
}

export function startFirebase() {
  if (!started) started = load();
  return started;
}
