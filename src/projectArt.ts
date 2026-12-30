import type { ProjectId } from './game/types';
import { publicAsset } from './publicAsset';

const art: Record<ProjectId, string> = {
  tod: 'mrt', 'kota-15': 'nusantara-megaproject', kampung: 'kampung-pesisir', superblok: 'scbd',
  'pasar-malam': 'warung-tenda', polder: 'pdam', cfd: 'thamrin', 'pasar-tumpah': 'kios-pasar',
  rusun: 'rusun-pinggir-rel', 'ring-road': 'tol-cipularang', sentra: 'gudang-dadap', 'kota-baru': 'bsd',
};
export const projectArt = (id: ProjectId) => publicAsset(`assets/cards/${art[id]}.webp`);
