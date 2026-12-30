import { publicAsset } from './publicAsset';
import type { Tycoon } from './game/types';

// Explicit keys keep the portraits stable when shop weights or catalogue order change.
const portraits = [
  'pak-notaris','makelar-tanah','oknum','anak-pejabat',
  'bos-proyek','juragan-kos','sultan-andara','tukang-palak',
  'pak-rt','investor-bodong','raja-kavling','ibu-ibu-arisan',
  'mafia-parkir','bandar-tol','pengusaha-kafe','penguasa-sudirman',
  'tuan-tanah','pialang-saham','bos-pelabuhan','sultan-kontainer',
  'ibu-cosplay','raja-petak','kolektor-ruko','juragan-bali',
];

export function Portrait({ person }: { person:Tycoon }) {
  const slot = Math.max(0, portraits.indexOf(person.id));
  const atlas = publicAsset('assets/crew/crew-'+(1+Math.floor(slot/12))+'.webp');
  return <svg className="crew-portrait" role="img" aria-label={person.name}
    data-portrait={slot} viewBox="0 0 362 362" preserveAspectRatio="xMidYMid meet">
    <svg width="362" height="362" overflow="hidden">
      <image href={atlas} width="1448" height="1086" x={-362*(slot%4)} y={-362*(Math.floor(slot/4)%3)} />
    </svg>
  </svg>;
}
