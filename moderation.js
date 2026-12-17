// Ban and unban, shared by the admin panel and the chat Ban button.
// The database rules only allow these writes from the developer emails.
import { getFirebase } from './firebase-auth.js';

export const MAX_REASON = 80;

export async function banUser(uid, reason, adminUid) {
  const { fb, db } = getFirebase();
  const text = String(reason || '').trim().slice(0, MAX_REASON) || 'Broke the chat rules';
  await fb.set(fb.ref(db, 'bans/' + uid), {
    at: fb.serverTimestamp(),
    reason: text,
    by: adminUid
  });
}

export async function unbanUser(uid) {
  const { fb, db } = getFirebase();
  await fb.remove(fb.ref(db, 'bans/' + uid));
}
