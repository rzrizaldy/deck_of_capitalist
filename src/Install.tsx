import { PlusSquare, Share, Smartphone } from 'lucide-react';
import { useEffect, useState } from 'react';
import { isImmersive } from './fullscreen';

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
type Locale = 'id' | 'en';

// Chrome fires this once, often before React has mounted, so keep it here.
let offer: InstallEvent | null = null;
const changed = new EventTarget();
const set = (next: InstallEvent | null) => { offer = next; changed.dispatchEvent(new Event('change')); };
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); set(event as InstallEvent); });
  window.addEventListener('appinstalled', () => set(null));
}

/** Apple has no install prompt. The player adds the icon from the Share menu. */
const isApplePhone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const embedded = () => window.self !== window.top;

/** Menu button that puts the game on the home screen. Shown only where that can work. */
export function InstallButton({ locale, onAppleHelp }: { locale: Locale; onAppleHelp: () => void }) {
  const [, refresh] = useState(0);
  useEffect(() => {
    const update = () => refresh(n => n + 1);
    changed.addEventListener('change', update);
    return () => changed.removeEventListener('change', update);
  }, []);
  if (embedded() || (isImmersive() && !document.fullscreenElement) || !(offer || isApplePhone())) return null;
  const install = async () => {
    if (!offer) return onAppleHelp();
    const event = offer;
    set(null); // Each offer can be used once.
    await event.prompt();
  };
  return <button className="install-button" onClick={() => void install()}>
    <Smartphone /> <span>{locale === 'id' ? 'Pasang di HP' : 'Install'}</span>
  </button>;
}

export function AppleInstallSteps({ locale }: { locale: Locale }) {
  const id = locale === 'id';
  return <div className="install-steps">
    <img src={`${import.meta.env.BASE_URL}icon-192.png`} alt="" width="84" height="84" />
    <ol>
      <li><Share aria-hidden="true" /> {id ? 'Ketuk tombol Bagikan di Safari.' : 'Tap the Share button in Safari.'}</li>
      <li><PlusSquare aria-hidden="true" /> {id ? 'Pilih Tambah ke Layar Utama.' : 'Choose Add to Home Screen.'}</li>
      <li><Smartphone aria-hidden="true" /> {id ? 'Buka gamenya dari ikon itu. Langsung layar penuh.' : 'Open the game from its icon. It fills the screen.'}</li>
    </ol>
  </div>;
}
