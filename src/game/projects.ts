import { CARD_TEMPLATES, GROUPS } from './data';
import { shuffle } from './rng';
import type { CityProject, GroupKey, Lot, ProjectId } from './types';

const groups = Object.keys(GROUPS) as GroupKey[];
const assetGroups = new Map(CARD_TEMPLATES.map(card => [card.id, card.group]));
export const DISTRICT_STEPS: readonly number[] = [3, 6, 10];

type District = { built: number; level: number; next: number | null; chips: number };

export function districtLevels(city: Lot[] = []): Record<GroupKey, District> {
  const districts = {} as Record<GroupKey, District>;
  for (const group of groups) {
    districts[group] = { built: 0, level: 0, next: DISTRICT_STEPS[0], chips: 0 };
  }
  // A retitled deed still occupies its original plot on the map.
  for (const id of new Set(city.map(lot => lot.id))) {
    const group = assetGroups.get(id);
    if (!group) continue;
    const district = districts[group];
    district.built++;
    if (district.built === district.next) {
      district.level++;
      district.chips += 5;
      district.next = DISTRICT_STEPS[district.level] ?? null;
    }
  }
  return districts;
}

export const PROJECTS: CityProject[] = [
  {
    id: 'tod', name: 'TOD Sultan', description: 'Hunian ketemu Transport, tarif naik +2 pengali.',
    en: { name: 'Luxury Transit', description: 'Play Housing with Transport for +2 mult.' },
    effect: ({ cards }) => cards.some(c => c.group === 'RESIDENTIAL') && cards.some(c => c.group === 'TRANSPORT')
      ? { mult: 2 } : undefined,
  },
  {
    id: 'kota-15', name: 'Proyek Strategis', description: 'Semua warna ikut tender? Skor ×1,8.',
    en: { name: 'Priority Project', description: 'Score ×1.8 if every color joins the bid.' },
    effect: ({ cards }) => new Set(cards.map(c => c.group)).size === groups.length ? { xmult: 1.8 } : undefined,
  },
  {
    id: 'kampung', name: 'Kampung Premium', description: 'Ganti nama doang. Tiap kartu angka 1 sampai 4 dapat +30 chip.',
    en: { name: 'Luxury Village', description: 'Each card from 1 to 4 adds 30 chips.' },
    effect: ({ cards }) => {
      const count = cards.filter(c => c.rank <= 4).length;
      return count ? { chips: count * 30 } : undefined;
    },
  },
  {
    id: 'superblok', name: 'Superblok', description: 'Bangun lagi? Tiap pembangunan sebelumnya setor +8 chip.',
    en: { name: 'Superblock', description: 'Each card adds 8 chips per previous build of that asset.' },
    effect: ({ cards, city }) => {
      const builds = cards.reduce((n, card) => n + (city.find(lot => lot.id === card.id)?.builds ?? 0), 0);
      return builds ? { chips: builds * 8 } : undefined;
    },
  },
  {
    id: 'pasar-malam', name: 'Kejar Setoran', description: 'Tangan terakhir tiap pasar dapat ×2. Bos udah nunggu.',
    en: { name: 'Quota Rush', description: 'Score ×2 on the last hand of each market.' },
    effect: ({ handsLeft }) => handsLeft === 1 ? { xmult: 2 } : undefined,
  },
  {
    id: 'polder', name: 'Tanggul Elite', description: 'Chip yang dipotong event pasar balik semua. Khusus penghuni.',
    en: { name: 'Private Seawall', description: 'Recover all chips lost to market events.' },
    effect: ({ lostChips }) => lostChips ? { chips: lostChips } : undefined,
  },
  {
    id: 'cfd', name: 'Jalan Privat', description: 'Tanpa kartu Transport, jalan milikmu. Skor ×1,5.',
    en: { name: 'Private Road', description: 'Score ×1.5 without Transport cards.' },
    effect: ({ cards }) => cards.every(c => c.group !== 'TRANSPORT') ? { xmult: 1.5 } : undefined,
  },
  {
    id: 'pasar-tumpah', name: 'Lapak Liar', description: 'Maksimal 3 kartu dapat +4 pengali. Muat di trotoar.',
    en: { name: 'Sidewalk Stalls', description: 'Play 3 cards or fewer for +4 mult.' },
    effect: ({ cards }) => cards.length <= 3 ? { mult: 4 } : undefined,
  },
  {
    id: 'rusun', name: 'Rusun Spekulan', description: 'Dua pasang kartu atau Full House dapat +100 chip. Laku keras.',
    en: { name: 'Speculator Flats', description: 'Two Pairs and Full House add 100 chips.' },
    effect: ({ hand }) => hand === 'TWO_PAIRS' || hand === 'FULL_HOUSE' ? { chips: 100 } : undefined,
  },
  {
    id: 'ring-road', name: 'Tol Abadi', description: 'Lima angka berurutan? Tarik tol ×2, warna bebas.',
    en: { name: 'Endless Tollway', description: 'Score ×2 for five consecutive ranks of any color.' },
    effect: ({ hand }) => hand === 'STRAIGHT' || hand === 'STRAIGHT_FLUSH' ? { xmult: 2 } : undefined,
  },
  {
    id: 'sentra', name: 'Kartel Kawasan', description: 'Minimal 3 kartu sewarna dapat +2 pengali. Harga kita atur.',
    en: { name: 'District Cartel', description: 'Play at least 3 cards of one color for +2 mult.' },
    effect: ({ cards }) => groups.some(group => cards.filter(c => c.group === group).length >= 3)
      ? { mult: 2 } : undefined,
  },
  {
    id: 'kota-baru', name: 'Reklamasi Pesisir', description: 'Tiap kartu yang belum ada di kotamu dapat +35 chip. Uruk terus.',
    en: { name: 'Coastal Reclamation', description: 'Each card missing from your city adds 35 chips.' },
    effect: ({ cards, city }) => {
      const count = cards.filter(c => !city.some(lot => lot.id === c.id)).length;
      return count ? { chips: count * 35 } : undefined;
    },
  },
];

const catalogue = new Map<string, CityProject>(PROJECTS.map(project => [project.id, project]));
export function projectById(id: string): CityProject | undefined {
  return catalogue.get(id);
}

export const PROJECT_ROUNDS = [1, 3, 5] as const;

export function offerProjects(seed: number, round: number, owned: ProjectId[] = []): ProjectId[] | undefined {
  if (!PROJECT_ROUNDS.some(r => r === round)) return;
  const pool = PROJECTS.map(project => project.id).filter(id => !owned.includes(id));
  // Keep deals, rerolls and events independent of the project draft.
  return shuffle(pool, seed ^ Math.imul(round, 0x9e3779b1)).items.slice(0, 3);
}
