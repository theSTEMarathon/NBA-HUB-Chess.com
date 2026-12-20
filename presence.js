// Shows who is here. Each open tab writes the server time every 20 seconds,
// and anyone not heard from for 70 seconds counts as gone. Firebase also
// removes a tab's entry when the connection closes, but when a phone locks
// or a laptop sleeps it can take minutes to notice, so the time is what counts.

export const BEAT = 20000;
export const FRESH = 70000;

let offset = 0;
let watching = false;

/** The server's clock, so that devices with a wrong clock still agree. */
export const serverNow = () => Date.now() + offset;

export function watchServerTime(fb, db) {
  if (watching) return;
  watching = true;
  fb.onValue(fb.ref(db, '.info/serverTimeOffset'), snapshot => { offset = snapshot.val() || 0; });
}

/** Writes a heartbeat under path (one entry per tab) until the returned function is called. */
export function stayHere(fb, db, path) {
  watchServerTime(fb, db);
  let entry = null;
  let connected = false;
  const beat = () => {
    if (connected && entry) fb.set(entry, fb.serverTimestamp()).catch(error => console.error('Could not show you as here:', error));
  };
  const stopWatching = fb.onValue(fb.ref(db, '.info/connected'), snapshot => {
    connected = snapshot.val() === true;
    if (!connected) return;
    if (entry) fb.remove(entry).catch(() => {});
    entry = fb.push(fb.ref(db, path));
    fb.onDisconnect(entry).remove();
    beat();
  });
  const timer = setInterval(beat, BEAT);
  // Coming back to a tab that the browser slowed down sends a beat straight away.
  const wake = () => { if (!document.hidden) beat(); };
  document.addEventListener('visibilitychange', wake);
  return () => {
    stopWatching();
    clearInterval(timer);
    document.removeEventListener('visibilitychange', wake);
    if (entry) {
      fb.onDisconnect(entry).cancel().catch(() => {});
      fb.remove(entry).catch(() => {});
    }
    entry = null;
  };
}

/** True if any tab in { tabKey: time } has beaten recently. */
export function isHere(tabs, now = serverNow()) {
  return Object.values(tabs || {}).some(time => typeof time === 'number' && now - time < FRESH);
}

/** How many people in { uid: { tabKey: time } } are here. */
export function countHere(people, now = serverNow()) {
  return Object.values(people || {}).filter(tabs => isHere(tabs, now)).length;
}
