import { useEffect, useLayoutEffect, useRef } from 'react';
import { settleSound, prefersReducedMotion, pulseHaptic } from './game/audio';
import type { Card } from './game/types';

// All beats are relative to one commit. A dropped frame skips elapsed beats
// instead of playing a pile of delayed sounds when the tab returns.
export function useTimeline() {
  const frame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  return (beats: [number, () => void][]) => {
    const start = performance.now();
    const tick = (now: number) => {
      let current;
      while (beats.length && now - start >= beats[0][0]) current = beats.shift();
      current?.[1]();
      if (beats.length) frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
  };
}

export function useHandMotion(cards: Card[]) {
  const ref = useRef<HTMLDivElement>(null);
  const previous = useRef(new Map<Element, number>());
  useLayoutEffect(() => {
    const positions = new Map<Element, number>();
    for (const card of ref.current?.children ?? []) {
      if (!(card instanceof HTMLElement)) continue;
      const old = previous.current.get(card);
      positions.set(card, card.offsetLeft);
      if (old !== undefined && old !== card.offsetLeft && !prefersReducedMotion()) {
        card.animate([{ translate: (old - card.offsetLeft) + 'px 0' }, { translate: '0 0' }],
          { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' });
      }
    }
    previous.current = positions;
  }, [cards]);
  return ref;
}

// Animate the real selected cards from their current screen positions.
export function flyToTable(hand: HTMLDivElement | null, discard: boolean, first = 250) {
  if (!hand || prefersReducedMotion()) return;
  const frame = hand.closest('main');
  const zone = frame?.querySelector(discard ? '.deck-count' : '.play-zone')?.getBoundingClientRect();
  if (!zone) return;
  const turned = document.documentElement.classList.contains('turned');
  const selected = hand.querySelectorAll('.selected');
  selected.forEach((card, i) => {
    const box = card.getBoundingClientRect();
    const slot = i - (selected.length - 1) / 2;
    const dx = zone.left + zone.width / 2 - box.left - box.width / 2;
    const dy = zone.top + zone.height / 2 - box.top - box.height / 2;
    const x = (turned ? dy : dx) + (discard ? 0 : slot * (turned ? box.height : box.width) * .76);
    const y = (turned ? -dx : dy) - (discard ? 0 : (turned ? zone.width : zone.height) * .12);
    card.animate([
      { translate: '0 0', opacity: 1, scale: 1 },
      { translate: x + 'px ' + y + 'px', opacity: 1, scale: discard ? .22 : .72, offset: .78 },
      { translate: x + 'px ' + y + 'px', opacity: 0, scale: discard ? .1 : .65 },
    ], { delay: i * (discard ? 22 : 58), duration: discard ? 210 : first + i * 67 + 55, easing: 'cubic-bezier(.2,.72,.25,1)', fill: 'forwards' });
  });
}

export function impact(muted: boolean, completed: boolean, empty: boolean) {
  settleSound(muted, completed, empty);
  pulseHaptic(completed ? [14, 18, 28] : 12);
}

export function useDialog(onClose: () => void) {
  const ref = useRef<HTMLElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const prior = document.activeElement;
    const buttons = () => [...dialog.querySelectorAll<HTMLElement>('button:not(:disabled), input, textarea, a[href], [tabindex="0"]')];
    buttons()[0]?.focus({ preventScroll: true });
    const key = (event: KeyboardEvent) => {
      if ([...document.querySelectorAll('[role=dialog]')].at(-1) !== dialog) return;
      if (event.key === 'Escape') {
        event.stopImmediatePropagation();
        close.current();
      } else if (event.key === 'Tab') {
        const list = buttons();
        const first = list[0], last = list.at(-1);
        if (document.activeElement === (event.shiftKey ? first : last)) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }
      }
    };
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('keydown', key, true);
      if (prior instanceof HTMLElement) prior.focus({ preventScroll: true });
    };
  }, []);
  return ref;
}
