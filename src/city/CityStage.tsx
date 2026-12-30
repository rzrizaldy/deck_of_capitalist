import { useEffect, useRef } from 'react';
import { prefersReducedMotion } from '../game/audio';
import { GROUPS } from '../game/data';
import { gameTitle } from '../game/deal';
import type { GameState, Lot } from '../game/types';
import type { District } from './model';
import { project, renderDistrict, type Camera, type View } from './render';
import { districtFor } from './snapshot';
import './stage.css';

const noir=gameTitle.includes('Capitalist');
const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n));
const FRAME=32;          // About 30 frames a second.
const LEAD=.36;          // The deed lands before its building springs up.
const AWAKE=14000;       // Orbit after a new building, then let the phone rest.
const NUDGE=7000;        // A tap anywhere on the table wakes the city again.
const TILT=.41;

type Drop={lot:number;gain:number;at:number;node:HTMLElement};
type Show={city:Lot[];label:string};

function createStage(host:HTMLElement,layer:HTMLElement,sign:HTMLElement) {
  const reduced=prefersReducedMotion();
  let scene:District|null=null;
  let view:ReturnType<typeof renderDistrict>|null=null;
  let shown:Lot[]|null=null, wanted:Show|null=null;
  let drops:Drop[]=[];
  let handle=0, job=0, retry=0, cleanup=0, last=0, clock=3, phase=0, awakeUntil=0, losses=0;
  let paused=false, onScreen=true, software=false, dead=false, snap=true;
  const camera:Camera={yaw:.68,tilt:TILT,zoom:1,focus:0,time:3,night:noir,selected:0};
  let base=.68;
  const now={yaw:.68,x:0,z:0,y:.4,scale:1};
  const aim={x:0,z:0,y:.4};
  const live=()=>!paused && onScreen && !document.hidden && !dead;

  // Fill a wide, short strip without letting the camera leave the island.
  function look(w:number,h:number,ease:number):View {
    const yaw=camera.yaw,sin=Math.sin(yaw),cos=Math.cos(yaw),low=Math.sin(TILT),high=Math.cos(TILT);
    const span=(scene!.side+.82)*(Math.abs(sin)+Math.abs(cos));
    const top=scene!.plots.reduce((n,p)=>Math.max(n,p.height*high-(p.x*sin+p.z*cos)*low+.3),
      Math.max(span*.5*low,3*high));
    const bottom=span*.5*low+.58*high;
    const contain=Math.min(w/(span+.3),h/(top+bottom+.3));
    const target=clamp(w/(span*.8),contain,contain*1.32);
    now.scale=snap ? target : now.scale+(target-now.scale)*ease;
    const s=now.scale;
    const limit=(value:number,min:number,max:number,half:number)=>
      half*2>=max-min ? (min+max)/2 : clamp(value,min+half,max-half);
    const cx=limit(now.x*cos-now.z*sin,-span/2,span/2,w/2/s);
    const cy=limit(now.y*high-(now.x*sin+now.z*cos)*low,-bottom-.1,top+.25,h/2/s);
    return {sin,cos,low,high,cx,cy,scale:s,w,h};
  }

  function paint(dt:number) {
    if(!scene || !view) return;
    const {canvas,renderer}=view;
    const ease=snap ? 1 : 1-Math.exp(-dt/260);
    now.yaw+=(base-now.yaw)*ease;
    now.x+=(aim.x-now.x)*ease; now.z+=(aim.z-now.z)*ease; now.y+=(aim.y-now.y)*ease;
    camera.yaw=now.yaw+(reduced||software ? 0 : .3*Math.sin(phase));
    camera.time=clock;
    const v=look(canvas.width,canvas.height,ease);
    renderer.draw(camera,v);
    const unit=host.clientWidth/canvas.width;
    const put=(node:HTMLElement,x:number,y:number,z:number)=>{
      const [left,top]=project([x,y,z],v);
      node.style.transform='translate('+(left*unit).toFixed(1)+'px,'+(top*unit).toFixed(1)+'px)';
      return top*unit;
    };
    const letter=clamp(host.clientHeight*.08,11,19);
    const labels:[number,number][]=[];
    for(const drop of drops){
      const lot=scene.plots[drop.lot-1];
      const ground=put(drop.node,lot.x,.06,lot.z);
      // The number stays inside the strip, even above the tallest tower.
      let label=ground-Math.min(lot.height*v.high*v.scale*unit+4,ground-26);
      const [across]=project([lot.x,.06,lot.z],v);
      // Neighbours stack their numbers instead of printing over each other.
      for(const [x,y] of labels)
        if(Math.abs(x-across*unit)<letter*4.4 && Math.abs(y-label)<letter*1.1) label=y-letter*1.1;
      labels.push([across*unit,label]);
      const rise=ground-label;
      drop.node.style.setProperty('--roof',Math.max(0,rise).toFixed(1)+'px');
      drop.node.style.setProperty('--unit',(v.scale*unit).toFixed(1)+'px');
    }
    sign.hidden=scene.plots.length>0;
    if(!sign.hidden) put(sign,-2,.06,-2);
    snap=false;
  }

  function step(at:number) {
    handle=0;
    if(!live() || !view) return;
    const rising=drops.length>0 && clock<1.7;
    if(!rising && at>=awakeUntil) return;
    handle=requestAnimationFrame(step);
    const gap=at-last;
    if(gap<(software ? 85 : FRAME-3)) return;
    last=at;
    const dt=Math.min(gap,250);
    // Traffic and camera slow down together instead of freezing.
    const flow=rising ? 1 : clamp((awakeUntil-at)/1800,0,1);
    clock+=dt/1000*flow;
    phase+=dt/1000*.26*flow;
    paint(dt);
  }
  function wake(ms:number) {
    if(!live() || !view) return;
    if(reduced){ clock=3; snap=true; paint(0); return; }
    const at=performance.now();
    awakeUntil=Math.max(awakeUntil,at+(software ? 0 : ms));
    if(!handle){ last=at; handle=requestAnimationFrame(step); }
  }
  function size() {
    if(!view) return;
    const {canvas,hardware}=view;
    const density=Math.min(devicePixelRatio||1,hardware ? 1.6 : 1,(hardware ? 1080 : 480)/Math.max(1,host.clientWidth));
    const w=Math.max(1,Math.round(host.clientWidth*density)),h=Math.max(1,Math.round(host.clientHeight*density));
    if(canvas.width===w && canvas.height===h) return;
    canvas.width=w; canvas.height=h;
    snap=true;
    paint(0);
  }
  function release() {
    if(!view) return;
    view.canvas.removeEventListener('webglcontextlost',lost);
    view.renderer.dispose();
    view.canvas.remove();
    view=null;
  }
  function lost(event:Event) {
    event.preventDefault();
    cancelAnimationFrame(handle); handle=0;
    // One retry on the GPU. A device that keeps losing it gets the 2D renderer.
    software=++losses>1;
    clearTimeout(retry);
    retry=window.setTimeout(()=>{ if(!dead){ release(); mount(); wake(NUDGE); } },500);
  }
  function mount() {
    const next=renderDistrict(scene!,software);
    software=!next.hardware;
    next.canvas.dataset.mode=next.hardware ? 'webgl' : 'canvas';
    next.canvas.addEventListener('webglcontextlost',lost);
    const former=view;
    view=next;
    // The first frame is ready before the previous city leaves the screen.
    host.append(next.canvas);
    const settled=!snap;
    size();
    if(former && settled) snap=false;
    if(former){
      former.canvas.removeEventListener('webglcontextlost',lost);
      former.canvas.remove();
      former.renderer.dispose();
    }
  }
  function clearDrops() {
    clearTimeout(cleanup);
    drops.forEach(drop=>drop.node.remove());
    drops=[];
  }

  function build() {
    job=0;
    if(dead || !wanted || paused) return;
    const {city}=wanted;
    if(city===shown) return;
    const before=new Map((shown ?? city).map(lot=>[lot.id,lot]));
    // A loaded game or a new run is already standing. Only a scored hand builds.
    const gains=city.map(lot=>lot.points-(before.get(lot.id)?.points ?? 0));
    const grew=!!shown && shown.every(lot=>city.some(next=>next.id===lot.id && next.points>=lot.points));
    const fresh=new Set(grew ? city.filter((_,i)=>gains[i]>0).map(lot=>lot.id) : []);
    clearDrops();
    const keep={...now};
    const first=!scene;
    scene=districtFor({city},reduced ? new Set() : fresh);
    shown=city;
    const newest=scene.plots.filter(plot=>fresh.size ? fresh.has(plot.id) : plot.id===city.at(-1)?.id);
    const focus=newest.length ? newest : [{x:-2,z:-2,height:.8}];
    const middle=(pick:(p:{x:number;z:number;height:number})=>number)=>focus.reduce((n,p)=>n+pick(p),0)/focus.length;
    aim.x=middle(p=>p.x)*.62; aim.z=middle(p=>p.z)*.62; aim.y=middle(p=>p.height)*.5+.2;
    // Turn only when the new buildings would be hidden behind the rest.
    const front=(yaw:number)=>aim.x*Math.sin(yaw)+aim.z*Math.cos(yaw);
    if(first || front(base)<-.3){
      const options=[-1,0,1,2].map(turn=>base+turn*Math.PI/2);
      base=options.reduce((best,yaw)=>front(yaw)>front(best)+.01 ? yaw : best);
    }
    snap=first||reduced;
    clock=fresh.size && !reduced ? -LEAD : Math.max(clock,3);
    if(!first) Object.assign(now,keep);
    if(fresh.size && !reduced) {
      const starts=new Map<number,number>();
      for(const face of scene.faces) if(face.start>=0) starts.set(face.lot,face.start);
      drops=scene.plots.flatMap((plot,i)=>{
        if(!fresh.has(plot.id)) return [];
        const node=document.createElement('div');
        const at=(starts.get(i+1) ?? 0)+LEAD;
        node.className='stage-drop';
        node.style.setProperty('--at',at.toFixed(3)+'s');
        node.style.setProperty('--deed',GROUPS[plot.card.group].color);
        for(let n=0;n<6;n++){
          const puff=document.createElement('i');
          const angle=n*Math.PI/3+.4;
          puff.style.setProperty('--dx',(Math.cos(angle)*1.15).toFixed(2));
          puff.style.setProperty('--dy',(Math.sin(angle)*.42-.12).toFixed(2));
          node.append(puff);
        }
        node.append(document.createElement('b'));
        const label=document.createElement('strong');
        label.textContent='+'+gains[i].toLocaleString('en-US');
        node.append(label);
        return [{lot:i+1,gain:gains[i],at,node}];
      });
    }
    mount();
    if(drops.length){
      layer.append(...drops.map(drop=>drop.node));
      // The table takes each hit. One compositor animation covers the whole hand.
      const total=(drops.at(-1)!.at+.5)*1000;
      const hits=drops.flatMap(({at})=>[
        {offset:at*1000/total,transform:'none'},
        {offset:(at*1000+45)/total,transform:'translateY(1.6%) scale(1.006,.975)'},
        {offset:(at*1000+115)/total,transform:'none'},
      ]);
      view?.canvas.animate([{offset:0,transform:'none'},...hits,{offset:1,transform:'none'}],{duration:total});
      cleanup=window.setTimeout(clearDrops,total+1500);
    }
    wake(AWAKE);
  }

  const observer=new ResizeObserver(()=>{ size(); });
  observer.observe(host);
  const sight=new IntersectionObserver(entries=>{
    onScreen=entries.at(-1)!.isIntersecting;
    wake(NUDGE);
  });
  sight.observe(host);
  const nudge=()=>{ if(!reduced) wake(NUDGE); };
  document.addEventListener('visibilitychange',nudge);
  window.addEventListener('pointerdown',nudge,{passive:true});

  const idle=window.requestIdleCallback as typeof window.requestIdleCallback|undefined;
  const schedule=()=>{
    if(job) return;
    job=idle ? idle(build,{timeout:180}) : window.setTimeout(build,24);
  };
  return {
    show(next:Show) {
      wanted=next;
      sign.lastElementChild!.textContent=next.label;
      if(!paused && next.city!==shown) schedule();
    },
    pause(value:boolean) {
      if(paused===value) return;
      paused=value;
      if(paused){ cancelAnimationFrame(handle); handle=0; return; }
      if(wanted && wanted.city!==shown) schedule();
      wake(NUDGE);
    },
    destroy() {
      dead=true;
      cancelAnimationFrame(handle);
      if(idle) window.cancelIdleCallback(job); else clearTimeout(job);
      clearTimeout(retry);
      clearDrops();
      observer.disconnect(); sight.disconnect();
      document.removeEventListener('visibilitychange',nudge);
      window.removeEventListener('pointerdown',nudge);
      release();
    },
  };
}

const nothing:Lot[]=[];

/** Decoration for the table: the player's own city, growing with every hand. */
export default function CityStage({state,locale,paused=false}:{state:GameState;locale:'id'|'en';paused?:boolean}) {
  const host=useRef<HTMLDivElement>(null);
  const layer=useRef<HTMLDivElement>(null);
  const sign=useRef<HTMLDivElement>(null);
  const stage=useRef<ReturnType<typeof createStage>|null>(null);
  useEffect(()=>{
    const current=createStage(host.current!,layer.current!,sign.current!);
    stage.current=current;
    return ()=>{ current.destroy(); stage.current=null; };
  },[]);
  const city=state.city ?? nothing;
  useEffect(()=>{ stage.current?.pause(paused); },[paused]);
  useEffect(()=>{
    stage.current?.show({city,label:locale==='id'?'Kotamu mulai dari sini':'Your city starts here'});
  },[city,locale]);
  return <div className={'city-stage'+(noir?' noir':'')} aria-hidden="true">
    <div className="stage-view" ref={host} />
    <div className="stage-layer" ref={layer}>
      <div className="stage-sign" ref={sign} hidden><i /><span /></div>
    </div>
  </div>;
}
