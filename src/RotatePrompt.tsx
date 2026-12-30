import { RotateCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { enterFullscreenLandscape, goFullscreenOnFirstTap, needsHomeScreen } from './fullscreen';
import { unlockAudio } from './game/audio';
import { gameTitle } from './game/deal';

export function RotatePrompt({ locale }: { locale: 'id' | 'en' }) {
  const [requested, setRequested] = useState(false);
  const id = locale === 'id';
  useEffect(goFullscreenOnFirstTap, []);
  useEffect(() => {
    const portrait = matchMedia('(orientation: portrait) and (max-width:540px), (orientation: portrait) and (pointer:coarse)');
    const update = () => document.documentElement.classList.toggle('turned', requested && portrait.matches);
    update();
    portrait.addEventListener('change', update);
    return () => {
      portrait.removeEventListener('change', update);
      document.documentElement.classList.remove('turned');
    };
  }, [requested]);
  const turn = async () => {
    unlockAudio();
    // The CSS transform works immediately, also in sandboxed embeds and iOS.
    setRequested(true);
    await enterFullscreenLandscape();
  };
  return <section className="turn-prompt">
    <div>
      <span>{gameTitle}</span>
      <RotateCw aria-hidden="true" />
      <h1>{id ? 'Main mendatar' : 'Play in landscape'}</h1>
      <p>{id ? 'Miringkan HP supaya semua kartu kelihatan.' : 'Turn your phone sideways to see all eight cards.'}</p>
      <button onClick={() => void turn()}><RotateCw aria-hidden="true" />{id ? 'Putar layar' : 'Rotate screen'}</button>
      <small>{needsHomeScreen()
        ? id ? 'Mau layar penuh di iPhone? Ketuk Bagikan, lalu Tambah ke Layar Utama.' : 'Want full screen on iPhone? Tap Share, then Add to Home Screen.'
        : id ? 'Rotasi otomatis terkunci? Tombol ini tetap bisa dipakai.' : 'Works even when auto-rotate is off.'}</small>
    </div>
  </section>;
}
