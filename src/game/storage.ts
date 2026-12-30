// Embedded stores and private windows can reject even a read of localStorage.
export const storage = {
  getItem(key: string) {
    try { return localStorage.getItem(key); } catch { return null; }
  },
  setItem(key: string, value: string) {
    try { localStorage.setItem(key, value); return true; } catch { return false; }
  },
  removeItem(key: string) {
    try { localStorage.removeItem(key); } catch { /* Session stays playable. */ }
  },
};

const ENTERED = 'doc-entered';
/** The opening screen greets once per visit: reloading a game in progress goes straight back to it. */
export const visit = {
  entered() {
    try { return sessionStorage.getItem(ENTERED) === '1'; } catch { return false; }
  },
  enter() {
    try { sessionStorage.setItem(ENTERED, '1'); } catch { /* It will just greet again. */ }
  },
};
