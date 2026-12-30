type Lockable = ScreenOrientation & { lock?: (mode: 'landscape') => Promise<void> };

/** Already without browser bars: page fullscreen, or opened from the home screen. */
export const isImmersive = () => Boolean(document.fullscreenElement) ||
  matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches;

/** iPhone Safari has no page fullscreen. There, only a home screen shortcut hides the bars. */
export const needsHomeScreen = () => !document.fullscreenEnabled && !isImmersive() && /iPhone|iPod/.test(navigator.userAgent);

/** Must run inside a tap. Resolves to whether the browser bars are gone. */
export async function enterFullscreenLandscape() {
  try {
    if (!isImmersive() && document.fullscreenEnabled) {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    }
  } catch { return false; /* A rejected request keeps the page as it is. */ }
  try {
    if (isImmersive()) await (screen.orientation as Lockable | undefined)?.lock?.('landscape');
  } catch { /* Some devices do not allow locking the rotation. */ }
  return isImmersive();
}

/**
 * Browsers only grant fullscreen from a tap, so a phone that is turned by hand goes
 * fullscreen on the next one. Once only: leaving fullscreen afterwards is the player's choice.
 */
export function goFullscreenOnFirstTap() {
  if (!document.fullscreenEnabled || !matchMedia('(pointer:coarse)').matches || isImmersive()) return () => {};
  const stop = () => {
    document.removeEventListener('click', tap, true);
    document.removeEventListener('fullscreenchange', stop);
  };
  const tap = (event: MouseEvent) => {
    // These buttons ask for fullscreen themselves.
    if ((event.target as Element).closest?.('.fullscreen-button, .turn-prompt')) return;
    void enterFullscreenLandscape();
  };
  document.addEventListener('click', tap, true);
  document.addEventListener('fullscreenchange', stop);
  return stop;
}
