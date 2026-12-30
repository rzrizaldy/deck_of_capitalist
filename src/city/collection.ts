import { validLots } from '../game/city';
import { CARD_TEMPLATES } from '../game/data';
import { dealCode, readDeal } from '../game/deal';
import { SAVE_KEY } from '../game/persistence';
import { storage } from '../game/storage';
import type { GameState, Lot } from '../game/types';

export const icons = [
  {id:'monumen-nasional',name:'Monas',city:'Jakarta',needed:0},
  {id:'gedung_sate',name:'Gedung Sate',city:'Bandung',needed:4},
  {id:'ampera_bridge',name:'Jembatan Ampera',city:'Palembang',needed:8},
  {id:'lawang_sewu',name:'Lawang Sewu',city:'Semarang',needed:13},
  {id:'gbk_stadium',name:'Stadion GBK',city:'Jakarta',needed:20},
  {id:'borobudur',name:'Borobudur',city:'Magelang',needed:32},
] as const;
export type CityIcon=typeof icons[number];

const key=SAVE_KEY+'-city';
const valid=new Set(CARD_TEMPLATES.map(card=>card.id));

export function collection(lots:Lot[]=[]) {
  let known:string[]=[];
  try {
    const input=JSON.parse(storage.getItem(key+'-seen') ?? '[]');
    if(Array.isArray(input)) known=input.filter(id=>valid.has(id));
  } catch { /* A damaged album never resets a game. */ }
  const assets=[...new Set([...known,...lots.map(lot=>lot.id).filter(id=>valid.has(id))])];
  const available=icons.filter(icon=>icon.needed<=assets.length);
  const equipped=available.findIndex(icon=>icon.id===storage.getItem(key+'-icon'));
  return {assets,available,equipped:Math.max(0,equipped)};
}

export function equip(icon:CityIcon,lots:Lot[]) {
  if(!collection(lots).available.some(item=>item.id===icon.id))return false;
  storage.setItem(key+'-icon',icon.id);
  return true;
}

// Remember a postcard separately from active saves. No score, RNG, hands or
// opponent state is read back into the game from the collection.
export function archiveCity(state:Pick<GameState,'city'|'seed'|'difficulty'|'quick'>) {
  if(!state.city?.length)return;
  const {assets}=collection(state.city);
  storage.setItem(key+'-seen',JSON.stringify(assets));
  storage.setItem(key,JSON.stringify({code:dealCode(state),lots:state.city}));
}

export function menuCity(state:GameState, fallback:GameState|null) {
  if(state.city?.length)return state;
  try {
    const record=JSON.parse(storage.getItem(key)??'null');
    const deal=typeof record?.code==='string' ? readDeal(record.code) : null;
    if(deal && Array.isArray(record.lots) && record.lots.length && validLots(record.lots))
      return {...state,...deal,city:record.lots,lastPlayedCards:[]};
  } catch { /* Invalid cards are ignored. */ }
  return fallback ? {...fallback,muted:state.muted} : state;
}
