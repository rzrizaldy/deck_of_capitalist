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
