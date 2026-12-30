import type { CompanionId } from './types';

export type CalloutEvent =
  | 'start'
  | 'nice'
  | 'big'
  | 'cleared'
  | 'zero'
  | 'last'
  | 'close'
  | 'district'
  | 'project'
  | 'contract'
  | 'shop'
  | 'win'
  | 'lose';

export type CalloutLocale = 'id' | 'en';

export interface Callout {
  id: string;
  text: string;
}

export interface CalloutEntry extends Callout {
  event: CalloutEvent;
  clip: string;
}

export const CALLOUT_EVENTS: readonly CalloutEvent[] = [
  'start',
  'nice',
  'big',
  'cleared',
  'zero',
  'last',
  'close',
  'district',
  'project',
  'contract',
  'shop',
  'win',
  'lose',
];

export const TARGET_CALLOUT_EVENTS: ReadonlySet<CalloutEvent> = new Set([
  'cleared',
  'win',
  'lose',
  'district',
  'project',
]);

/** Preserved original AntekAsync clip ("Hei, antek-antek asing!"). */
export const PRESERVED_ANTEKASYNC_ID = 'cleared-1';
export const PRESERVED_ANTEKASYNC_CLIP = 'assets/audio/antekasync.mp3';

type ScriptBank = Record<CompanionId, Record<CalloutLocale, Record<CalloutEvent, readonly [string, string]>>>;

export const CALLOUT_SCRIPT: ScriptBank = {
  gemoy: {
    id: {
      start: ['GEBRAK MEJA, GAS!', 'SIAP-SIAP, PASAR KITA KUASAI!'],
      nice: ['WIH, CUAN DERAS, BOS!', 'NAIK TERUS, JANGAN KASIH KENDOR!'],
      big: ['MELEDAK! BORONG SEMUANYA!', 'GILA! INI BARU MONOPOLI!'],
      cleared: ['Hei, antek-antek asing!', 'TARGET LEWAT! KITA YANG PUNYA!'],
      zero: ['APA-APAAN INI? NOL BESAR!', 'ZONK! SIAPA YANG AUDIT?!'],
      last: ['TERAKHIR! ALL IN, BOS!', 'HABISIN SEKARANG, JANGAN RAGU!'],
      close: ['DIKIT LAGI, SIKAT HABIS!', 'KURANG SEUPIL! TEKAN LAGI!'],
      district: ['KAWASAN INI RESMI MILIK KITA!', 'BLOK INI SUDAH KITA CAP!'],
      project: ['MEGA PROYEK JADI! PITA GUNTING!', 'GEDUNG BERDIRI! NAMA KITA BESAR!'],
      contract: ['KONTRAK CAIR! TANDA TANGAN!', 'DEAL SAH! DUIT MASUK!'],
      shop: ['BELI SEMUA! JANGAN PELIT!', 'PASAR MALAM! SAATNYA BORONG!'],
      win: ['MENANG MUTLAK! RAJA PASAR!', 'KOTA INI PUNYA KITA!'],
      lose: ['TIDAK TERIMA! TENDER ULANG!', 'PASAR CURANG! KITA BALAS!'],
    },
    en: {
      start: ['SLAM THE TABLE! GO!', 'TIME TO OWN THIS BLOCK!'],
      nice: ['CASH FLOWING! KEEP PUSHING!', "NOW WE'RE TALKING BUSINESS!"],
      big: ['MASSIVE PAYOUT! BUY IT ALL!', 'BOOM! TOTAL MARKET DOMINANCE!'],
      cleared: ['TARGET CRUSHED! SIGN THE DEED!', 'WE OWN THIS ROUND!'],
      zero: ['ZERO?! FIRE THE ACCOUNTANT!', 'NOTHING?! WHO RIGGED THIS?!'],
      last: ['LAST CALL! GO ALL IN!', 'FINAL HAND! NO MERCY!'],
      close: ['SO CLOSE! PUSH HARDER!', 'BARELY SHORT! CRUSH IT!'],
      district: ['THIS DISTRICT IS OURS!', 'WHOLE ZONE LOCKED DOWN!'],
      project: ['MEGAPROJECT DONE! CUT THE RIBBON!', "TOWER'S UP! PUT OUR NAME!"],
      contract: ['CONTRACT SEALED! PAY UP!', 'DONE DEAL! SEND THE INVOICE!'],
      shop: ['NIGHT MARKET! BUY EVERYTHING!', 'SPEND BIG! MAKE BIGGER!'],
      win: ['TOTAL VICTORY! KINGS OF TRADE!', 'WE BOUGHT THE WHOLE CITY!'],
      lose: ['UNACCEPTABLE! DEMAND A RECOUNT!', "RIGGED MARKET! WE'LL BE BACK!"],
    },
  },
  soloman: {
    id: {
      start: ['Silakan main. Saya catat.', 'Tenang saja, pasar milik kita.'],
      nice: ['Cukup rapi. Lanjutkan.', 'Margin yang sangat sopan.'],
      big: ['Oh, angka yang manis.', 'Luar biasa. Tanpa keringat.'],
      cleared: ['Target beres. Sesuai rencana.', 'Sudah lunas. Terlalu mudah.'],
      zero: ['Nol? Sangat memalukan.', 'Anggap saja biaya belajar.'],
      last: ['Kesempatan terakhir. Jangan gegabah.', 'Tinggal penghabisan. Hitung cermat.'],
      close: ['Nyaris. Sedikit lagi, sayang.', 'Tipis sekali. Kurang rapi.'],
      district: ['Kawasan resmi dalam genggaman.', 'Peta mulai terlihat indah.'],
      project: ['Proyek selesai. Sangat berkelas.', 'Mahakarya baru untuk portofolio.'],
      contract: ['Kontrak sah. Stempel basah.', 'Klausul terpenuhi dengan elegan.'],
      shop: ['Pilih aset, bukan mainan.', 'Belanja dengan selera tinggi.'],
      win: ['Kemenangan yang sudah diduga.', 'Kota tunduk. Kerja bagus.'],
      lose: ['Menarik. Kita revisi strategi.', 'Hanya koreksi pasar sementara.'],
    },
    en: {
      start: ['Let them bid. We wait.', 'Composure, please. Deal.'],
      nice: ['Acceptable. Quite tidy.', 'A respectable little margin.'],
      big: ['My word. Exquisite return.', 'Now that is leverage.'],
      cleared: ['Target met. Naturally.', 'Settled. Barely broke a sweat.'],
      zero: ['Zero? How terribly awkward.', 'Write it off as tuition.'],
      last: ['Final hand. Do be precise.', 'Last turn. No theatrics.'],
      close: ['So close. Almost impressive.', 'A hair short. Pity.'],
      district: ['Another district under management.', 'The skyline suits us.'],
      project: ['Project complete. Impeccable taste.', 'A charming new monument.'],
      contract: ['Signed, sealed, effortlessly billed.', 'Contract honoured. Lovely.'],
      shop: ['Acquire assets, not trinkets.', "Let's browse the finer things."],
      win: ['Inevitable. Well played.', 'The city is ours. Champagne?'],
      lose: ['Merely a temporary market correction.', "Unfortunate. We'll restructure."],
    },
  },
};

export function calloutEventOf(id: string): CalloutEvent | null {
  const dash = id.lastIndexOf('-');
  const candidate = (dash > 0 ? id.slice(0, dash) : id) as CalloutEvent;
  return (CALLOUT_EVENTS as readonly string[]).includes(candidate) ? candidate : null;
}

export function isTargetCallout(id: string): boolean {
  const event = calloutEventOf(id);
  return event !== null && TARGET_CALLOUT_EVENTS.has(event);
}

export function calloutClipPath(companion: CompanionId, locale: CalloutLocale, id: string): string {
  if (companion === 'gemoy' && locale === 'id' && id === PRESERVED_ANTEKASYNC_ID) {
    return PRESERVED_ANTEKASYNC_CLIP;
  }
  return `assets/audio/voice/${companion}/${locale}/${id}.mp3`;
}

export function getCallouts(companion: CompanionId, locale: CalloutLocale): CalloutEntry[] {
  const table = CALLOUT_SCRIPT[companion][locale];
  const entries: CalloutEntry[] = [];
  for (const event of CALLOUT_EVENTS) {
    const lines = table[event];
    lines.forEach((text, index) => {
      const id = `${event}-${index + 1}`;
      entries.push({ id, text, event, clip: calloutClipPath(companion, locale, id) });
    });
  }
  return entries;
}

// Local-only rotation state; never touches the game's seeded RNG.
const lastPicked = new Map<string, number>();

export function pickCallout(
  companion: CompanionId,
  locale: CalloutLocale,
  event: CalloutEvent,
  avoid?: string,
): Callout {
  const variants = CALLOUT_SCRIPT[companion][locale][event];
  const options: Callout[] = variants.map((text, index) => ({
    id: `${event}-${index + 1}`,
    text,
  }));

  const filtered = avoid ? options.filter((item) => item.id !== avoid) : options;
  const pool = filtered.length > 0 ? filtered : options;

  const key = `${companion}:${locale}:${event}`;
  const prevIndex = lastPicked.get(key);

  let chosen: Callout;
  if (pool.length === 1) {
    chosen = pool[0];
  } else if (prevIndex !== undefined) {
    const nextIdx = (prevIndex + 1) % pool.length;
    chosen = pool[nextIdx];
  } else {
    const idx = Math.floor(Math.random() * pool.length);
    chosen = pool[idx];
  }

  const chosenIndex = options.findIndex((item) => item.id === chosen.id);
  lastPicked.set(key, chosenIndex >= 0 ? chosenIndex : 0);
  return chosen;
}
