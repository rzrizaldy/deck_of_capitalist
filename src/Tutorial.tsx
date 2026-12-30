import { useEffect, useRef, useState } from 'react';
import { Play, RotateCcw, X } from 'lucide-react';
import { getVolume, syncMute } from './game/audio';
import { useDialog } from './motion';
import { publicAsset } from './publicAsset';
import './tutorial.css';

type Locale = 'id' | 'en';
const file = (locale: Locale, kind: 'mp4' | 'vtt' | 'webp') => publicAsset(`assets/tutorial/${locale}.${kind}`);

/** The narrated lesson. Game audio stays silent while it is open. */
export function Tutorial({ locale, muted, onClose, onStart }: {
  locale: Locale; muted: boolean; onClose: () => void; onStart?: () => void;
}) {
  const id = locale === 'id';
  const title = id ? 'Belajar main dalam semenit' : 'Learn to play in a minute';
  const video = useRef<HTMLVideoElement>(null);
  const [ended, setEnded] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    syncMute(true);
    return () => syncMute(muted);
  }, [muted]);
  useEffect(() => {
    const player = video.current;
    if (!player) return;
    player.volume = getVolume() || 1;
    // Opened by a tap, so sound is allowed. If not, the controls are right there.
    player.play()?.catch(() => undefined);
    return () => player.pause();
  }, []);
  const replay = () => {
    setEnded(false);
    if (!video.current) return;
    video.current.currentTime = 0;
    video.current.play()?.catch(() => undefined);
  };
  return <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
    <section ref={useDialog(onClose)} className="tutorial" role="dialog" aria-modal="true" aria-label={title} onMouseDown={e => e.stopPropagation()}>
      <button className="icon-button tutorial-close" onClick={onClose} aria-label={id ? 'Tutup video' : 'Close video'}><X aria-hidden /></button>
      <video ref={video} src={file(locale, 'mp4')} poster={file(locale, 'webp')} controls playsInline preload="auto" aria-label={title}
        onPlay={() => setEnded(false)} onEnded={() => setEnded(true)} onError={() => setFailed(true)}>
        <track kind="captions" src={file(locale, 'vtt')} srcLang={locale} label={id ? 'Indonesia' : 'English'} default />
      </video>
      {failed && <p role="alert">{id ? 'Videonya tidak bisa diputar di sini. Buka Cara main untuk versi tulisannya.' : 'This video won’t play here. Open How to play for the written version.'}</p>}
      {ended && !failed && <div className="tutorial-end">
        <button className="secondary large" onClick={replay}><RotateCcw aria-hidden /> {id ? 'Tonton lagi' : 'Watch again'}</button>
        <button className="primary large" onClick={onStart ?? onClose}>{onStart ? (id ? 'Mulai main' : 'New game') : (id ? 'Oke, paham' : 'Got it')}</button>
      </div>}
    </section>
  </div>;
}

/** Sits on top of the written rules. */
export function TutorialCard({ locale, onOpen }: { locale: Locale; onOpen: () => void }) {
  const id = locale === 'id';
  return <button className="tutorial-card" onClick={onOpen}>
    <span className="tutorial-thumb"><img src={file(locale, 'webp')} alt="" /><Play aria-hidden /></span>
    <span><strong>{id ? 'Baru pertama main?' : 'First time here?'}</strong>
      <small>{id ? 'Tonton videonya dulu. Kurang dari semenit.' : 'Watch the video first. It takes under a minute.'}</small></span>
  </button>;
}
