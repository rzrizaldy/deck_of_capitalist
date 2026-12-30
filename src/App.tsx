import { Portrait } from './Portrait';
import { CityButton } from './city/City';
import { BonusTicket, DistrictBar, DistrictToast, ProjectPicker } from './CityRules';
import { cityWorth, tallyBonuses } from './cityCopy';
import { archiveCity, menuCity } from './city/collection';
import { enterFullscreenLandscape } from './fullscreen';
import { AppleInstallSteps, InstallButton } from './Install';
import { RotatePrompt } from './RotatePrompt';
import { Splash } from './Splash';
import { noteAction, noteLesson, noteState, setStats, startStats, statsOn } from './stats';
import { Tutorial, TutorialCard } from './Tutorial';
import { dailyDeal, dealCode, featuredDeal, openingScore, readDeal, readInvite, type Deal } from './game/deal';
import { ActionIcon } from './ActionIcon';
import { examplePattern } from './game/patterns';
import { createPortal } from 'react-dom';
import { storage, visit } from './game/storage';
import { flyToTable, impact, useDialog, useHandMotion, useTimeline } from './motion';
import { publicAsset } from './publicAsset';
import { useCallouts } from './useCallouts';
import { pickCallout } from './game/callouts';
import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  Play, Swords, ScrollText, Layers, BookOpen, Building2, Coins, Crown, Music, RotateCcw,
  ArrowDownUp, Eye, Maximize2, Minimize2, Settings, Sparkles, Target, Trash2, Trophy, Volume2, VolumeX, Wrench, X,
} from 'lucide-react';
import {
  chipTick, scoreDelayMs, getVolume, isBgmEnabled, getVoiceMode, setVoiceMode, playCallout, playCompanionSfx, playSound, pulseHaptic, setBgmEnabled, setVolume,
  syncMute, watchVisibility, prefersReducedMotion, startBgm, stopBgm, unlockAudio,
} from './game/audio';
import { CARD_TEMPLATES, GROUPS, HANDS } from './game/data';
import { chipsForMarket, allCards, deckSize, MARKET_DIFFICULTY, gameTarget, MAX_TYCOONS, MIN_DECK_SIZE, priceFor, scoreHand } from './game/engine';
import { clearSave, loadSave, migrateLegacySave, recordDuel, recordHighScore, saveGame, topDuels } from './game/persistence';
import { gameReducer, initialState } from './game/reducer';
import type { Card, Consumable, Difficulty, GameAction, GameState, GroupKey, ScoreBreakdown, Tycoon } from './game/types';

const CityStage = lazy(() => import('./city/CityStage'));
const ShareResult = lazy(() => import('./Share'));

type Dispatch = React.Dispatch<Parameters<typeof gameReducer>[1]>;
type Locale = 'id' | 'en';
type HandSort = 'class' | 'rank';
const LOCALE_KEY = 'doc-locale';
const PROSPERITY_URL = 'https://deck-of-prosperity.allrize.tech/';
const LocaleContext = createContext<Locale>('id');
const useLocale = () => useContext(LocaleContext);
const CalloutContext = createContext<string | null>(null);
const tr = (locale: Locale, english: string, indonesian: string) => locale === 'id' ? indonesian : english;
const localizedGroup = (group: keyof typeof GROUPS, locale: Locale) => tr(locale, ({ RESIDENTIAL: 'Residential', COMMERCIAL: 'Commercial', INDUSTRIAL: 'Industrial', UTILITY: 'Utility', TRANSPORT: 'Transport' } as const)[group], GROUPS[group].label);
const localizedHand = (hand: ScoreBreakdown['hand'], locale: Locale) => tr(locale, ({ HIGH_ASSET: 'High Asset', PAIR: 'Pair', TWO_PAIRS: 'Two Pairs', THREE_KIND: 'Three of a Kind', STRAIGHT: 'Straight', FLUSH: 'Flush', FULL_HOUSE: 'Full House', FOUR_KIND: 'Four of a Kind', STRAIGHT_FLUSH: 'Straight Flush' } as const)[hand], HANDS[hand].name);
const localizedModifier = (modifier: GameState['modifier'], locale: Locale) => {
  const english = ({ BANJIR: ['Flood', 'Residential assets score 0 this market.'], MACET: ['Gridlock', 'Transport assets score half chips this market.'], MATI_LAMPU: ['Blackout', 'Utility assets score 0 this market.'], GANJIL_GENAP: ['Odd-Even', `Only ${modifier.parity ?? 'odd'}-chip assets score this market.`], SIDAK: ['Inspection', 'Tycoon effects are disabled this market.'], MUSIM_KAWIN: ['Mating Season', 'Commercial chips double. All others lose 20%.'], REKLAMASI: ['Reclamation', 'Three random assets are removed for this market only.'] } as const)[modifier.id];
  return locale === 'en' ? { name: english[0], summary: english[1] } : modifier;
};
const localizedConsumable = (item: Consumable, locale: Locale) => locale === 'id' ? item : ({
  SERTIFIKAT: { ...item, name: 'Certificate', description: 'Move one card to the next class.' },
  NOTARIS: { ...item, name: 'Notary', description: 'Copy one selected deed into your discard pile.' },
  PUNGLI: { ...item, name: 'Payoff', description: 'Draw a new market event. Reclamation is off the table.' },
  UANG_PELICIN: { ...item, name: 'Grease Money', description: 'Gain one extra hand for this market only.' },
  SITA: { ...item, name: 'Seizure', description: 'Permanently remove 3 cards. Keep at least 32.' },
}[item.id]);

const money = (value: number) => value.toLocaleString('en-US');
const cardArt = (card: Card) => card.artId
  ? publicAsset(`assets/cards/${card.artId}.webp`)
  : publicAsset(`assets/classes/${card.group.toLowerCase()}.webp`);
const GROUP_SORT_ORDER = { RESIDENTIAL: 0, COMMERCIAL: 1, INDUSTRIAL: 2, UTILITY: 3, TRANSPORT: 4 } as const;
const clearedPercent = (score: number, target: number) =>
  Math.max(0, Math.min(100, Math.floor((score / Math.max(1, target)) * 100)));

const COMPANIONS = {
  gemoy: {
    name: 'AntekAsync',
    title: 'The All-Caps Enforcer',
    asset: publicAsset('assets/companions/gemoy.webp'),
    intro: 'THEY OWN THE BLOCK. WE HOLD THE CARDS!',
  },
  soloman: {
    name: 'Soloman',
    title: 'The Royal Counselor',
    asset: publicAsset('assets/companions/soloman.webp'),
    intro: 'Let them bid first. We’ll count the chips.',
  },
} as const;

function AnimatedNumber({ value, active = false, duration = 460 }: { value: number; active?: boolean; duration?: number }) {
  const [shown, setShown] = useState(duration < 460 && !prefersReducedMotion() ? 0 : value);
  const current = useRef(shown);
  useEffect(() => {
    const from = current.current;
    if (from === value || prefersReducedMotion()) {
      current.current = value;
      setShown(value);
      return;
    }
    const started = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const progress = Math.min(1, (now - started) / duration);
      current.current = Math.round(from + (value - from) * (1 - (1 - progress) ** 3));
      setShown(current.current);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, duration]);
  return <span className={active ? 'number-pop' : ''}>{money(shown)}</span>;
}

/** Shared horizontal fill used by the HUD and the table medallion. */
function ProgressRail({ score, target, tone = 'hud' }: { score: number; target: number; tone?: 'hud' | 'table' }) {
  const percent = clearedPercent(score, target);
  return (
    <div
      className={`progress-rail ${tone} ${percent >= 100 ? 'cleared' : ''}`}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-label={`Market target ${percent}% cleared`}
    >
      <i style={{ width: `${percent}%` }} />
    </div>
  );
}

function AudioControls({ state, dispatch, compact = false }: { state: GameState; dispatch: Dispatch; compact?: boolean }) {
  const locale = useLocale();
  const [volume, setLevel] = useState(() => getVolume());
  const [bgm, setBgm] = useState(() => isBgmEnabled());
  const toggleMute = () => {
    unlockAudio();
    dispatch({ type: 'SET_MUTED', muted: !state.muted });
  };
  const changeVolume = (next: number) => {
    unlockAudio();
    setLevel(setVolume(next));
    if (!state.muted && next > 0) playSound('select', false);
  };
  const toggleBgm = () => {
    unlockAudio();
    const next = setBgmEnabled(!bgm);
    setBgm(next);
    if (next && !state.muted && state.phase !== 'menu') startBgm(false, state.phase !== 'playing');
  };
  return (
    <div className={`audio-controls ${compact ? 'compact' : ''}`}>
      <button
        className={compact ? 'icon-button' : ''}
        onClick={toggleMute}
        aria-pressed={state.muted}
        aria-label={state.muted ? 'Unmute sound' : 'Mute sound'}
      >
        {state.muted ? <VolumeX /> : <Volume2 />}{!compact && <span>{tr(locale, 'Sound', 'Suara')}</span>}
      </button>
      {!compact && (
        <>
          <input
            className="volume-slider"
            type="range"
            min={0}
            max={100}
            step={5}
            value={Math.round(volume * 100)}
            onChange={(event) => changeVolume(Number(event.target.value) / 100)}
            aria-label="Volume"
            title={`Volume ${Math.round(volume * 100)}%`}
          />
          <button
            className={bgm ? '' : 'off'}
            onClick={toggleBgm}
            aria-pressed={bgm}
            aria-label={bgm ? 'Turn background music off' : 'Turn background music on'}
          >
            <Music /><span>{tr(locale, 'Music', 'Musik')}</span>
          </button>
        </>
      )}
    </div>
  );
}

function SettingsPanel({ state, dispatch, onClose }: { state: GameState; dispatch: Dispatch; onClose: () => void }) {
  const locale = useLocale();
  const [voices,setVoices]=useState(getVoiceMode);
  const [stats, setStatsChecked] = useState(statsOn);
  return (
    <Modal title={tr(locale, 'Settings', 'Pengaturan')} onClose={onClose} className="settings-modal">
      <section className="settings-section">
        <h3>{tr(locale, 'Sound & music', 'Suara dan musik')}</h3>
        <AudioControls state={state} dispatch={dispatch} />
        <label className="voice-choice">
          {tr(locale,'Companion voice','Suara teman main')}
          <select value={voices} onChange={e=>{
            const mode=setVoiceMode(e.target.value as typeof voices);
            setVoices(mode);
            unlockAudio();
            if(mode!=='off')playCompanionSfx(state.companion,state.muted,'preview');
          }}>
            <option value="hand">{tr(locale,'Each hand','Setiap giliran')}</option>
            <option value="target">{tr(locale,'Beat the target','Saat target tercapai')}</option>
            <option value="off">{tr(locale,'Off','Mati')}</option>
          </select>
        </label>
      </section>
      <section className="settings-section">
        <label className="stats-choice">
          <input type="checkbox" checked={stats} onChange={event => { setStats(event.target.checked); setStatsChecked(event.target.checked); }} />
          <span>{tr(locale, 'Share anonymous play statistics', 'Kirim statistik main anonim')}
            <small>{tr(locale, 'Scores and play time only. No name, no contacts.', 'Cuma skor dan lama main. Tanpa nama atau kontak.')}</small></span>
        </label>
      </section>
      <section className="settings-section settings-twin">
        <p className="settings-hint">{tr(locale, 'Feeling Optimist for 🇮🇩?', 'Merasa optimis buat 🇮🇩?')}</p>
        <a className="settings-link settings-link--bright" href={PROSPERITY_URL} target="_blank" rel="noopener noreferrer">
          Deck of Prosperity
        </a>
      </section>
    </Modal>
  );
}

function FullscreenButton() {
  const [active, setActive] = useState(() => typeof document !== 'undefined' && Boolean(document.fullscreenElement));
  useEffect(() => {
    const sync = () => setActive(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);
  const toggle = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await enterFullscreenLandscape();
    } catch {
      // Some mobile browsers do not permit page fullscreen; the safe-area canvas remains usable.
    }
  };
  if (!document.fullscreenEnabled) return null; // iPhone Safari: a button here could never work.
  return <button className="icon-button fullscreen-button" onClick={() => void toggle()} aria-pressed={active} aria-label={active ? 'Exit full screen' : 'Full screen'} title={active ? 'Exit full screen' : 'Tap for full screen'}>{active ? <Minimize2 /> : <Maximize2 />}</button>;
}

function LanguageSwitch({ locale, setLocale }: { locale: Locale; setLocale: (locale: Locale) => void }) {
  return <div className="language-switch" role="group" aria-label="Language / Bahasa">
    <button className={locale === 'id' ? 'active' : ''} onClick={() => setLocale('id')} aria-pressed={locale === 'id'}>ID</button>
    <button className={locale === 'en' ? 'active' : ''} onClick={() => setLocale('en')} aria-pressed={locale === 'en'}>EN</button>
  </div>;
}

type ScoreStage = 'cards' | 'chips' | 'bonus' | 'multiplier' | 'total';
type Stamp = { card: Card; points: number };
interface ScoreSequence {
  score: ScoreBreakdown;
  stage: ScoreStage;
  stamps: Stamp[];
  landed: number;
  triggered: number;
  cleared: boolean;
  premium: boolean;
}

function ScoreCascade({ sequence }: { sequence: ScoreSequence }) {
  const locale = useLocale();
  const { score, stage, stamps, landed, triggered, cleared, premium } = sequence;
  const counting = stage === 'bonus';
  const running = tallyBonuses(score, triggered);
  const bonus = counting ? score.bonuses?.[triggered - 1] : undefined;
  const showMultiplier = counting || stage === 'multiplier' || stage === 'total';
  const showTotal = stage === 'total';
  const chips = counting ? running.chips : showMultiplier ? score.cardChips + score.bonusChips
    : stamps.slice(0, landed).reduce((sum, stamp) => sum + stamp.points, 0);
  const multiplier = counting ? running.mult : score.baseMultiplier + score.bonusMultiplier;
  const extra = counting ? running.xmult : score.multiplicative;
  const callout = score.contractBonus ? tr(locale, 'Contract paid', 'Kontrak selesai')
    : cleared ? tr(locale, 'Target cleared', 'Target tercapai')
    : !score.total ? tr(locale, 'No points', 'Skor nol')
    : premium ? tr(locale, 'Big hand', 'Kombo besar') : '';
  return <div className={'score-cascade stage-' + stage + (premium ? ' premium' : '')}>
    <span className="cascade-hand">{localizedHand(score.hand, locale)}</span>
    <div className="tally-row">
      {stamps.map(({ card, points }, index) => (
        <div key={card.instanceId} className={'tally-card' + (index < landed ? ' stamped' : '') + (!points ? ' blocked' : '')}
          style={{ '--paint': GROUPS[card.group].color, '--ink': GROUPS[card.group].ink } as React.CSSProperties}>
          <img src={cardArt(card)} alt="" />
          <div><b>{card.rank}</b><strong>+{points}</strong></div>
        </div>
      ))}
    </div>
    {!!score.bonuses?.length && <div className="tally-bonus">
      {bonus && <BonusTicket key={triggered} bonus={bonus} locale={locale} groupName={group => localizedGroup(group, locale)} />}
    </div>}
    <div className="tally-math">
      <strong key={landed + triggered} className={'tally-chips' + (landed ? ' counted' : '')}>{landed ? money(chips) : '–'}</strong>
      <span>×</span><strong className={'tally-mult' + (showMultiplier ? ' counted' : '')}>{showMultiplier ? multiplier : '–'}</strong>
      {score.multiplicative !== 1 && <span key={'x' + extra} className={'tally-extra' + (extra !== 1 ? ' counted' : '')}>{showMultiplier && extra !== 1 && '×' + Number(extra.toFixed(2))}</span>}
      <span>=</span>
      <strong className="tally-total">
        {showTotal ? <AnimatedNumber value={score.total} active duration={220} /> : '…'}
        {showTotal && <span className="tally-burst">{Array.from({ length: premium ? 18 : 7 }, (_, i) =>
          <i key={i} style={{ '--turn': i * 137.5 + 'deg', '--reach': 34 + (i * 19 % 45) } as React.CSSProperties} />)}</span>}
      </strong>
    </div>
    {showTotal && callout && <span className="tally-seal">{callout}</span>}
  </div>;
}

function AssetCard({ card, effective, selected = false, compact = false, onClick, onInspect, index }: {
  card: Card; effective?: number; selected?: boolean; compact?: boolean; onClick?: () => void; onInspect?: () => void; index?: number;
}) {
  const locale = useLocale();
  const group = GROUPS[card.group];
  const cardNameClass = card.name.length > 23 ? 'card-name card-name--very-long' : card.name.length > 16 ? 'card-name card-name--long' : 'card-name';
  const holdTimer = useRef<number>();
  const hoverTimer = useRef<number>();
  const held = useRef(false);
  const stopPreviewTimers = () => {
    if (holdTimer.current !== undefined) window.clearTimeout(holdTimer.current);
    if (hoverTimer.current !== undefined) window.clearTimeout(hoverTimer.current);
    holdTimer.current = undefined;
    hoverTimer.current = undefined;
  };
  useEffect(() => stopPreviewTimers, []);
  useEffect(() => { if (!onInspect) stopPreviewTimers(); }, [onInspect]);
  const beginHolding = () => {
    if (!onInspect || !onClick) return;
    held.current = false;
    stopPreviewTimers();
    holdTimer.current = window.setTimeout(() => {
      held.current = true;
      onInspect();
    }, 620);
  };
  const beginHoverPreview = () => {
    if (!onInspect || !onClick) return;
    stopPreviewTimers();
    hoverTimer.current = window.setTimeout(() => {
      held.current = true;
      onInspect();
    }, 2000);
  };
  return (
    <button
      className={`asset-card ${selected ? 'selected' : ''} ${compact ? 'compact' : ''} ${onInspect ? 'inspectable' : ''}`}
      style={{ '--group': group.color, '--group-ink': group.ink, '--card-index': index ?? 0 } as React.CSSProperties}
      onClick={() => {
        if (held.current) { held.current = false; return; }
        if (onClick) { onClick(); return; }
        onInspect?.();
      }}
      onPointerDown={beginHolding}
      onPointerUp={stopPreviewTimers}
      onPointerCancel={stopPreviewTimers}
      onPointerEnter={beginHoverPreview}
      onPointerLeave={stopPreviewTimers}
      onKeyDown={event => {
        if (event.key.toLowerCase() === 'i' && onInspect) { stopPreviewTimers(); onInspect(); }
      }}
      aria-pressed={selected}
      /* The ordinal is the 1-8 keyboard shortcut, so only selectable hand cards get one. */
      aria-label={`${onClick && index !== undefined ? `${index + 1}. ` : ''}${card.name}, ${effective ?? card.chips + card.bonus} chips`}
      type="button"
    >
      <img className="card-art" src={cardArt(card)} alt={onInspect ? `Inspect ${card.name} artwork` : ''} loading="lazy" />
      <span className="card-rank" aria-label={`Rank ${card.rank}`}>{card.rank}</span>
      {effective !== undefined && <span aria-hidden className={`live-chips ${effective === 0 ? 'off' : effective > card.chips + card.bonus ? 'up' : effective < card.chips + card.bonus ? 'down' : ''}`}><Coins />{effective}</span>}
      {onInspect && <span className="inspect-hint"  aria-hidden="true"><Eye /></span>}
      <span className="card-stripe" title={localizedGroup(card.group, locale)}>{localizedGroup(card.group, locale).slice(0,3).toUpperCase()}</span>
      <strong className={cardNameClass}>{card.name}</strong>
      {card.bonus > 0 && <span className="upgrade">+{card.bonus}</span>}
    </button>
  );
}

function CardPreview({ card, onClose }: { card: Card; onClose: () => void }) {
  const locale = useLocale();
  const group = GROUPS[card.group];
  return <div className="card-preview-backdrop" role="presentation" onMouseDown={onClose}>
    <section ref={useDialog(onClose)} className="card-preview" role="dialog" aria-modal="true" aria-label={`${card.name} card preview`} onMouseDown={(event) => event.stopPropagation()}>
      <button className="icon-button preview-close" onClick={onClose} aria-label="Close card preview"><X /></button>
      <span className="preview-rank" aria-label={`Rank ${card.rank}`}>{card.rank}</span>
      <img src={cardArt(card)} alt={`${card.name} pixel-noir property illustration`} />
      <div className="preview-vignette" />
      <div className="preview-details">
        <span style={{ '--preview-group': group.color } as React.CSSProperties}>{localizedGroup(card.group, locale)}</span>
        <h2>{card.name}</h2>
        <div><b><Coins /> {card.chips + card.bonus}</b>{card.bonus > 0 && <small>{tr(locale, 'Upgrade', 'Bonus')} +{card.bonus}</small>}</div>
        <p>{tr(locale, 'Click outside or press Esc to return.', 'Ketuk di luar kartu atau tekan Esc untuk kembali.')}</p>
      </div>
    </section>
  </div>;
}

function helperText(tycoon: Tycoon, locale: Locale) {
  if (locale === 'id') return tycoon.description;
  const { effect, xmult } = tycoon;
  const amount = effect.amount;
  const core = xmult ? ` Core ×${xmult}.` : '';
  switch (effect.kind) {
    case 'chips_per_group': return `+${amount} chips per ${localizedGroup(effect.group, locale)} card.${core}`;
    case 'mult_per_group': return `+${amount} mult per ${localizedGroup(effect.group, locale)} card.${core}`;
    case 'xmult_per_group': return `×${amount} per ${localizedGroup(effect.group, locale)} card.${core}`;
    case 'xmult_flat': return `×${amount} on every hand.${core}`;
    case 'xmult_per_hand': return `×${amount} on ${localizedHand(effect.hand, locale)}.${core}`;
    case 'xmult_hand_size': return `×${amount} when playing exactly ${effect.size} card.${core}`;
    case 'chips_for_hand': return `+${amount} chips on ${localizedHand(effect.hand, locale)}.${core}`;
    case 'interest_cap': return `Interest cap rises to $${amount}.${core}`;
    case 'shop_discount': return `${Math.round(100 * (1 - amount))}% off purchases and renovations.${core}`;
  }
}

function TycoonPreview({ tycoon, onClose }: { tycoon: Tycoon; onClose: () => void }) {
  const locale = useLocale();
  return <div className="card-preview-backdrop" role="presentation" onMouseDown={onClose}>
    <section ref={useDialog(onClose)} className="card-preview tycoon-preview" role="dialog" aria-modal="true" aria-label={`${tycoon.name} Tycoon card preview`} onMouseDown={(event) => event.stopPropagation()}>
      <button className="icon-button preview-close" onClick={onClose} aria-label="Close Tycoon preview"><X /></button>
      <Portrait person={tycoon} />
      <div className="preview-vignette" />
      <div className="preview-details">
        <span><Crown /> {tr(locale, 'Tycoon', 'Taipan')}</span>
        <h2>{tycoon.name}</h2>
        <p>{helperText(tycoon, locale)}</p>
        <small>{tr(locale, 'Recruits stay with you for the rest of the run.', 'Taipan ini ikut sampai akhir permainan.')}</small>
      </div>
    </section>
  </div>;
}

function TycoonCard({ tycoon, compact = false, bought = false, children, onInspect }: {
  tycoon: Tycoon; compact?: boolean; bought?: boolean; children?: React.ReactNode; onInspect?: () => void;
}) {
  const locale = useLocale();
  const content = <>
    <Portrait person={tycoon} />
    <div className="tycoon-card-copy">
      <span><Crown aria-hidden="true" /> {tr(locale, 'Tycoon', 'Taipan')}</span>
      <h3>{tycoon.name}</h3>
      {!compact && <p>{helperText(tycoon, locale)}</p>}
      {children}
    </div>
  </>;
  if (compact && onInspect) return <button className="tycoon-card compact tycoon-inspect" onClick={onInspect} aria-label={`Inspect ${tycoon.name} Tycoon card`} type="button">{content}</button>;
  return <article className={`tycoon-card ${compact ? 'compact' : ''} ${bought ? 'bought' : ''}`}>{content}</article>;
}

function ScoreFormula({ score, label }: { score: ScoreBreakdown | null; label: string }) {
  const locale = useLocale();
  if (!score) {
    return (
      <div className="score-formula muted">
        <span className="score-hand"><small>{label}</small></span>
        <strong className="score-math">{tr(locale, 'Pick 1–5 cards', 'Pilih 1–5 kartu')}</strong>
      </div>
    );
  }
  return (
    <div className="score-formula" aria-live="polite">
      <span className="score-hand">
        <small>{label}</small>
        <em>{localizedHand(score.hand, locale)}</em>
      </span>
      <strong className="score-math" aria-label={`${score.cardChips + score.bonusChips} times ${score.baseMultiplier + score.bonusMultiplier} times ${score.multiplicative.toFixed(2)} equals ${money(score.total)}`}>
        <span>{score.cardChips + score.bonusChips}</span>
        <i>×</i>
        <span>{score.baseMultiplier + score.bonusMultiplier}</span>
        {score.multiplicative !== 1 && <em>× {score.multiplicative.toFixed(2)}</em>}
        <b>= {money(score.total)}</b>
      </strong>
      {score.contractBonus && <span className="contract-hit">{tr(locale, 'Contract', 'Kontrak')} ×{score.contractBonus}</span>}
      {score.notes.length > 0 && <small className="score-notes">{score.notes.join(' · ')}</small>}
    </div>
  );
}

function Modal({ title, onClose, children, className = '' }: { title: string; onClose: () => void; children: React.ReactNode; className?: string }) {
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <section ref={useDialog(onClose)} className={`modal ${className}`.trim()} role="dialog" aria-modal="true" aria-label={title} onMouseDown={(event) => event.stopPropagation()}>
        <header><h2>{title}</h2><button className="icon-button" onClick={onClose} aria-label="Close"><X aria-hidden="true" /></button></header>
        <div className="modal-body">{children}</div>
      </section>
    </div>
  );
}

const HAND_RECIPES: Record<ScoreBreakdown['hand'], Array<{ group: keyof typeof GROUPS; rank: number }>> = {
  HIGH_ASSET: [{ group: 'RESIDENTIAL', rank: 9 }],
  PAIR: [{ group: 'RESIDENTIAL', rank: 5 }, { group: 'COMMERCIAL', rank: 5 }],
  TWO_PAIRS: [{ group: 'RESIDENTIAL', rank: 3 }, { group: 'COMMERCIAL', rank: 3 }, { group: 'UTILITY', rank: 7 }, { group: 'TRANSPORT', rank: 7 }],
  THREE_KIND: [{ group: 'RESIDENTIAL', rank: 6 }, { group: 'COMMERCIAL', rank: 6 }, { group: 'INDUSTRIAL', rank: 6 }],
  STRAIGHT: [{ group: 'RESIDENTIAL', rank: 3 }, { group: 'COMMERCIAL', rank: 4 }, { group: 'INDUSTRIAL', rank: 5 }, { group: 'UTILITY', rank: 6 }, { group: 'TRANSPORT', rank: 7 }],
  FLUSH: [{ group: 'TRANSPORT', rank: 2 }, { group: 'TRANSPORT', rank: 4 }, { group: 'TRANSPORT', rank: 6 }, { group: 'TRANSPORT', rank: 8 }],
  FULL_HOUSE: [{ group: 'RESIDENTIAL', rank: 7 }, { group: 'COMMERCIAL', rank: 7 }, { group: 'INDUSTRIAL', rank: 7 }, { group: 'UTILITY', rank: 3 }, { group: 'TRANSPORT', rank: 3 }],
  FOUR_KIND: [{ group: 'RESIDENTIAL', rank: 4 }, { group: 'COMMERCIAL', rank: 4 }, { group: 'INDUSTRIAL', rank: 4 }, { group: 'UTILITY', rank: 4 }],
  STRAIGHT_FLUSH: [{ group: 'TRANSPORT', rank: 3 }, { group: 'TRANSPORT', rank: 4 }, { group: 'TRANSPORT', rank: 5 }, { group: 'TRANSPORT', rank: 6 }, { group: 'TRANSPORT', rank: 7 }],
};

/**
 * The coloured mini-cards ARE the explanation of the pattern — matching colours
 * read as "same group" at a glance. The wording lives once, next to the name.
 */
function PortfolioRecipe({ hand }: { hand: keyof typeof HANDS }) {
  const locale = useLocale();
  const groups = HAND_RECIPES[hand];
  return (
    <div className="portfolio-recipe" aria-label={`${localizedHand(hand, locale)} ${tr(locale, 'card pattern', 'pola kartu')} `}>
      <div className="recipe-cards">
        {groups.map(({ group, rank }, index) => {
          const visual = GROUPS[group];
          return <span key={`${group}-${rank}-${index}`} style={{ '--recipe-color': visual.color, '--recipe-ink': visual.ink } as React.CSSProperties}>
            <b>{rank}</b><small>{localizedGroup(group, locale).slice(0, 1)}</small>
          </span>;
        })}
      </div>
    </div>
  );
}

/**
 * The chips x mult formula is the whole game and was only ever shown as a live
 * readout mid-hand. One worked example teaches it before the first card.
 */
function ScoringExample() {
  const locale = useLocale();
  const transport = GROUPS.TRANSPORT;
  const swatch = { '--recipe-color': transport.color, '--recipe-ink': transport.ink } as React.CSSProperties;
  return (
    <figure className="scoring-example">
      <div className="example-cards">
        <span style={swatch}>3<b>15</b></span><span style={swatch}>4<b>20</b></span><span style={swatch}>5<b>25</b></span><span style={swatch}>6<b>30</b></span><span style={swatch}>7<b>35</b></span>
      </div>
      <figcaption>{tr(locale, 'Five cards in a row, all the same colour. That’s a Straight Flush.', 'Angkanya berurutan dari 3 sampai 7 dan warnanya sama. Ini Straight Flush.')}</figcaption>
      <div className="example-maths">
        <span><small>{tr(locale, 'chips', 'chip')}</small><strong>125</strong></span>
        <i>×</i>
        <span><small>mult</small><strong>16</strong></span>
        <i>=</i>
        <span className="example-total"><small>{tr(locale, 'score', 'skor')}</small><strong>2,000</strong></span>
      </div>
      <figcaption>{tr(locale, 'Add up the chips on every card you play. Then multiply by the pattern bonus.', 'Jumlahkan chip pada kartu yang kamu mainkan. Lalu kalikan hasilnya dengan pengali pola.')}</figcaption>
    </figure>
  );
}

function Guide({ muted, onClose }: { muted: boolean; onClose: () => void }) {
  const locale = useLocale();
  const [lesson, setLesson] = useState(false);
  if (lesson) return <Tutorial locale={locale} muted={muted} onClose={() => setLesson(false)} />;
  return (
    <Modal title={tr(locale, 'How to play', 'Cara main')} onClose={onClose} className="guide-modal">
      <TutorialCard locale={locale} onOpen={() => { noteLesson(); setLesson(true); }} />
      <div className="guide-grid">
        <section>
          <h3>{tr(locale, 'How the score adds up', 'Cara menghitung skor')}</h3>
          <ScoringExample />
          <h3>{tr(locale, 'Each market', 'Di setiap pasar')}</h3>
          <ol>
            <li>{tr(locale, 'You have four plays to reach the target. You can swap cards three times.', 'Kamu punya empat giliran untuk mencapai target. Kamu bisa membuang kartu tiga kali.')}</li>
            <li>{tr(locale, 'Spend your winnings at the Night Market between rounds.', 'Lolos satu ronde? Kamu bisa belanja di Pasar Malam.')}</li>
            <li>{tr(locale, 'Miss one target and you’re out. Clear all eight to win.', 'Kalau giliran habis sebelum target tercapai, permainan berakhir. Lolos di delapan pasar, kamu menang.')}</li>
          </ol>
          <h3>{tr(locale, 'At the shop', 'Saat belanja')}</h3>
          <dl className="glossary">
            <div><dt>{tr(locale, 'Deed', 'Aset')}</dt><dd>{tr(locale, 'Each property has a rank, a colour and a chip value.', 'Tiap kartu punya nilai, warna, dan chip.')}</dd></div>
            <div><dt>{tr(locale, 'Group', 'Grup')}</dt><dd>{tr(locale, 'Four cards of one colour make a Flush.', 'Empat kartu sewarna jadi Flush.')}</dd></div>
            <div><dt>{tr(locale, 'Tycoon', 'Taipan')}</dt><dd>{tr(locale, 'A well-placed ally who boosts your score for the rest of the game.', 'Rekrut taipan untuk mendapat bonus sampai akhir permainan.')}</dd></div>
            <div><dt>{tr(locale, 'Renovate', 'Renovasi')}</dt><dd>{tr(locale, 'Add at least 5 chips to one card. Renovate it again for a bigger gain.', 'Renovasi menambah setidaknya 5 chip. Makin sering kartu yang sama direnovasi, makin besar tambahannya.')}</dd></div>
            <div><dt>{tr(locale, 'Liquidate', 'Jual')}</dt><dd>{tr(locale, 'Sell one card for $1. Keep at least 32 cards.', 'Jual satu kartu seharga $1. Sisakan minimal 32 kartu.')}</dd></div>
          </dl>
        </section>
        <section>
          <h3>{tr(locale, 'Card patterns', 'Pola kartu')}</h3>
          <p className="guide-note">{tr(locale, 'Ranks run from 1 to 10. The examples below show one way to make each pattern.', 'Nilai kartu mulai dari 1 hingga 10.')}</p>
          <div className="rank-list">
            {Object.entries(HANDS).map(([key, hand]) => (
              <div key={key} className="rank-row"><PortfolioRecipe hand={key as keyof typeof HANDS} /><span><strong>{localizedHand(key as keyof typeof HANDS, locale)}</strong><small>{locale === 'en' ? ({ HIGH_ASSET: 'No matching pattern. All chips count.', PAIR: 'Two matching ranks.', TWO_PAIRS: 'Two different matching ranks.', THREE_KIND: 'Three matching ranks.', STRAIGHT: 'Five consecutive ranks.', FLUSH: 'Four or five cards in one class.', FULL_HOUSE: 'Three matching ranks plus a pair.', FOUR_KIND: 'At least four matching ranks.', STRAIGHT_FLUSH: 'Five consecutive ranks in one class.' } as Record<string, string>)[key] : hand.description}</small></span><b>×{hand.multiplier}</b></div>
            ))}
          </div>
          <h3>{tr(locale, 'Grow your city', 'Bangun kotamu')}</h3>
          <p>{tr(locale, 'Assets that score get built. Build 3 of one colour and that district levels up, adding chips to every matching card. You also pick a free city project after rounds 1, 3 and 5.',
            'Kartu yang menghasilkan poin jadi bangunan di kotamu. Bangun tiga aset berbeda dengan warna yang sama untuk menaikkan level kawasan. Setiap kartu di kawasan itu lalu mendapat bonus chip. Setelah ronde 1, 3, dan 5, pilih satu proyek kota gratis.')}</p>
          <h3>{tr(locale, 'Contracts & early close', 'Kontrak dan bonus sisa giliran')}</h3>
          <p>{tr(locale, 'Before your first play, spend a discard on a contract if you like. Beat the target in rounds 1–7 and take $1 per unused hand, or play on for points.',
            'Sebelum giliran pertama, kamu bisa menukar satu kesempatan buang kartu dengan kontrak. Pada ronde 1 sampai 7, kamu bisa menutup pasar begitu target tercapai. Ambil $1 per sisa giliran atau terus main untuk menambah skor.')}</p>
          <h3>{tr(locale, 'Shortcuts', 'Pintasan keyboard')}</h3>
          <p>{tr(locale, '1–8 pick · Enter play · D discard · M mute · I inspect · Esc close', '1–8 pilih · Enter main · D buang · M suara · I detail · Esc tutup')}</p>
        </section>
      </div>
    </Modal>
  );
}

function Compendium({ onClose }: { onClose: () => void }) {
  const locale = useLocale();
  const [inspectedCard, setInspectedCard] = useState<Card | null>(null);
  const collectionGroups: GroupKey[] = ['COMMERCIAL', 'INDUSTRIAL', 'RESIDENTIAL', 'UTILITY', 'TRANSPORT'];
  return (
    <Modal title={tr(locale, 'Property Compendium', 'Katalog aset')} onClose={onClose} className="compendium-modal">
      <p className="compendium-hint">{tr(locale, 'Tap a card to see its artwork and chips.', 'Ketuk kartu untuk melihat gambarnya dan mengecek jumlah chip.')}</p>
      <div className="compendium">
        {collectionGroups.map((group) => (
          <section className="collection-column" key={group} style={{ '--collection-color': GROUPS[group].color } as React.CSSProperties}>
            <header><strong>{localizedGroup(group, locale)}</strong><small>10 → 1</small></header>
            <div className="collection-stack">
              {CARD_TEMPLATES.filter((template) => template.group === group).sort((a, b) => b.rank - a.rank).map((template, index) => {
                const card = { ...template, instanceId: `catalog-${group}-${index}`, bonus: 0 };
                return <AssetCard key={template.id} card={card} compact onInspect={() => setInspectedCard(card)} />;
              })}
            </div>
          </section>
        ))}
      </div>
      {inspectedCard && <CardPreview card={inspectedCard} onClose={() => setInspectedCard(null)} />}
    </Modal>
  );
}

const levelNames = { casual: 'Santai', trader: 'Pasar', tycoon: 'Kelas berat' };
function Challenge({ saved, quickSave, onStart, dispatch, onClose }: {
  saved: GameState | null; quickSave: GameState | null; onStart: (deal: Deal) => void; dispatch: Dispatch; onClose: () => void;
}) {
  const locale = useLocale();
  const [input, setInput] = useState(() => new URLSearchParams(location.hash.slice(1)).get('deal') ?? '');
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 10000);
    return () => clearInterval(timer);
  }, []);
  const today = dailyDeal(now);
  const featured = featuredDeal();
  const best = topDuels(featured.seed);
  const offer = readInvite(input);
  const describe = (deal: Deal) => deal.quick ? tr(locale, '4 hands', '4 giliran')
    : tr(locale, MARKET_DIFFICULTY[deal.difficulty].label, levelNames[deal.difficulty]);
  return <Modal title={tr(locale, 'Challenge a friend', 'Tantang teman')} onClose={onClose} className="challenge">
    <p>{tr(locale, 'Same deal. Highest score wins. Pass the phone or send a code when you finish.',
      'Siapa yang bisa mencetak skor lebih tinggi? Main bergantian di satu HP atau kirim kode ke teman setelah main.')}</p>
    {quickSave && <button className="secondary" onClick={() => dispatch({type:'LOAD',state:quickSave})}>
      {tr(locale, 'Resume duel', 'Lanjut duel')} · {dealCode(quickSave)} · {quickSave.player.handsLeft} {tr(locale,'left','giliran lagi')}</button>}
    {saved && <button className="secondary" onClick={() => dispatch({ type:'LOAD',state:saved })}>
      {tr(locale,'Resume challenge','Lanjut tantangan')} · {dealCode(saved)} · {saved.round}/8</button>}
    <form onSubmit={e => { e.preventDefault(); if (offer) onStart(offer); }}>
      <input autoComplete="off" autoCapitalize="characters" maxLength={1024} spellCheck={false} placeholder={tr(locale,'Paste a code or invite','Tempel kode atau undangan')} aria-label={tr(locale,'Deal code','Kode tantangan')} value={input} onChange={e=>setInput(e.target.value)} />
      <button className="secondary" disabled={!offer}>{tr(locale,'Play code','Mainkan')}{offer && ' · ' + describe(offer)}</button>
    </form>
    {offer?.rivalScore !== undefined && <strong>{tr(locale,'Score to beat','Skor lawan')} · {money(offer.rivalScore)}</strong>}
    {input && !offer && <span role="alert">{tr(locale,'Check the code and game edition.','Kode tidak cocok. Cek kodenya dan pastikan kalian main edisi yang sama.')}</span>}
    <div className="challenge-modes">
      <button className="primary" onClick={() => onStart(featured)}><Swords />{tr(locale,'Quick duel','Duel kilat')} · {describe(featured)}</button>
      <small>{dealCode(featured)} · {best.length ? tr(locale,'Best here ','Rekor duel ini ')+money(best[0])
        : tr(locale,'Beat ','Lewati ')+money(openingScore)}</small>
      <button className="secondary" onClick={() => onStart(dailyDeal())}>{tr(locale,'Daily deal','Tantangan harian')} · {dealCode(today)}</button>
      <small>{tr(locale,'8 markets · New deal at midnight Jakarta time','8 pasar · Kartu baru pukul 00.00 WIB')}</small>
    </div>
    <small>{tr(locale,'Each mode has one save. A fresh deal replaces that mode’s save.',
      'Kalau mulai lagi, permainan lama di mode ini akan terhapus. Mode lain tetap aman.')}</small>
  </Modal>;
}

function Menu({ state, challengeSave, quickSave, saved, highScore, legacyCleared, dispatch, locale, setLocale }: {
  state: GameState; challengeSave: GameState | null; quickSave: GameState | null; saved: GameState | null; highScore: number; legacyCleared: boolean; dispatch: Dispatch; locale: Locale; setLocale: (locale: Locale) => void;
}) {
  const [challenge, setChallenge] = useState(() => !!readDeal(new URLSearchParams(location.hash.slice(1)).get('deal') ?? ''));
  useEffect(() => {
    const open = () => setChallenge(!!readDeal(new URLSearchParams(location.hash.slice(1)).get('deal') ?? ''));
    window.addEventListener('hashchange', open);
    return () => window.removeEventListener('hashchange', open);
  }, []);
  const closeChallenge = () => {
    setChallenge(false);
    if (location.hash.startsWith('#deal=')) {
      try { history.replaceState(null, '', location.pathname + location.search); } catch { /* sandboxed iframe */ }
    }
  };
  const [difficulty, setDifficulty] = useState<Difficulty>(saved?.difficulty ?? 'trader');
  const [companion, setCompanion] = useState<GameState['companion']>(saved?.companion ?? 'gemoy');
  const startRun = () => { playSound('shuffle', state.muted); dispatch({ type: 'NEW_RUN', difficulty, companion }); };
  const [installHelp, setInstallHelp] = useState(false);
  const [lesson, setLesson] = useState(false);
  const [guide, setGuide] = useState(false);
  const [compendium, setCompendium] = useState(false);
  const [settings, setSettings] = useState(false);
  return (
    <main className="menu-screen game-frame">
      <div className="menu-shade" />
      <section className="menu-brand">
        <LanguageSwitch locale={locale} setLocale={setLocale} />
        <div className="title-lockup">
          <img src={publicAsset('assets/title.webp')} alt="Deck of Capitalist" />
        </div>
        <p className="eyebrow">{tr(locale, 'Jakarta, after hours', 'Jakarta, lewat tengah malam')}</p>
        <h1>{tr(locale, 'How much for Jakarta?', 'Jakarta dijual?')}</h1>
        <p className="menu-copy">{tr(locale, 'Start with a stall. Own the skyline by the eighth market.', 'Mulai dari warung tenda. Siapa tahu, delapan pasar lagi SCBD jadi milikmu.')}</p>
        <div className="high-score"><Trophy /> {tr(locale, 'Best score', 'Rekor')} <strong>{money(highScore)}</strong>
          <button className="challenge-launch" onClick={() => { playSound('select', state.muted); setChallenge(true); }}><Swords aria-hidden /> {tr(locale, 'Challenges · 1v1', 'Tantangan · 1v1')}{(challengeSave || quickSave) && ' •'}</button>
          <CityButton state={menuCity(state,saved ?? quickSave ?? challengeSave)} locale={locale} />
        </div>
      </section>
      <section className="menu-panel">
        {legacyCleared && <p className="notice">{tr(locale, 'Your old save no longer works. We kept your best score.', 'Permainan lama tak bisa dibuka. Mulai lagi, rekormu tetap tersimpan.')}</p>}
        <fieldset className="difficulty-picker">
          <legend>{tr(locale, 'Difficulty · target score only', 'Tingkat kesulitan · beda target')}</legend>
          {(['casual', 'trader', 'tycoon'] as Difficulty[]).map((item) => (
            <button key={item} className={difficulty === item ? 'active' : ''} aria-pressed={difficulty === item} onClick={() => { setDifficulty(item); playSound('select', state.muted); }} type="button">
              <strong>{tr(locale, MARKET_DIFFICULTY[item].label, levelNames[item])}</strong>
              <small>{tr(locale, MARKET_DIFFICULTY[item].description, ({ casual: 'Target 82%', trader: 'Target normal', tycoon: 'Target 160%' } as const)[item])}</small>
            </button>
          ))}
        </fieldset>
        <fieldset className="companion-picker">
          <legend>{tr(locale, 'Choose your Konco', 'Pilih teman main')}</legend>
          {(Object.entries(COMPANIONS) as [GameState['companion'], typeof COMPANIONS[keyof typeof COMPANIONS]][]).map(([id, buddy]) => (
            <button key={id} className={companion === id ? 'active' : ''} onClick={() => {
              setCompanion(id); unlockAudio();
              if(!(id==='gemoy' ? playCompanionSfx(id,state.muted,'preview') : playCallout(id,locale,pickCallout(id,locale,'start'),state.muted)))playSound('select',state.muted);
            }} type="button" aria-pressed={companion === id}>
              <img src={buddy.asset} alt="" />
              <span><strong>{buddy.name}{!state.muted && getVoiceMode()!=='off' && <Volume2 className="voice-listen" aria-hidden="true"/>}</strong><small>{tr(locale, buddy.title, id === 'gemoy' ? 'Tukang gebrak meja' : 'Penasihat istana')}</small></span>
            </button>
          ))}
        </fieldset>
        <div className="menu-actions">
          <button className="primary large" onClick={() => startRun()}><ActionIcon kind="deal" /> {tr(locale, 'New game', 'Mulai main')}</button>
          {saved && <button className="secondary large" onClick={() => { playSound('draw', state.muted); dispatch({ type: 'LOAD', state: saved }); }}>{tr(locale, 'Continue round', 'Lanjut ronde')} {saved.round}</button>}
          {!saved && !highScore && <button className="secondary large lesson-button" onClick={() => { noteLesson(); setLesson(true); }}><Play aria-hidden /> {tr(locale, 'Learn to play', 'Belajar dulu')}</button>}
        </div>
        <div className="menu-subactions">
          <button onClick={() => setGuide(true)}><BookOpen /> <span>{tr(locale, 'How to play', 'Cara main')}</span></button>
          <button onClick={() => setCompendium(true)}><Building2 /> <span>{tr(locale, 'Cards', 'Kartu')}</span></button>
          <button onClick={() => setSettings(true)}><Settings /> <span>{tr(locale, 'Settings', 'Pengaturan')}</span></button>
          <InstallButton locale={locale} onAppleHelp={() => setInstallHelp(true)} />
        </div>
      </section>
      {lesson && <Tutorial locale={locale} muted={state.muted} onClose={() => setLesson(false)} onStart={() => { setLesson(false); startRun(); }} />}
      {installHelp && <Modal title={tr(locale, 'Add to home screen', 'Tambah ke layar utama')} onClose={() => setInstallHelp(false)}><AppleInstallSteps locale={locale} /></Modal>}
      {guide && <Guide muted={state.muted} onClose={() => setGuide(false)} />}
      {challenge && <Challenge saved={challengeSave} quickSave={quickSave} onClose={closeChallenge} dispatch={action => { closeChallenge(); dispatch(action); }}
        onStart={deal => { closeChallenge(); playSound('shuffle', state.muted); dispatch({ type: 'NEW_RUN', ...deal, companion, challenge: true }); }} />}
      {compendium && <Compendium onClose={() => setCompendium(false)} />}
      {settings && <SettingsPanel state={state} dispatch={dispatch} onClose={() => setSettings(false)} />}
    </main>
  );
}

function Hud({ state, dispatch }: { state: GameState; dispatch: Dispatch }) {
  const locale = useLocale();
  const [guide, setGuide] = useState(false);
  const [settings, setSettings] = useState(false);
  const target = gameTarget(state);
  return (
    <>
      <header className="game-hud">
        <div className="round-mark">{state.quick ? <><span>{tr(locale,'Duel','Duel')}</span><strong>{5-state.player.handsLeft}<small>/4</small></strong></>
          : <><span>{tr(locale,'Market round','Ronde')}</span><strong>{state.round}<small>/8</small></strong></>}</div>
        <div className="market-progress" aria-label="Market progress">
          <div className="progress-figures">
            <span>{tr(locale, 'Portfolio', 'Skor')}</span>
            <strong><AnimatedNumber value={state.player.score} active /></strong>
            <em>{tr(locale, 'of', 'dari')}</em>
            <span>{tr(locale, 'Target', 'Target')}</span>
            <b>{money(target)}</b>
          </div>
          <ProgressRail score={state.player.score} target={target} />
        </div>
        <div className="hud-actions">
          <CityButton state={state} locale={locale} />
          <AudioControls state={state} dispatch={dispatch} compact />
          <button className="icon-button" onClick={() => setSettings(true)} aria-label={tr(locale, 'Settings', 'Pengaturan')}><Settings /></button>
          <FullscreenButton />
          <button className="icon-button" onClick={() => setGuide(true)} aria-label={tr(locale, 'Open rules', 'Buka aturan')}><BookOpen /></button>
          <button className="icon-button" onClick={() => dispatch({ type: 'GO_MENU' })} aria-label={tr(locale, 'Return to menu', 'Kembali ke menu')}><X /></button>
        </div>
      </header>
      {guide && <Guide muted={state.muted} onClose={() => setGuide(false)} />}
      {settings && <SettingsPanel state={state} dispatch={dispatch} onClose={() => setSettings(false)} />}
    </>
  );
}

function Intro({ state, dispatch }: { state: GameState; dispatch: Dispatch }) {
  const locale = useLocale();
  const modifier = localizedModifier(state.modifier, locale);
  const target = money(gameTarget(state));
  const buddy = COMPANIONS[state.companion];
  return <main className="intro-screen game-frame">
    <div className="intro-panel">
      <span className="eyebrow">{tr(locale, 'Round', 'Ronde')} 1 · {tr(locale, MARKET_DIFFICULTY[state.difficulty].label, levelNames[state.difficulty])}{state.challenge && ' · ' + dealCode(state)}{state.rivalScore !== undefined && tr(locale, ' · Beat ', ' · Lawan ') + money(state.rivalScore)}</span>
      <h1>{state.quick ? tr(locale,`Four hands. Reach ${target}.`,`4 giliran. Kejar ${target}.`) : tr(locale, `Reach ${target} in four hands.`, `Kejar ${target} dalam 4 giliran.`)}</h1>
      <div className="modifier-brief" role="note">
        <img src={publicAsset(`assets/modifiers/${state.modifier.art}.webp`)} alt="" />
        <span><b>{modifier.name}</b>{modifier.summary}</span>
      </div>
      {/* The first three things the player will actually touch, in order. The
          Night Market is deliberately left out — they meet it when they win. */}
      <ul className="intro-points">
        <li><Building2 aria-hidden="true" /><span>{tr(locale, 'Pick 1–5 cards. Try two of the same rank for a Pair.', 'Pilih 1–5 kartu. Dua kartu dengan nilai yang sama membentuk Pair.')}</span></li>
        <li><RotateCcw aria-hidden="true" /><span>{tr(locale, 'Tap the example to check the score. Can you beat it?', 'Ketuk contoh untuk melihat skornya. Bisa dapat skor lebih tinggi?')}</span></li>
        <li><Target aria-hidden="true" /><span>{tr(locale, 'Bad draw? Swap up to five cards at a time. You get three discards.', 'Buang 1–5 kartu untuk dapat kartu baru. Batasnya tiga kali per ronde.')}</span></li>
      </ul>
      <div className="intro-companion"><img src={buddy.asset} alt="" /><p><b>{buddy.name}</b><span>“{tr(locale, buddy.intro, state.companion === 'gemoy' ? 'GEDUNGNYA PUNYA MEREKA. LHO, KARTUNYA KOK DI KITA?' : 'Hitung dulu untungnya. Pamer belakangan.')}”</span></p></div>
      <div className="intro-actions">
        <button className="primary large" onClick={() => { playSound('draw', state.muted); dispatch({ type: 'BEGIN_RUN' }); }}><ActionIcon kind="deal" /> {tr(locale, 'Deal cards', 'Bagi kartu')}</button>
      </div>
    </div>
  </main>;
}

function CompanionRail({ state, prediction }: { state: GameState; prediction: ScoreBreakdown | null }) {
  const locale = useLocale();
  const buddy = COMPANIONS[state.companion];
  const remaining = Math.max(0, gameTarget(state) - state.player.score);
  const { handsLeft, discardsLeft } = state.player;
  const voice = (a: string, b: string, c: string, d: string) =>
    state.companion === 'gemoy' ? tr(locale, a, b) : tr(locale, c, d);
  const hint = () => {
    if (!remaining && state.quick) return tr(locale,'Ahead! How high can you go?', 'Target tercapai! Bisa lebih tinggi lagi?');
    if (!remaining) return state.round === 8
      ? tr(locale, 'One last chance at the record.', 'Sekalian pecahkan rekor, yuk.')
      : tr(locale, `Take $${handsLeft} or chase a new record?`, `Ambil $${handsLeft} atau kejar rekor?`);
    if (prediction) {
      const gap = remaining - prediction.total;
      if (prediction.total === 0) return voice('ZERO CHIPS!', 'LHO, KOK NOL CHIP?', 'Zero chips. Check the market.', 'Nol chip. Cek kondisi pasar dulu.');
      if (gap <= 0) return voice('WE OWN THIS ONE!', 'NAH, CUKUP INI!', 'The numbers check out.', 'Angkanya pas. Silakan tanda tangan.');
      if (handsLeft === 1) return tr(locale, `Still ${money(gap)} short. ${discardsLeft ? 'Try a discard?' : 'Try another pattern.'}`, `Masih kurang ${money(gap)}. ${discardsLeft ? 'BUANG KARTU DULU?' : 'Coba pola lain.'}`);
      if (prediction.contractBonus) return tr(locale, 'That seals the contract.', 'Mainkan ini untuk menyelesaikan kontrak.');
      if (state.selectedIds.length < 5) return voice('ROOM FOR ONE MORE!', 'MASIH MUAT, TAMBAH SATU LAGI?', 'Try adding a high card.', 'Coba tambah kartu bernilai tinggi.');
      return tr(locale, `That leaves ${money(gap)} to go.`, `Setelah ini, kurang ${money(gap)} poin.`);
    }
    if (handsLeft === 1) return voice('LAST CALL!', 'INI GILIRAN TERAKHIR, LHO.', 'One hand left. Check the score.', 'Giliran terakhir. Cek skornya.');
    if (state.contract?.kind === 'repeat' && !state.contract.complete && state.contract.patterns.length) {
      const name = localizedHand(state.contract.patterns[0], locale);
      return tr(locale, `Another ${name} pays ×1.5.`, `Ulangi ${name}. Skor ×1,5.`);
    }
    if (state.lastPlayerScore) return tr(locale, `${money(remaining)} to go in ${handsLeft} hands.`, `Kurang ${money(remaining)} poin. Sisa ${handsLeft} giliran.`);
    return voice('WHAT’S SELLING TONIGHT?', 'MALAM INI APA YANG LAKU?', 'Check the numbers before you sign.', 'Cek angkanya sebelum tanda tangan.');
  };
  const shout = useContext(CalloutContext);
  const line = prediction ? null : shout;
  const message = line ?? hint();
  return <section className="companion-rail" aria-label={`${buddy.name}, your Konco`}>
    <div className={'companion-bubble' + (line ? ' shout' : '')} key={message}><b>{buddy.name}</b><span>{message}</span></div>
    <img src={buddy.asset} alt={`${buddy.name}, ${buddy.title}`} />
  </section>;
}

function ConsumableRack({ state, dispatch }: { state: GameState; dispatch: Dispatch }) {
  const locale = useLocale();
  const selected = state.selectedIds.length;
  const canUse = (item: Consumable) => {
    if (item.id === 'SERTIFIKAT' || item.id === 'NOTARIS') return selected === 1;
    if (item.id === 'SITA') return selected === 3 && deckSize(state.player) + state.marketExile.length >= MIN_DECK_SIZE + 3;
    return true;
  };
  return <section className="consumable-rack" aria-label={tr(locale, 'Held market tools', 'Alat yang kamu bawa')}>
    <header><span>{tr(locale, 'Market tools', 'Alat pasar')}</span><b>{state.player.consumables.length}/2</b></header>
    {state.player.consumables.length ? <div>
      {state.player.consumables.map((item, index) => <article key={item.id + index}>
        <img src={publicAsset(`assets/consumables/${item.art}.webp`)} alt="" />
        <span><b>{localizedConsumable(item, locale).name}</b><small>{localizedConsumable(item, locale).description}</small></span>
        <button
          className="secondary"
          disabled={!canUse(item)}
          title={!canUse(item) ? item.id === 'SITA' ? tr(locale, 'Select exactly three deeds first.', 'Pilih tiga kartu dulu.') : tr(locale, 'Select exactly one deed first.', 'Pilih satu kartu dulu.') : undefined}
          onClick={() => { unlockAudio(); dispatch({ type: 'USE_CONSUMABLE', consumableId: item.id }); playSound('purchase', state.muted); pulseHaptic(7); }}
        >{tr(locale, 'Use', 'Pakai')}</button>
      </article>)}
    </div> : <p>{tr(locale, 'Win a market to buy one-use tools.', 'Setelah ronde pertama, kamu bisa beli alat sekali pakai.')}</p>}
  </section>;
}

function ContractDesk({ state, dispatch, prediction, busy }: {
  state: GameState; dispatch: Dispatch; prediction: ScoreBreakdown | null; busy: boolean;
}) {
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const contract = state.contract;
  const title = tr(locale, 'Market contract', 'Kontrak pasar');
  const names = { repeat: tr(locale, 'Repeat', 'Beruntun'), variety: tr(locale, 'Variety', 'Ragam') };
  const rewards = { repeat: '×1.5', variety: state.quick ? '×1.75' : '×1.25 · +$2' };
  const rules = {
    repeat: tr(locale, 'Play the same pattern twice in a row. Score ×1.5 on the second play.', 'Mainkan pola yang sama dua kali beruntun. Skor kedua dikali 1,5.'),
    variety: state.quick ? tr(locale,'Play three different patterns. The third scores ×1.75.', 'Mainkan tiga pola berbeda. Skor ketiga dikali 1,75.')
      : tr(locale, 'Play three different patterns. The third earns ×1.25 and $2.', 'Mainkan tiga pola berbeda. Skor ketiga dikali 1,25. Kamu juga dapat $2.'),
  };
  const locked = !!state.lastPlayerScore || !state.player.discardsLeft;
  const ready = !!prediction?.contractBonus;
  const sign = (kind: 'repeat' | 'variety') => {
    dispatch({ type: 'SIGN', kind });
    playSound('purchase', state.muted);
    setOpen(false);
  };
  return <>
    <button className={`contract-ticket ${contract?.complete ? 'paid' : ready ? 'ready' : ''}`}
      disabled={busy || (!contract && locked)} onClick={() => setOpen(true)}>
      <ScrollText aria-hidden />
      <span><strong>{contract ? names[contract.kind] : title}</strong>
        <small>{contract ? contract.complete ? tr(locale, 'Paid', 'Cair') + ' ✓'
          : ready ? rewards[contract.kind] : `${contract.patterns.length}/${contract.kind === 'repeat' ? 2 : 3} · ${rewards[contract.kind]}`
          : locked ? tr(locale, 'Closed', 'Tutup') : tr(locale, 'Choose · 1 discard', 'Biaya · 1× buang')}</small></span>
    </button>
    {open && createPortal(<Modal title={title} className="contract-modal" onClose={() => setOpen(false)}>
      <p>{contract ? rules[contract.kind] : tr(locale,
        'Before your first play, spend one discard to sign one optional contract for this market.',
        'Pilih kontrak sebelum giliran pertama. Biayanya satu kesempatan buang kartu.')}</p>
      {contract ? <strong>{contract.patterns.map(hand => localizedHand(hand, locale)).join(' → ') || '0'} {contract.complete && '✓'}</strong>
        : <div className="contract-options">{(['repeat', 'variety'] as const).map(kind =>
          <button key={kind} onClick={() => sign(kind)}><b>{names[kind]}</b><span>{rules[kind]}</span>
            <strong>{tr(locale, 'Sign', 'Ambil')} · {rewards[kind]}</strong></button>)}</div>}
      <p>{tr(locale, 'Only positive scores count. The bonus applies once, to the hand that completes the contract.',
        'Skor nol tidak dihitung. Kamu dapat bonus sekali saat kontrak selesai.')}</p>
    </Modal>, document.querySelector('.game-screen')!)}
  </>;
}

function DrawLedger({ state, onClose }: { state: GameState; onClose: () => void }) {
  const locale = useLocale();
  const { drawPile, discardPile } = state.player;
  const ranks = [...new Set(CARD_TEMPLATES.map(card => card.rank))];
  return <Modal title={tr(locale, 'Draw pile', 'Sisa dek')} onClose={onClose} className="ledger">
    <p>{drawPile.length} {tr(locale, 'left to draw', 'tersisa')} · {discardPile.length} {tr(locale, 'discarded', 'dibuang')} · {state.marketExile.length} {tr(locale, 'unavailable', 'di luar pasar')}</p>
    <table><thead><tr><th>{tr(locale, 'Class', 'Kelas')}</th>{ranks.map(rank => <th key={rank}>{rank}</th>)}</tr></thead>
      <tbody>{(Object.keys(GROUPS) as GroupKey[]).map(group => <tr key={group}>
        <th style={{borderLeft: '5px solid ' + GROUPS[group].color}}>{localizedGroup(group, locale)}</th>
        {ranks.map(rank => {
          const count = drawPile.filter(card => card.rank === rank && card.group === group).length;
          return <td key={rank} className={count ? '' : 'empty'}>{count || '·'}</td>;
        })}
      </tr>)}</tbody>
    </table>
    <p>{tr(locale, 'These are the cards left to draw. Discards shuffle back in when the pile runs out.', 'Ini kartu yang belum keluar. Kalau dek habis, kartu yang kamu buang akan diacak lagi.')}</p>
  </Modal>;
}

function PatternShelf({ state, dispatch }: { state: GameState; dispatch: Dispatch }) {
  const locale = useLocale();
  const { hand } = state.player;
  const pattern = useMemo(() => examplePattern(hand, state.modifier), [hand, state.modifier]);
  const ids = pattern?.cards.map(card => card.instanceId) ?? [];
  const active = ids.length === state.selectedIds.length && ids.every(id => state.selectedIds.includes(id));
  return <section className="pattern-shelf">
    {pattern ? <>
      <h3>{tr(locale, 'Try this one', 'Coba yang ini')}</h3>
      <div><button type="button" aria-pressed={active} onClick={() => {
        dispatch({ type: 'SELECT_PATTERN', ids: active ? [] : ids });
        playSound(active ? 'deselect' : 'select', state.muted);
      }}>
        <span className="mini-fan">{pattern.cards.map(card =>
          <i key={card.instanceId} style={{ background: GROUPS[card.group].color, color: GROUPS[card.group].ink }}>{card.rank}</i>)}</span>
        <span>{pattern.hand === 'HIGH_ASSET' ? tr(locale,'One card','Satu kartu') : localizedHand(pattern.hand, locale)} <b>×{HANDS[pattern.hand].multiplier}</b></span>
      </button></div>
    </> : <p>{tr(locale, 'No chips here. Try a discard.', 'Semua kartu bernilai nol. Coba buang beberapa.')}</p>}
  </section>;
}

function GameTable({ state, dispatch }: { state: GameState; dispatch: Dispatch }) {
  const locale = useLocale();
  const modifier = localizedModifier(state.modifier, locale);
  const [busy, setBusy] = useState(false);
  const [inspectedCard, setInspectedCard] = useState<Card | null>(null);
  const [inspectedTycoon, setInspectedTycoon] = useState<Tycoon | null>(null);
  const [sequence, setSequence] = useState<ScoreSequence | null>(null);
  const [showPatterns, setShowPatterns] = useState(false);
  const [ledger, setLedger] = useState(false);
  const [showcase, setShowcase] = useState(0);
  useEffect(() => {
    if (!showcase) return;
    const timer = window.setTimeout(() => setShowcase(0), 1900);
    return () => window.clearTimeout(timer);
  }, [showcase]);
  const timeline = useTimeline();
  const [reshuffling, setReshuffling] = useState(false);
  const [handSort, setHandSort] = useState<HandSort>('class');
  const selected = state.player.hand.filter((card) => state.selectedIds.includes(card.instanceId));
  const sortedHand = useMemo(() => [...state.player.hand].sort((left, right) => {
    if (handSort === 'rank') return left.rank - right.rank || left.group.localeCompare(right.group) || left.name.localeCompare(right.name);
    return GROUP_SORT_ORDER[left.group] - GROUP_SORT_ORDER[right.group] || left.rank - right.rank || left.name.localeCompare(right.name);
  }), [state.player.hand, handSort]);
  const handRef = useHandMotion(sortedHand);
  useEffect(() => {
    const screen = handRef.current?.closest('main');
    if (screen) screen.inert = busy;
    return () => { if (screen) screen.inert = false; };
  }, [busy, handRef]);
  const prediction = selected.length ? scoreHand(selected, state.player.tycoons, state) : null;
  const target = gameTarget(state);
  const remaining = Math.max(0, target - state.player.score);

  const toggle = (cardId: string) => {
    unlockAudio();
    const removing = state.selectedIds.includes(cardId);
    if (busy || (!removing && selected.length >= 5)) return;
    setShowcase(0);
    dispatch({ type: 'TOGGLE_CARD', cardId });
    playSound(removing ? 'deselect' : 'select', state.muted);
    pulseHaptic(5);
  };
  const play = () => {
    if (!selected.length || !prediction || busy) return;
    unlockAudio();
    setBusy(true);
    const reduced = prefersReducedMotion();
    const score = prediction;
    const first = scoreDelayMs();
    const stamps = sortedHand.filter(card => state.selectedIds.includes(card.instanceId))
      .map(card => ({ card, points: chipsForMarket(card, state.modifier) }));
    const cleared = remaining > 0 && score.total >= remaining;
    const premium = cleared || !!score.contractBonus || (score.total > 0 && score.baseMultiplier >= 6);
    const bonuses = score.bonuses ?? [];
    const stage = (stage: ScoreStage, landed = stamps.length, triggered = bonuses.length) =>
      setSequence({ score, stage, stamps, landed, triggered, cleared, premium });
    flyToTable(handRef.current, false, first);
    if (!reduced) stage('cards', 0, 0);
    playSound('play', state.muted);
    pulseHaptic(8);
    const finish = () => {
      dispatch({ type: 'PLAYER_PLAY' });
      setSequence(null);
      if (!reduced) setShowcase(score.total);
      setBusy(false);
    };
    const total = () => {
      stage('total');
      impact(state.muted, premium, !score.total);
    };
    if (reduced) { total(); timeline([[240, finish]]); return; }
    const beats: [number, () => void][] = stamps.map(({ points }, index) => [
      first + index * 125, () => {
        stage('chips', index + 1, 0);
        chipTick(index, !points, state.muted);
      },
    ]);
    // Every helper, district and project gets its own beat. A big engine speeds up
    // instead of making the player wait.
    const bonusAt = first + stamps.length * 125 + (stamps.length < 3 ? 125 : 0);
    const pace = Math.min(190, 1250 / Math.max(1, bonuses.length));
    const multiplyAt = bonusAt + bonuses.length * pace;
    timeline([
      ...beats,
      ...bonuses.map((_, index): [number, () => void] => [bonusAt + index * pace, () => {
        stage('bonus', stamps.length, index + 1);
        chipTick(Math.min(4, index), false, state.muted);
        pulseHaptic(5);
      }]),
      [multiplyAt, () => { stage('multiplier'); playSound('multiplier', state.muted); pulseHaptic(6); }],
      [multiplyAt + 250, total], [multiplyAt + (premium ? 875 : 700), finish],
    ]);
  };
  const discard = () => {
    if (!selected.length || busy || !state.player.discardsLeft) return;
    unlockAudio();
    setBusy(true);
    flyToTable(handRef.current, true);
    playSound('discard', state.muted);
    pulseHaptic(10);
    timeline([[prefersReducedMotion() ? 30 : 310, () => {
      dispatch({ type: 'PLAYER_DISCARD' });
      setBusy(false);
      playSound('draw', state.muted);
    }]]);
  };

  const reshuffles = state.reshuffles;
  const seenReshuffles = useRef(reshuffles);
  useEffect(() => {
    if (reshuffles === seenReshuffles.current) return;
    seenReshuffles.current = reshuffles;
    playSound('shuffle', state.muted);
    setReshuffling(true);
    const timer = window.setTimeout(() => setReshuffling(false), 640);
    return () => window.clearTimeout(timer);
  }, [reshuffles, state.muted]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (busy || event.repeat || event.altKey || event.ctrlKey || event.metaKey ||
          document.querySelector('[role=dialog]') || event.target instanceof HTMLInputElement ||
          (window.matchMedia('(orientation: portrait) and (max-width:540px), (orientation: portrait) and (pointer:coarse)').matches && !document.documentElement.classList.contains('turned'))) return;
      if (event.key === 'Enter' && event.target instanceof HTMLButtonElement) {
        if (!event.target.closest('.hand-cards, .pattern-shelf')) return;
        event.preventDefault();
      }
      if (event.key >= '1' && event.key <= '8') {
        const card = sortedHand[Number(event.key) - 1];
        if (card) {
          if (event.target instanceof HTMLButtonElement) event.target.blur();
          toggle(card.instanceId);
        }
      } else if (event.key === 'Enter') play();
      else if (event.key.toLowerCase() === 'd') discard();
      else if (event.key.toLowerCase() === 'm') dispatch({ type: 'SET_MUTED', muted: !state.muted });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <main className="game-screen game-frame" aria-busy={busy}>
      <Hud state={state} dispatch={dispatch} />
      <section className="table-layout">
        <aside className="commentary-panel">
          <CompanionRail state={state} prediction={prediction} />
          <div className="market-log" aria-live="polite">
            {state.rivalScore !== undefined ? <span className="duel-gap">{'Duel'} · {money(state.runScore + state.player.score)} / {money(state.rivalScore)}</span> : <span>{tr(locale, 'Market desk', 'Meja pasar')}</span>}
            <p>{busy
              ? tr(locale, 'Counting chips…', 'Menghitung chip…')
              : state.lastPlayerScore
                ? tr(locale,
                  `You hit ${money(state.lastPlayerScore.total)} with ${localizedHand(state.lastPlayerScore.hand, locale)}.`,
                  `Dapat ${money(state.lastPlayerScore.total)} dari ${localizedHand(state.lastPlayerScore.hand, locale)}.`)
                : tr(locale, 'Market effects are included. Tap the deck to see what’s left.', 'Skormu sudah memperhitungkan kondisi pasar. Ketuk dek untuk melihat sisa kartu.')}</p>
          </div>
        </aside>
        <section className={'play-zone' + (state.quick ? '' : ' has-districts') + (showcase ? ' showcase' : '')}>
          <div className="table-city" aria-hidden="true"><Suspense fallback={null}>
            <CityStage state={state} locale={locale} paused={!!sequence || ledger || !!inspectedCard || !!inspectedTycoon} />
          </Suspense></div>
          {!!showcase && <div className="city-gain" aria-hidden="true"><span>{tr(locale, 'City value', 'Nilai kota')}</span><b>+{cityWorth(showcase, locale)}</b></div>}
          {!state.quick && <DistrictToast state={state} locale={locale} groupName={group => localizedGroup(group, locale)} />}
          <div className="market-desk">
          <div className="market-target">
            <span><Target aria-hidden="true" /> {tr(locale, 'Market target', 'Target pasar')}</span>
            <strong>{money(target)}</strong>
            <ProgressRail score={state.player.score} target={target} tone="table" />
            <small>{remaining ? tr(locale, `${money(remaining)} to clear`, `Kurang ${money(remaining)} poin`) : tr(locale, 'Target cleared', 'Target tercapai')}</small>
          </div>
          <div className="market-modifier" role="note" aria-label={`${modifier.name}: ${modifier.summary}`}>
            <img src={publicAsset(`assets/modifiers/${state.modifier.art}.webp`)} alt="" />
            <span><b>{modifier.name}</b>{modifier.summary}</span>
          </div>
          <ContractDesk state={state} dispatch={dispatch} prediction={prediction} busy={busy} />
          </div>
          <ScoreFormula score={prediction} label={tr(locale, 'Score preview', 'Perkiraan skor')} />
          {!state.quick && <DistrictBar state={state} locale={locale} selected={selected} prediction={prediction} groupName={group => localizedGroup(group, locale)} />}
          <div className="table-center">
            {!!state.player.tycoons.length && <button className="shelf-switch" type="button" onClick={() => setShowPatterns(!showPatterns)}>
              {!showPatterns ? tr(locale, 'See example', 'Lihat contoh')
                : tr(locale, 'Your crew', 'Tim kamu')}
            </button>}
            {(!state.player.tycoons.length || showPatterns) && <PatternShelf state={state} dispatch={dispatch} />}
            {!!state.player.tycoons.length && !showPatterns && <section className="tycoon-shelf" aria-label={tr(locale, 'Your Tycoon helpers', 'Taipan di meja')}>
            <header><Crown aria-hidden="true" /><span>{tr(locale, 'Inner circle', 'Lingkar dalam')}</span><b>{state.player.tycoons.length}/{MAX_TYCOONS}</b></header>
            <div className="tycoon-lineup">
              {state.player.tycoons.map((tycoon) => <TycoonCard key={tycoon.id} tycoon={tycoon} compact onInspect={() => setInspectedTycoon(tycoon)} />)}
            </div>
          </section>}
          </div>
          <div className={`played-tray ${state.lastPlayedCards.length ? 'has-cards' : 'is-empty'}`} aria-live="polite">
            <span className="played-label">{state.lastPlayedCards.length ? tr(locale, 'Last play', 'Kartu terakhir') : tr(locale, 'Play your first portfolio', 'Pilih kartu pertamamu')}</span>
            <div className="played-cards">
              {state.lastPlayedCards.map((card, index) => <AssetCard key={card.instanceId} card={card} compact index={index} onInspect={() => setInspectedCard(card)} />)}
            </div>
          </div>
          {sequence && <div className="score-sequence" aria-hidden="true">
            <ScoreCascade sequence={sequence} />
          </div>}
          {!state.quick && !remaining && state.round < 8 && <button className="bank-early" disabled={busy}
            onClick={() => { playSound('purchase', state.muted); dispatch({ type: 'BANK' }); }}>
            <Coins /> {tr(locale, 'Close market', 'Tutup pasar')} · +${state.player.handsLeft}
          </button>}
          <div className="last-hands">
            <ScoreFormula score={state.lastPlayerScore} label={tr(locale, 'Last score', 'Skor terakhir')} />
          </div>
        </section>

        <aside className="player-panel" data-label={tr(locale, 'YOUR BANK', 'KANTONGMU')}>
          <div className="player-resource"><span>{tr(locale, 'Hands', 'Giliran')}</span><strong>{state.player.handsLeft}</strong></div>
          <div className="player-resource"><span>{tr(locale, 'Discards', 'Buang')}</span><strong>{state.player.discardsLeft}</strong></div>
          {state.quick ? <div className="player-resource gold"><span>{tr(locale,'Assets','Aset')}</span><strong>{state.city?.length ?? 0}</strong></div>
            : <div className="player-resource gold"><span>{tr(locale, 'Capital', 'Modal')}</span><strong>${state.player.cash}</strong></div>}
          <button disabled={busy} onClick={() => setLedger(true)} className={`deck-count ${reshuffling ? 'reshuffling' : ''}`}>
            <span><Layers /> {tr(locale, 'Draw pile', 'Sisa dek')}</span><b>{state.player.drawPile.length}</b>
            {reshuffling && <em aria-hidden="true">{tr(locale, 'reshuffled', 'diacak')}</em>}
          </button>
          {state.quick ? <div className="quick-code">{tr(locale,'Duel','Duel')}<b>{dealCode(state)}</b></div> : <ConsumableRack state={state} dispatch={dispatch} />}
        </aside>
      </section>

      <section className="hand-dock" aria-label="Your hand">
        <div ref={handRef} className="hand-cards">
          {sortedHand.map((card, index) => <AssetCard key={card.instanceId} card={card} index={index} selected={state.selectedIds.includes(card.instanceId)} effective={chipsForMarket(card, state.modifier)} onClick={() => toggle(card.instanceId)} onInspect={busy ? undefined : () => setInspectedCard(card)} />)}
        </div>
        <div className="play-actions">
          <div className="hand-sort" role="group" aria-label={tr(locale, 'Sort your hand', 'Urutkan kartu')}>
            <ArrowDownUp aria-hidden="true" />
            <button className={handSort === 'class' ? 'active' : ''} onClick={() => { setHandSort('class'); playSound('shuffle', state.muted); }} type="button">{tr(locale, 'Class', 'Kelas')}</button>
            <button className={handSort === 'rank' ? 'active' : ''} onClick={() => { setHandSort('rank'); playSound('shuffle', state.muted); }} type="button">{tr(locale, 'Rank', 'Nilai')}</button>
          </div>
          <button className="secondary" disabled={!selected.length || state.player.discardsLeft < 1 || busy} onClick={discard}><ActionIcon kind="discard" /> {tr(locale, 'Discard', 'Buang')} <small>{selected.length || ''}</small></button>
          <button className="primary" disabled={!selected.length || busy} onClick={play}><ActionIcon kind="play" /> {busy ? tr(locale, 'Scoring…', 'Menghitung…') : tr(locale, 'Play hand', 'Mainkan')}</button>
        </div>
      </section>
      {ledger && <DrawLedger state={state} onClose={() => setLedger(false)} />}
      {inspectedCard && <CardPreview card={inspectedCard} onClose={() => setInspectedCard(null)} />}
      {inspectedTycoon && <TycoonPreview tycoon={inspectedTycoon} onClose={() => setInspectedTycoon(null)} />}
    </main>
  );
}

function Shop({ state, dispatch }: { state: GameState; dispatch: Dispatch }) {
  const locale = useLocale();
  const [cardId, setCardId] = useState('');
  const [flash, setFlash] = useState<string | null>(null);
  const [spend, setSpend] = useState<{ amount: number; id: number } | null>(null);
  const shop = state.shop!;
  const shout = useContext(CalloutContext);
  const deck = allCards(state.player).sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name));
  const acquirePrice = priceFor(state.player, 4 + Math.floor(shop.acquisition.chips / 15));
  const renovatePrice = priceFor(state.player, 4 * (1 + shop.renovations));
  // Falling back to the first card in the rack keeps the highlight on screen and
  // survives a liquidate, which removes whatever was selected.
  const activeId = deck.some((card) => card.instanceId === cardId) ? cardId : (deck[0]?.instanceId ?? '');
  const picked = deck.find((card) => card.instanceId === activeId) ?? null;
  const canLiquidate = deckSize(state.player) > MIN_DECK_SIZE;

  const buy = useCallback((action: Parameters<typeof gameReducer>[1], key: string, cost: number) => {
    unlockAudio();
    dispatch(action);
    playSound(action.type === 'REROLL_SHOP' ? 'shuffle' : 'purchase', state.muted);
    pulseHaptic(8);
    setFlash(key);
    setSpend({ amount: cost, id: Date.now() });

  }, [dispatch, state.muted]);

  useEffect(() => {
    if (!spend) return;
    const timer = window.setTimeout(() => setSpend(null), 900);
    const unflash = window.setTimeout(() => setFlash(null), 520);
    return () => { window.clearTimeout(timer); window.clearTimeout(unflash); };
  }, [spend]);

  return (
    <main className="shop-screen game-frame">
      <Hud state={state} dispatch={dispatch} />
      <div className="shop-wrap">
        <header className="shop-heading">
          <div><span>{tr(locale, `Round ${state.round} secured`, `Lolos ronde ${state.round}`)}</span><h1>{tr(locale, 'The Night Market', 'Pasar Malam')}</h1><p className={shout ? 'shout' : ''}>{shout ? COMPANIONS[state.companion].name + ': ' + shout : state.banked ? tr(locale, `Early close · +$${state.banked}`, `Sisa giliran · +$${state.banked}`) : tr(locale, 'The right introduction costs money.', 'Kenalan gratis. Jasanya? Lain cerita.')}</p></div>
          <div className={`cash-pile ${spend ? 'spending' : ''}`}>
            <Coins /> ${state.player.cash}
            {spend && <b key={spend.id} className="spend-chip" aria-hidden="true">{spend.amount ? `−$${spend.amount}` : '+$1'}</b>}
          </div>
        </header>
        <section>
          <h2><Crown /> {tr(locale, 'Hire a Tycoon', 'Rekrut taipan')} <small>{state.player.tycoons.length}/{MAX_TYCOONS} {tr(locale, 'hired', 'direkrut')}</small></h2>
          <div className="shop-grid" key={shop.rerollCost}>
            {shop.tycoons.map((tycoon) => {
              const price = priceFor(state.player, tycoon.cost);
              const owned = state.player.tycoons.some((item) => item.id === tycoon.id);
              return <TycoonCard key={tycoon.id} tycoon={tycoon} bought={flash === tycoon.id}>
                <button
                  disabled={owned || state.player.cash < price || state.player.tycoons.length >= MAX_TYCOONS}
                  onClick={() => buy({ type: 'BUY_TYCOON', tycoonId: tycoon.id }, tycoon.id, price)}
                >{owned ? tr(locale,'Hired','Direkrut') : tr(locale, `Hire · $${price}`, `Rekrut · $${price}`)}</button>
              </TycoonCard>;
            })}
          </div>
        </section>
        <section>
          <h2><Building2 /> {tr(locale, 'Deed desk', 'Meja aset')}</h2>
          <div className="deed-market">
            <article className={`acquisition ${flash === 'acquire' ? 'bought' : ''}`}>
              <AssetCard card={{ ...shop.acquisition, instanceId: 'offer', bonus: 0 }} compact />
              <div>
                <h3>{tr(locale, 'New property', 'Aset baru')}</h3>
                <p>{tr(locale, `Add ${shop.acquisition.name} with +8 chips for the rest of this run.`, `${shop.acquisition.name} masuk dek dengan bonus 8 chip.`)}</p>
                <button disabled={state.player.cash < acquirePrice} onClick={() => buy({ type: 'BUY_ACQUISITION' }, 'acquire', acquirePrice)}>{tr(locale, 'Acquire', 'Beli')} · ${acquirePrice}</button>
              </div>
            </article>
            <article className={`deck-service ${flash === 'service' ? 'bought' : ''}`}>
              <h3>{tr(locale, 'Pick a card to renovate or sell', 'Pilih kartu untuk direnovasi atau dijual')}</h3>
              {/* A scrolling rack of real cards — picking your own deed should feel
                  like handling the deck, not filling in a form. */}
              <div className="deed-picker" role="radiogroup" aria-label="Choose a deed from your deck">
                {deck.map((card) => (
                  <AssetCard
                    key={card.instanceId}
                    card={card}
                    compact
                    selected={card.instanceId === activeId}
                    onClick={() => { setCardId(card.instanceId); playSound('select', state.muted); }}
                  />
                ))}
              </div>
              <div className="deed-actions">
                <div className="deed-action">
                  <button disabled={!picked || state.player.cash < renovatePrice} onClick={() => buy({ type: 'RENOVATE', cardId: activeId }, 'service', renovatePrice)}>
                    <Wrench /> {tr(locale, 'Renovate', 'Renovasi')} · ${renovatePrice}
                  </button>
                  <small>{picked && tr(locale,
                    `Upgrade #${shop.renovations + 1} · ${picked.name} from ${picked.chips + picked.bonus} to ${picked.chips + picked.bonus + 5 + Math.floor(picked.bonus / 5)} chips permanently.`,
                    `${picked.name} naik dari ${picked.chips + picked.bonus} ke ${picked.chips + picked.bonus + 5 + Math.floor(picked.bonus / 5)} chip.`)}
                  </small>
                </div>
                <div className="deed-action">
                  <button disabled={shop.liquidated || !canLiquidate} onClick={() => buy({ type: 'LIQUIDATE', cardId: activeId }, 'service', 0)}>
                    <Trash2 /> {shop.liquidated ? tr(locale, 'Liquidated', 'Terjual') : tr(locale, 'Liquidate · +$1', 'Jual · +$1')}
                  </button>
                  <small>{canLiquidate && picked
                    ? tr(locale, `Destroys ${picked.name} for $1. ${deck.length - 1} cards remain.`, `Jual ${picked.name} seharga $1. Sisa dek ${deck.length - 1} kartu.`)
                    : tr(locale, `Minimum deck size · ${MIN_DECK_SIZE}`, `Sisakan minimal ${MIN_DECK_SIZE} kartu.`)}
                  </small>
                </div>
              </div>
            </article>
          </div>
        </section>
        <section className="consumable-market">
          <h2><Coins /> {tr(locale, 'Market tools', 'Alat pasar')} <small>{state.player.consumables.length}/2 {tr(locale, 'held', 'disimpan')}</small></h2>
          <div className="consumable-offers">
            {shop.consumables.map((item) => {
              const price = priceFor(state.player, item.cost);
              return <article key={item.id} className={flash === item.id ? 'bought' : ''}>
                <img src={publicAsset(`assets/consumables/${item.art}.webp`)} alt="" />
                <div><h3>{localizedConsumable(item, locale).name}</h3><p>{localizedConsumable(item, locale).description}</p></div>
                <button disabled={state.player.cash < price || state.player.consumables.length >= 2} onClick={() => buy({ type: 'BUY_CONSUMABLE', consumableId: item.id }, item.id, price)}>{tr(locale, 'Buy', 'Beli')} · ${price}</button>
              </article>;
            })}
            {!shop.consumables.length && <p className="sold-out">{tr(locale, 'No tools left on this stall.', 'Alat di sini sudah habis.')}</p>}
          </div>
        </section>
      </div>
      <ProjectPicker state={state} locale={locale} dispatch={dispatch} />
      {/* Pinned outside the scroll region so the exit is never below the fold. */}
      <footer className="shop-footer">
        <button className="secondary" disabled={state.player.cash < shop.rerollCost} onClick={() => buy({ type: 'REROLL_SHOP' }, 'reroll', shop.rerollCost)}><RotateCcw /> {tr(locale, 'Reroll', 'Acak ulang')} · ${shop.rerollCost}</button>
        <button className="primary" onClick={() => { unlockAudio(); dispatch({ type: 'NEXT_ROUND' }); playSound('draw', state.muted); }}>{tr(locale, 'Enter round', 'Masuk ronde')} {state.round + 1}</button>
      </footer>
    </main>
  );
}

function Ending({ state, dispatch }: { state: GameState; dispatch: Dispatch }) {
  const [share, setShare] = useState(false);
  const locale = useLocale();
  const won = state.phase === 'victory';
  const shout = useContext(CalloutContext);
  return (
    <main className={`ending game-frame ${won ? 'won' : 'lost'}`} style={{ backgroundImage: `url(${publicAsset(`assets/generated/${won ? 'victory-jakarta.webp' : 'bankruptcy-jakarta.webp'}`)})` }}>
      <div className="ending-shade" />
      {share && <Suspense fallback={null}><ShareResult state={state} locale={locale} onClose={() => setShare(false)} /></Suspense>}
      <section>
        {won ? <Trophy /> : <Coins />}
        {state.quick ? <>
          <span>{tr(locale,'Quick duel','Duel kilat')} · {dealCode(state)} · {tr(locale,'4 hands','4 giliran')}</span>
          <h1>{state.rivalScore === state.runScore ? tr(locale,'Dead even!','Seri!')
            : state.rivalScore !== undefined ? (won ? tr(locale,'You win!','Kamu menang!') : tr(locale,'Rematch?','Tanding lagi?'))
            : won ? tr(locale,'Target cleared!','Target tercapai!') : gameTarget(state)-state.runScore===1 ? tr(locale,'One point short!','Kurang 1 poin!') : tr(locale, 'Play it again?', 'Coba lagi?')}</h1>
          <p>{state.rivalScore!==undefined
            ? tr(locale,'Score to beat ','Skor lawan ')+money(state.rivalScore)+'.'
            : tr(locale,'Your target was ','Targetmu ')+money(gameTarget(state))+'.'}</p>
        </> : <>
        <span>{won ? tr(locale, 'Eight markets conquered', 'Delapan pasar ditaklukkan') : tr(locale, `Run ended in round ${state.round}`, `Permainan berakhir di ronde ${state.round}`)}</span>
        <h1>{won ? tr(locale, 'The city is yours.', 'Kota ini milikmu.') : tr(locale, 'The bank called.', 'Banknya menelepon.')}</h1>
        <p>{won
          ? tr(locale, 'All eight markets. Even the skyline bears your name.', 'Delapan pasar beres. Sekarang gedungnya pakai namamu.')
          : tr(locale, `You needed ${money(gameTarget(state))} and closed at ${money(state.player.score)}.`, `Skormu ${money(state.player.score)}. Targetnya ${money(gameTarget(state))}.`)}</p>
        </>}
        <div className="ending-score"><span>{tr(locale, 'Total score', 'Skor total')}</span><strong>{money(state.runScore)}</strong></div>
        {shout && <p className="ending-voice"><img src={COMPANIONS[state.companion].asset} alt="" />“{shout}”</p>}
        {!!state.city?.length && <p className="city-worth">{tr(locale, 'Your city is worth ', 'Nilai kotamu ')}<b>{cityWorth(state.runScore, locale)}</b></p>}
        {state.quick && <div className="duel-podium"><span>{tr(locale,'Best on this device','Rekor di perangkat ini')}</span>
          {topDuels(state.seed,state.runScore).map((points,i)=><b key={points}>{i+1}. {money(points)}</b>)}
        </div>}
        {!state.quick && state.rivalScore !== undefined && <strong className="duel-result"  role="status">
          {state.runScore === state.rivalScore ? tr(locale, 'Draw', 'Seri') : state.runScore > state.rivalScore
            ? tr(locale, 'Duel won', 'Kamu menang duel') : tr(locale, 'Duel lost', 'Lawan menang duel')}
          {' · '}{money(state.runScore)} vs {money(state.rivalScore)}
        </strong>}
        <div className={'ending-actions'+(state.quick?' quick-result':'')}>
          {state.quick && <button className="primary pass-duel" onClick={()=>dispatch({type:'NEW_RUN', difficulty:state.difficulty,
            challenge:true, quick:true, seed:state.seed, rivalScore:state.runScore, companion:state.companion})}><Swords />{tr(locale,'Pass the phone','Giliran teman')}</button>}
          <button className="primary large" onClick={() => dispatch({ type: 'NEW_RUN', difficulty: state.difficulty, companion: state.companion, challenge: state.challenge, quick: state.quick, rivalScore: state.rivalScore, seed: state.challenge ? state.seed : undefined })}><Sparkles /> {state.challenge ? tr(locale, 'Retry deal', 'Ulangi tantangan') : tr(locale, 'Play again', 'Main lagi')}</button>
          <button className="secondary" onClick={() => { playSound('select', state.muted); setShare(true); }}>{tr(locale, 'Share score', 'Bagikan skor')}</button>
          <CityButton state={state} locale={locale} />
          <button className="ghost" onClick={() => dispatch({ type: 'GO_MENU' })}>{tr(locale, 'Back to menu', 'Ke menu')}</button>
        </div>
      </section>
    </main>
  );
}

export default function App() {
  const [state, act] = useReducer(gameReducer, initialState);
  const table = useRef(state);
  useEffect(() => { table.current = state; noteState(state); }, [state]);
  useEffect(startStats, []);
  const dispatch = useCallback((action: GameAction) => { noteAction(action, table.current); act(action); }, []);
  const [locale, setLocale] = useState<Locale>(() => (storage.getItem(LOCALE_KEY) === 'en') ? 'en' : 'id');
  const [quickSave,setQuickSave]=useState<GameState | null>(()=>loadSave(true,true));
  const [challengeSave, setChallengeSave] = useState<GameState | null>(() => loadSave(true));
  const [saved, setSaved] = useState<GameState | null>(() => loadSave());
  const [offline, setOffline] = useState(false);
  const [opened, setOpened] = useState(visit.entered);
  const [greeting, setGreeting] = useState(!opened);
  const enter = useCallback(() => setOpened(true), []);
  const greeted = useCallback(() => setGreeting(false), []);
  const shout = useCallouts(state, locale);
  const [legacyCleared] = useState(() => migrateLegacySave());
  const [highScore, setHighScore] = useState(() => recordHighScore(0));

  // Autoplay policy: the context may only start inside a user gesture.
  useEffect(() => {
    const unlock = () => unlockAudio();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  const {city,seed,difficulty,quick}=state;
  useEffect(()=>{
    if(city?.length)archiveCity({city,seed,difficulty,quick});
  },[city,seed,difficulty,quick]);
  useEffect(watchVisibility, []);
  const phase = state.phase;
  const muted = state.muted;
  useEffect(() => {
    syncMute(muted);
    if (muted || (phase !== 'playing' && phase !== 'shop' && phase !== 'intro')) {
      stopBgm(!muted && (phase==='victory' || phase==='gameover')); return;
    }
    startBgm(false, phase !== 'playing');
  }, [phase, muted]);
  useEffect(() => stopBgm, []);

  useEffect(() => {
    if (state.phase === 'playing' || state.phase === 'shop') setOffline(!saveGame(state));
    if (state.phase === 'playing' || state.phase === 'shop') (state.quick ? setQuickSave : state.challenge ? setChallengeSave : setSaved)(state);
    if (state.phase === 'victory' || state.phase === 'gameover') {
      clearSave(state.challenge,state.quick);
      (state.quick ? setQuickSave : state.challenge ? setChallengeSave : setSaved)(null);
      if (state.quick) recordDuel(state.seed,state.runScore);
      else setHighScore(recordHighScore(state.runScore));
      playSound(state.quick && state.runScore === state.rivalScore ? 'score' : state.phase === 'victory' ? 'victory' : 'defeat', state.muted);
    }
    storage.setItem('doc-muted', String(state.muted));
  }, [state]);
  useEffect(() => {
    storage.setItem(LOCALE_KEY, locale);
    document.documentElement.lang = locale;
  }, [locale]);

  return (
    <LocaleContext.Provider value={locale}><CalloutContext.Provider value={shout}>
      <RotatePrompt locale={locale} />
      {greeting && <Splash locale={locale} muted={state.muted} onEnter={enter} onDone={greeted} />}
      {opened && state.phase === 'menu' && <Menu state={state} challengeSave={challengeSave} quickSave={quickSave} saved={saved} highScore={highScore} legacyCleared={legacyCleared} dispatch={dispatch} locale={locale} setLocale={setLocale} />}
      {state.phase === 'intro' && <Intro state={state} dispatch={dispatch} />}
      {state.phase === 'playing' && <GameTable state={state} dispatch={dispatch} />}
      {state.phase === 'shop' && <Shop state={state} dispatch={dispatch} />}
      {(state.phase === 'victory' || state.phase === 'gameover') && <Ending state={state} dispatch={dispatch} />}
      {offline && <small className="save-warning" role="alert">{tr(locale, 'Storage blocked · session only', 'Permainan tidak tersimpan. Izinkan penyimpanan di peramban.')}</small>}
    </CalloutContext.Provider></LocaleContext.Provider>
  );
}
