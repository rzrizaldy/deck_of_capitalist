import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import word from './brand/allrize-word.svg';
import { playEntrance, prepareEntrance } from './game/audio';
import { gameTitle } from './game/deal';
import { visit } from './game/storage';
import { publicAsset } from './publicAsset';
import './splash.css';

const ACES = ['♠', '♥', '♣', '♦'];
const CARDS = Array.from({ length: 16 }, (_, i) => i);
const u = (n: number) => `calc(${n.toFixed(2)} * var(--u))`;
const place = (x: number, y: number, turn: number) => `translate(${u(x)},${u(y)}) rotate(${turn.toFixed(1)}deg)`;

/** Follows assets/audio/riffle.mp3: split, riffle .20–.80 s, bridge .90–1.22 s, square up 1.25 s, fly out 1.33 s. */
const LENGTH = 1900;
function shuffle(card: Element, i: number) {
  const side = i % 2 ? 1 : -1;
  const ace = i >= CARDS.length - ACES.length;
  const n = i - (CARDS.length - ACES.length);
  const start = ace ? place((n - 1.5) * 112, Math.abs(n - 1.5) ** 2 * 15, (n - 1.5) * 13) : place(0, 0, 0);
  const packet = place(side * 128, 14 - i * 1.4, side * 13);
  const deck = place(0, 24 - i * 1.5, 0);
  const drop = 200 + 600 * i / CARDS.length;
  const angle = i / CARDS.length * Math.PI * 2 + .3;
  const at = (ms: number) => ms / LENGTH;
  card.animate([
    { offset: 0, transform: start, easing: 'ease-out' },
    { offset: at(170), transform: packet },
    { offset: at(drop), transform: packet, easing: 'cubic-bezier(.4,0,.9,.6)' },
    { offset: at(drop + 85), transform: deck },
    { offset: at(900), transform: deck, easing: 'ease-out' },
    { offset: at(1020), transform: `translate(0,${u(12 - i * 4.6)}) rotate(${((i - 7.5) * .9).toFixed(1)}deg)`, easing: 'ease-in' },
    { offset: at(1240), transform: deck },
    { offset: at(1330), transform: deck, easing: 'cubic-bezier(.3,.1,.5,1)' },
    { offset: 1, transform: place(Math.cos(angle) * 800, Math.sin(angle) * 520, side * 260) },
  ], { duration: LENGTH, fill: 'forwards' });
}

export function Splash({ locale, muted, onEnter, onDone }: { locale: 'id' | 'en'; muted: boolean; onEnter: () => void; onDone: () => void }) {
  const root = useRef<HTMLButtonElement>(null);
  const opened = useRef(0);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => { prepareEntrance(); root.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    if (!leaving) return;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!calm) root.current?.querySelectorAll('.splash-card').forEach(shuffle);
    const timer = window.setTimeout(onDone, calm ? 350 : LENGTH);
    return () => window.clearTimeout(timer);
  }, [leaving, onDone]);
  const enter = useCallback(() => {
    if (opened.current) {
      // A second, separate tap skips the shuffle.
      if (performance.now() - opened.current > 350) onDone();
      return;
    }
    opened.current = performance.now();
    visit.enter();
    playEntrance(muted);
    setLeaving(true);
    onEnter();
  }, [muted, onDone, onEnter]);
  const id = locale === 'id';
  return <button ref={root} type="button" className={`splash game-frame${leaving ? ' leaving' : ''}`} onClick={enter}
    aria-label={`${id ? 'Masuk ke' : 'Enter'} ${gameTitle}`}>
    <span className="splash-table" style={{ backgroundImage: `url(${publicAsset('assets/splash-table.webp')})` }} />
    <span className="splash-stage" aria-hidden="true">
      {CARDS.map(i => {
        const n = i - (CARDS.length - ACES.length);
        return <span key={i} className={`splash-card${n >= 0 ? ' ace' : ''}${n % 2 ? ' red' : ''}`} style={{ '--n': n } as CSSProperties}>
          {n >= 0 && <><b>A<i>{ACES[n]}</i></b><b>A<i>{ACES[n]}</i></b></>}
        </span>;
      })}
      <img className="splash-chip" src={publicAsset('assets/allrize-chip.webp')} alt="" />
    </span>
    <span className="splash-copy">
      <img src={word} alt="allrize.tech" />
      <strong>{id ? 'Ketuk untuk masuk' : 'Tap to enter'}</strong>
    </span>
    <small>© 2026 allrize.tech. All rights reserved.</small>
  </button>;
}
