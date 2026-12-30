/** Offline support for the hosted game. Embeds such as itch.io keep their own rules. */
export function registerOffline() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator) || !window.isSecureContext || window.self !== window.top) return;
  window.addEventListener('load', () => {
    void (async () => {
      try {
        await navigator.serviceWorker.register('./sw.js');
        const { active } = await navigator.serviceWorker.ready;
        active?.postMessage(performance.getEntriesByType('resource').map(entry => entry.name).filter(name => name.startsWith(location.origin)));
      } catch { /* The game works without it. */ }
    })();
  });
}
