import { createPortal } from 'react-dom';
import { lazy, Suspense, useRef, useState } from 'react';
import { Building2 } from 'lucide-react';
import { playSound } from '../game/audio';
import type { GameState } from '../game/types';
import './city.css';

const Skyline=lazy(()=>import('./Skyline'));

export function CityButton({state,locale}:{state:GameState; locale:'id'|'en'}) {
  const [open,setOpen]=useState(false);
  const button=useRef<HTMLButtonElement>(null);
  const count=state.city?.length ?? 0;
  const label=locale==='id'?'Kota 3D':'3D city';
  return <>
    <button ref={button} type="button" className="sky-launch" onClick={()=>{setOpen(true);playSound('draw',state.muted);}}>
      <Building2 /> {label}{count>0 && <b key={count}>{count}</b>}
    </button>
    {open && createPortal(<Suspense fallback={<div className="sky-cover" role="status">{locale==='id'?'Membuka kota…':'Opening city…'}</div>}>
      <Skyline state={state} locale={locale} onClose={()=>setOpen(false)} />
    </Suspense>,button.current!.closest('main')!)}
  </>;
}
