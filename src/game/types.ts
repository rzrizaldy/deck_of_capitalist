export type Difficulty = 'casual' | 'trader' | 'tycoon';
export type CompanionId = 'gemoy' | 'soloman';
export type Phase = 'menu' | 'intro' | 'playing' | 'shop' | 'victory' | 'gameover';
export type GroupKey =
  | 'RESIDENTIAL' | 'COMMERCIAL' | 'INDUSTRIAL' | 'UTILITY' | 'TRANSPORT';

export type MarketModifierId =
  | 'BANJIR' | 'MACET' | 'MATI_LAMPU' | 'GANJIL_GENAP'
  | 'SIDAK' | 'MUSIM_KAWIN' | 'REKLAMASI';

export interface MarketModifier {
  id: MarketModifierId;
  name: string;
  summary: string;
  art: string;
  /** Ganjil-Genap is deliberately public before the player chooses a hand. */
  parity?: 'odd' | 'even';
}

export type ConsumableId = 'SERTIFIKAT' | 'NOTARIS' | 'PUNGLI' | 'UANG_PELICIN' | 'SITA';

/** One-use market tools; their effects are resolved exclusively by the reducer. */
export interface Consumable {
  id: ConsumableId;
  name: string;
  description: string;
  cost: number;
  art: string;
}

export interface CardTemplate {
  id: string;
  name: string;
  group: GroupKey;
  /** Reuses a commissioned card illustration when this named asset has one. */
  artId?: string;
  chips: number;
  /** 1–10 rank. Five consecutive ranks form a Straight. */
  rank: number;
}

export interface Card extends CardTemplate {
  instanceId: string;
  bonus: number;
}

export type TycoonEffect =
  | { kind: 'chips_per_group'; group: GroupKey; amount: number }
  | { kind: 'mult_per_group'; group: GroupKey; amount: number }
  | { kind: 'xmult_per_group'; group: GroupKey; amount: number }
  | { kind: 'xmult_flat'; amount: number }
  | { kind: 'xmult_per_hand'; hand: HandKey; amount: number }
  | { kind: 'xmult_hand_size'; size: number; amount: number }
  | { kind: 'chips_for_hand'; hand: HandKey; amount: number }
  | { kind: 'interest_cap'; amount: number }
  | { kind: 'shop_discount'; amount: number };

export interface Tycoon {
  id: string;
  /** Allows new local writing to reuse an already-commissioned portrait safely. */
  artId?: string;
  name: string;
  description: string;
  cost: number;
  effect: TycoonEffect;
  /** Every helper contributes a small, visible compounding core to a build. */
  xmult?: number;
}

export type HandKey =
  | 'HIGH_ASSET' | 'PAIR' | 'TWO_PAIRS' | 'THREE_KIND' | 'STRAIGHT'
  | 'FLUSH' | 'FULL_HOUSE' | 'FOUR_KIND' | 'STRAIGHT_FLUSH';

export type ProjectId =
  | 'tod' | 'kota-15' | 'kampung' | 'superblok' | 'pasar-malam' | 'polder'
  | 'cfd' | 'pasar-tumpah' | 'rusun' | 'ring-road' | 'sentra' | 'kota-baru';

export interface ScoreBonus {
  source: 'district' | 'project' | 'tycoon';
  id: string;
  name: string;
  chips?: number;
  mult?: number;
  xmult?: number;
}

export interface CityProject {
  id: ProjectId;
  name: string;
  description: string;
  en: { name: string; description: string };
  effect: (play: {
    cards: Card[];
    hand: HandKey;
    city: Lot[];
    handsLeft?: number;
    lostChips: number;
  }) => Pick<ScoreBonus, 'chips' | 'mult' | 'xmult'> | undefined;
}

export interface ScoreBreakdown {
  bonuses?: ScoreBonus[];
  hand: HandKey;
  handName: string;
  contractBonus?: number;
  cardChips: number;
  bonusChips: number;
  baseMultiplier: number;
  bonusMultiplier: number;
  multiplicative: number;
  total: number;
  notes: string[];
}

export interface Contract {
  kind: 'repeat' | 'variety';
  patterns: HandKey[];
  complete: boolean;
}

export interface ScoreContext {
  city?: Lot[];
  projects?: ProjectId[];
  handsLeft?: number;
  player?: Pick<PlayerState, 'handsLeft'>;
  quick?: boolean;
  contract?: Contract;
  modifier?: MarketModifier;
}

export interface PlayerState {
  drawPile: Card[];
  discardPile: Card[];
  hand: Card[];
  score: number;
  cash: number;
  tycoons: Tycoon[];
  consumables: Consumable[];
  handsLeft: number;
  discardsLeft: number;
}

export interface ShopState {
  tycoons: Tycoon[];
  acquisition: CardTemplate;
  rerollCost: number;
  renovations: number;
  liquidated: boolean;
  consumables: Consumable[];
}

export interface GameEvent {
  id: string;
  actor: 'player' | 'system';
  message: string;
}

export interface Lot { id: string; builds: number; points: number }

export interface GameState {
  projects?: ProjectId[];
  projectOffer?: ProjectId[];
  city?: Lot[];
  version: 2;
  phase: Phase;
  difficulty: Difficulty;
  companion: CompanionId;
  round: number;
  modifier: MarketModifier;
  /** Cards removed only for the active Reklamasi market and restored after it. */
  marketExile: Card[];
  challenge?: boolean; quick?: boolean; rivalScore?: number;
  seed: number;
  rngState: number;
  player: PlayerState;
  selectedIds: string[];
  shop: ShopState | null;
  events: GameEvent[];
  lastPlayerScore: ScoreBreakdown | null;
  lastPlayedCards: Card[];
  muted: boolean;
  runScore: number;
  contract?: Contract;
  banked?: number;
  /** Monotonic count of discard-pile recycles, used to cue reshuffle feedback. */
  reshuffles: number;
}

export type GameAction =
  | { type: 'NEW_RUN'; difficulty: Difficulty; companion?: CompanionId; challenge?: boolean; quick?: boolean; rivalScore?: number; seed?: number }
  | { type: 'BEGIN_RUN' }
  | { type: 'LOAD'; state: GameState }
  | { type: 'GO_MENU' }
  | { type: 'TOGGLE_CARD'; cardId: string }
  | { type: 'SELECT_PATTERN'; ids: string[] }
  | { type: 'PLAYER_DISCARD' }
  | { type: 'SIGN'; kind: Contract['kind'] }
  | { type: 'BANK' }
  | { type: 'PLAYER_PLAY' }
  | { type: 'CHOOSE_PROJECT'; projectId: ProjectId }
  | { type: 'BUY_TYCOON'; tycoonId: string }
  | { type: 'BUY_CONSUMABLE'; consumableId: ConsumableId }
  | { type: 'USE_CONSUMABLE'; consumableId: ConsumableId }
  | { type: 'BUY_ACQUISITION' }
  | { type: 'RENOVATE'; cardId: string }
  | { type: 'LIQUIDATE'; cardId: string }
  | { type: 'REROLL_SHOP' }
  | { type: 'NEXT_ROUND' }
  | { type: 'SET_MUTED'; muted: boolean };

export interface SaveGameV2 {
  version: 2;
  savedAt: number;
  state: GameState;
}
