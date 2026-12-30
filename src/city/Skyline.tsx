import { useEffect, useMemo, useRef, useState } from 'react';
import { Landmark, Box, Lock, MapPin, Map, Building2, ChevronLeft, ChevronRight, Download, Maximize, Minus, Moon, Plus, RotateCcw, RotateCw, Sun, X } from 'lucide-react';
import { chipTick, playSound, prefersReducedMotion, pulseHaptic } from '../game/audio';
import { dealCode, gameTitle } from '../game/deal';
import type { GameState } from '../game/types';
import { useDialog } from '../motion';
import { areaFor, monas, mapSnapshot, sourceFor, osmSource, type Area } from './atlas';
import { collection, equip, icons, type CityIcon } from './collection';
import { buildDistrict, buildNeighborhood, buildIcon, buildMiniature, type District } from './model';
import { frame, project, renderDistrict, type Camera } from './render';
import database from './indonesia.json';

type CityProps = { state:GameState; locale:'id'|'en' };
type Command = 'left'|'right'|'in'|'out'|'reset'|'night'|'save'|number;
const noir=gameTitle.includes('Capitalist');
const clamp=(n:number, min:number, max:number) => Math.max(min,Math.min(max,n));
const number=(n:number)=>n.toLocaleString('en-US');
const points=(scene:District)=>scene.plots.reduce((sum,plot)=>sum+plot.points,0);

function postcard(scene:District, image:HTMLCanvasElement, night:boolean, code:string, id:boolean, location?:string, value=points(scene)) {
  const result=document.createElement('canvas');
  result.width=1600; result.height=1120;
  const pen=result.getContext('2d')!;
  const background=pen.createRadialGradient(800,480,0,800,480,980);
  background.addColorStop(0,night ? '#28466b' : '#71e0ce');
  background.addColorStop(1,night ? '#070e24' : '#12799c');
  pen.fillStyle=background; pen.fillRect(0,0,1600,1120);
  pen.drawImage(image,0,62,1600,908);
  pen.fillStyle='#081d2e'; pen.fillRect(0,970,1600,150);
  pen.fillStyle='#fff9d7';
  pen.font='900 49px "Manrope Variable", sans-serif'; pen.fillText(gameTitle,54,74);
  pen.font='bold 40px "DM Mono",monospace'; pen.fillText(code,54,1060);
  pen.fillStyle='#ffde84'; pen.font='bold 52px "DM Mono",monospace'; pen.textAlign='right';
  pen.fillText(number(value)+' '+(id ? 'poin' : 'pts'),1544,1061,680);
  pen.fillStyle='#fff7d5'; pen.font='bold 36px "Manrope Variable",sans-serif';
  pen.fillText(location ?? (scene.plots.length+(id?' aset':' properties')),1544,72,855);
  pen.textAlign='center';pen.fillStyle='#cee7d7';pen.font='500 21px "Manrope Variable",sans-serif';
  pen.fillText('© OpenStreetMap contributors · openstreetmap.org/copyright · ImmersiveMap · Asia 3D Assets by PandhuWibowo (CC BY 4.0)',800,1100,1515);
  result.toBlob(blob => {
    if(!blob) return;
    const link=document.createElement('a');
    link.href=URL.createObjectURL(blob);
    link.download=code+'-skyline.png'; link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),10000);
  });
}

export default function Skyline({state,locale,onClose}:CityProps & {onClose:()=>void}) {
  const id=locale==='id';
  const album=useMemo(()=>collection(state.city),[state.city]);
  const [equipped,setEquipped]=useState(album.equipped);
  const [view,setView]=useState<'city'|'landmarks'|'map'|'miniature'>(state.city?.length?'city':'landmarks');
  const showcase=view==='landmarks', atlas=view==='map', miniature=view==='miniature';
  const turntable=showcase||miniature;
  const [candidate,setCandidate]=useState(album.equipped);
  const icon=icons[candidate];
  const unlocked=album.assets.length>=icon.needed;
  const city=useMemo(()=>buildDistrict(state.city ?? [],new Set(state.lastPlayedCards.map(c=>c.id)),icons[equipped]),
    [state.city,state.lastPlayedCards,equipped]);
  const lots=city.plots;
  const count=lots.length;
  const code=dealCode(state);
  const [night,setNight]=useState(noir);
  const [selected,setSelected]=useState(count);
  const [software,setSoftware]=useState(false);
  const [credits,setCredits]=useState(false);
  const back=view!=='city' && count ? ()=>setView('city') : onClose;
  const moveIcon=(n:number)=>{
    setCandidate((candidate+n+icons.length)%icons.length);
    playSound('select',state.muted);
  };
  const applyIcon=()=>{
    if(!equip(icon,state.city??[]))return;
    setEquipped(candidate);
    playSound('score',state.muted);
    pulseHaptic(12);
    if(count) setView('city');
    else onClose();
  };
  const dialog=useDialog(back);
  const container=useRef<HTMLDivElement>(null);
  const marker=useRef<HTMLSpanElement>(null);
  const issue=useRef<(command:Command)=>void>(()=>{});
  const current=lots[selected-1];
  const place=current ? areaFor(current.card.name) : monas;
  const district=useMemo(()=>showcase ? buildIcon(icon) : atlas ? buildNeighborhood(place) :
    miniature && current ? buildMiniature(current) : city,[showcase,icon,atlas,place,city,miniature,current]);
  // In the city, selecting a different lot must not restart the camera or
  // construction sequence. Only a change of scene needs another renderer.
  const caption=atlas?place.label:miniature?current?.card.name:undefined;
  const value=miniature?current?.points:undefined;
  const hero=showcase?icon.id:undefined;
  const initial=useRef({selected,night});
  initial.current={selected,night};
  const openMap=()=>{
    playSound('draw',muted);
    setView(atlas?'city':'map');
  };
  const muted=state.muted;

  useEffect(()=>{
    const host=container.current!;
    const { canvas,renderer,hardware }=renderDistrict(district,software);
    const lost=(e:Event)=>{ e.preventDefault(); setSoftware(true); };
    canvas.addEventListener('webglcontextlost',lost);
    canvas.setAttribute('aria-hidden','true');
    canvas.dataset.mode=hardware?'webgl':'canvas';
    host.prepend(canvas);
    const camera: Camera={yaw:turntable?(hero==='ampera_bridge'?.91:.46):atlas?.43:.68,
      tilt:turntable?(hero==='gbk_stadium'?.76:.47):atlas?.62:.58,zoom:1,focus:0,
      night:initial.current.night,time:0,selected:atlas||turntable?0:initial.current.selected};
    let targetYaw=camera.yaw, targetZoom=1;
    let dirty=true, last=-100, handle=0, touched=false;
    const reduced=prefersReducedMotion();
    const started=performance.now();
    let heard=-1;
    const fresh=district.faces.reduce((time,f)=>Math.max(f.start,time),-1);
    const paint=()=>{
      const view=frame(district,camera,canvas.width,canvas.height);
      renderer.draw(camera,view);
      const lot=district.plots[camera.selected-1];
      if(marker.current && lot) {
        const [x,y]=project([lot.x,lot.height+.055,lot.z],view);
        marker.current.style.left=(100*x/canvas.width)+'%';
        marker.current.style.top=(100*y/canvas.height)+'%';
        marker.current.hidden=y<8 || camera.time<fresh+.48;
      }
    };
    const redraw=()=>{
      dirty=true;
      if(!handle) handle=requestAnimationFrame(step);
    };
    function step(now:number) {
      handle=0;
      const running=!reduced && !atlas && (hardware || now-started<1800);
      if(running) handle=requestAnimationFrame(step);
      if(document.hidden || (!dirty && now-last<(hardware ? 32 : 65))) return;
      if(turntable && hardware && !reduced && !touched)targetYaw+=.00018*Math.min(64,now-last);
      last=now;
      camera.time=reduced || atlas ? 3 : (now-started)/1000;
      const beat=Math.floor(camera.time/.125);
      if(!reduced && beat!==heard && beat<=4 && beat*.125<=fresh) {
        chipTick(beat,false,muted);
        heard=beat;
      }
      camera.zoom+=(targetZoom-camera.zoom)*(reduced ? 1 : .27);
      camera.yaw+=(targetYaw-camera.yaw)*(reduced ? 1 : .22);
      camera.focus=clamp((camera.zoom-1)*.75,0,1);
      paint();
      dirty=Math.abs(camera.yaw-targetYaw)+Math.abs(targetZoom-camera.zoom)>.002;
      if(dirty && !handle) handle=requestAnimationFrame(step);
    }
    const observer=new ResizeObserver(()=>{
      const density=Math.min(devicePixelRatio||1,hardware?2:1.35,(hardware?1750:940)/Math.max(1,host.clientWidth));
      canvas.width=Math.max(1,Math.round(host.clientWidth*density));
      canvas.height=Math.max(1,Math.round(host.clientHeight*density));
      redraw();
    });
    observer.observe(host);
    const choose=(n:number)=>{
      if(n<1 || n>count) return;
      camera.selected=n;
      setSelected(n);
      pulseHaptic(5);
      playSound('select',muted);
      redraw();
    };
    let drag: {x:number;y:number;yaw:number;tilt:number;pid:number}|null=null;
    const coords=(e:PointerEvent)=>{
      const r=canvas.getBoundingClientRect();
      return document.documentElement.classList.contains('turned') ?
        {x:(e.clientY-r.top)/r.height,y:(r.right-e.clientX)/r.width} :
        {x:(e.clientX-r.left)/r.width,y:(e.clientY-r.top)/r.height};
    };
    canvas.onpointerdown=e=>{
      if(drag) return;
      touched=true;
      canvas.setPointerCapture(e.pointerId);
      drag={...coords(e),yaw:camera.yaw,tilt:camera.tilt,pid:e.pointerId};
    };
    canvas.onpointermove=e=>{
      if(drag?.pid!==e.pointerId) return;
      const p=coords(e);
      targetYaw=camera.yaw=drag.yaw-(p.x-drag.x)*4.9;
      camera.tilt=clamp(drag.tilt+(p.y-drag.y)*1.1,.32,1.15);
      redraw();
    };
    canvas.onpointerup=e=>{
      if(drag?.pid!==e.pointerId) return;
      const p=coords(e);
      if(Math.hypot(p.x-drag.x,p.y-drag.y)<.021) {
        if(atlas || turntable) targetZoom=targetZoom>1.1 ? 1 : (turntable?1.5:2);
        else {
          const picked=renderer.pick(p.x*canvas.width,p.y*canvas.height);
          if(picked && picked===camera.selected){setView('miniature');playSound('draw',muted);}
          else choose(picked);
        }
        redraw();
      }
      drag=null;
    };
    canvas.onlostpointercapture=canvas.onpointercancel=()=>{drag=null;};
    issue.current=command=>{
      touched=true;
      if(typeof command==='number'){choose(command);return;}
      if(command==='left') targetYaw-=Math.PI/4;
      if(command==='right') targetYaw+=Math.PI/4;
      if(command==='out') targetZoom=Math.max(1,targetZoom-.5);
      if(command==='in') targetZoom=Math.min(3,targetZoom+.5);
      if(command==='reset'){targetZoom=1; targetYaw=.68; camera.tilt=.58;}
      if(command==='night'){camera.night=!camera.night;setNight(camera.night);}
      if(command==='save') {
        const [w,h]=[canvas.width,canvas.height];
        canvas.width=1600; canvas.height=908;
        const still={...camera,zoom:1,focus:0,time:3,selected:0};
        renderer.draw(still,frame(district,still,1600,908));
        postcard(city,canvas,still.night,code,id,caption,value);
        canvas.width=w; canvas.height=h;
      }
      playSound('select',muted);
      redraw();
    };
    return ()=>{
      cancelAnimationFrame(handle);
      observer.disconnect();
      canvas.removeEventListener('webglcontextlost',lost);
      renderer.dispose();
      canvas.remove();
    };
  },[count,code,district,id,muted,software,atlas,city,hero,turntable,caption,value]);

  return <div className="sky-overlay">
    <article className={'sky-map'+(night?' night':'')} ref={dialog}
      aria-label={id?'Kota 3D':'3D city'} role="dialog" aria-modal="true">
      <header>
        <strong>{showcase?<Landmark/>:miniature?<Box/>:atlas ? <MapPin /> : <Building2 />} {showcase ? (id?'Ikon kota':'Landmarks') : miniature ? (id?'Miniatur':'Miniature') : atlas ? (id?'Lokasi 3D':'3D map') : (id?'Kota saya':'My city')}</strong>
        <div>{showcase ? album.available.length+' / '+icons.length+(id?' terbuka':' unlocked') : atlas || miniature ? place.label : <>{count} {id?'aset':count===1?'property':'properties'} <b>·</b> {number(points(city))} {id?'poin':'pts'}</>}</div>
        <button onClick={back} aria-label={id?'Kembali':'Back'}><X />{id?'Kembali':'Back'}</button>
      </header>
      <div className="sky-body">
        <div className="sky-canvas" ref={container}>
          <button className="sky-source" type="button" onClick={()=>setCredits(true)}>© OpenStreetMap contributors · {id?'Sumber':'Credits'}</button>
          {view==='city' && <button className="sky-icons" onClick={()=>{
            setCandidate(equipped); setView('landmarks');playSound('draw',muted);
          }}><Landmark />{id?'Ikon kota':'Landmarks'} <b>{album.available.length}/{icons.length}</b></button>}
          {current && view==='city' && <>
            <span className="sky-marker" ref={marker} aria-hidden="true" />
            <button className="sky-mini" onClick={()=>{setView('miniature');playSound('draw',muted);}}>
              <Box />{id?'Lihat dekat':'Close-up'}
            </button>
          </>}
          <div className="sky-controls">
            {([
              ['left',RotateCcw,id?'Putar kiri':'Rotate left'],['right',RotateCw,id?'Putar kanan':'Rotate right'],
              ['out',Minus,id?'Perkecil':'Zoom out'],['in',Plus,id?'Perbesar':'Zoom in'],
              ['reset',Maximize,id?'Lihat seluruh kota':'Fit city'],
              ['night',night?Sun:Moon,night ? (id?'Siang':'Daylight') : (id?'Malam':'Night')],
            ] as const).map(([command,Icon,label])=><button key={command} onClick={()=>issue.current(command)} aria-label={label} title={label}><Icon /></button>)}
          </div>
        </div>
        <aside>
          {showcase ? <>
            <nav>
              <button aria-label={id?'Ikon sebelumnya':'Previous landmark'} onClick={()=>moveIcon(-1)}><ChevronLeft/></button>
              <span>{candidate+1} / {icons.length}</span>
              <button aria-label={id?'Ikon berikutnya':'Next landmark'} onClick={()=>moveIcon(1)}><ChevronRight/></button>
            </nav>
            <div className="sky-detail" aria-live="polite" key={icon.id}>
              <h2>{icon.name}</h2><strong>{icon.city}</strong>
              <span>{album.assets.length} {id?'aset unik':'different properties'}</span>
            </div>
            <p>{!unlocked ? (id?'Bangun '+(icon.needed-album.assets.length)+' aset baru lagi untuk membuka ikon ini.':
              'Build '+(icon.needed-album.assets.length)+' more unique properties to unlock it.') :
              count ? (id?'Pasang di pusat kota. Skormu tetap sama.':'Place it in your city centre. Your score stays the same.') :
                (id?'Cetak poin untuk membangun kota. Aset baru membuka ikon lain.':'Score with new cards to build your city and unlock more landmarks.')}</p>
            <button className="sky-download" disabled={!unlocked} onClick={applyIcon}>
              {!unlocked ? <><Lock/>{album.assets.length} / {icon.needed}</> :
               count ? (candidate===equipped ? (id?'Kota saya':'My city') : (id?'Pasang ikon':'Place landmark')) :
                 candidate===equipped ? (id?'Kembali':'Back to game') : (id?'Pakai ikon':'Use landmark')}
            </button>
          </> : <>
          {current && <>
            <nav>
              <button onClick={()=>issue.current(selected===1?count:selected-1)} aria-label={id?'Aset sebelumnya':'Previous property'}><ChevronLeft /></button>
              <span>{selected} / {count}</span>
              <button onClick={()=>issue.current(selected===count?1:selected+1)} aria-label={id?'Aset berikutnya':'Next property'}><ChevronRight /></button>
            </nav>
          </>}
          {atlas ? <>
            <div className="sky-detail" key={place.label} aria-live="polite">
              <h2>{current?.card.name ?? (id?'Monumen Nasional':'National Monument')}</h2>
              <strong>{place.buildings.length} {id?'denah':'footprints'}</strong>
              <span>{id?'Geser untuk memutar. Ketuk untuk zoom.':'Drag to orbit. Tap to zoom.'}</span>
            </div>
            <p>{place.model ? (id?'Model 3D dari ImmersiveMap.':'3D model by ImmersiveMap.') :
              (id?'Cuplikan peta OSM. Tinggi yang belum dipetakan memakai perkiraan.':'OSM map excerpt. Missing heights are estimated.')}</p>
            {current ? <button className="sky-download" onClick={openMap}><Building2/>{id?'Kota saya':'My city'}</button>
              : <button className="sky-download" onClick={onClose}>{id?'Mulai bangun':'Back to the game'}</button>}
          </> : current && <>
            <div className="sky-detail" key={current.id} aria-live="polite">
              <h2>{current.card.name}</h2>
              <strong>{number(current.points)} {id?'poin':'pts'}</strong>
              <span>{id?'Dimainkan ':'Played '}{current.builds}×</span>
            </div>
            <p>{miniature ? (id?'Geser untuk memutar. Ketuk untuk zoom.':'Drag to orbit. Tap to zoom.') :
              (id?'Ketuk aset untuk memilihnya. Ketuk lagi untuk melihat dari dekat.':'Tap a property to select it. Tap again for a close-up.')}</p>
            <button className="sky-visit" onClick={openMap}><Map />{id?'Lihat lokasi':'Explore map'}</button>
          </>}
          {current && <button className={atlas?'sky-visit':'sky-download'} onClick={()=>issue.current('save')}><Download />{id?'Simpan foto':'Save photo'}</button>}
          </>}
        </aside>
      </div>
      {credits && <Credits place={showcase?monas:place} icon={showcase?icon:undefined} id={id} close={()=>setCredits(false)} />}
    </article>
  </div>;
}

function Credits({place,icon,id,close}:{place:Area; icon?:CityIcon; id:boolean; close:()=>void}) {
  const ref=useDialog(close);
  const source=icon && icon!==icons[0] ? undefined : sourceFor(place);
  const download=()=>{
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([JSON.stringify(database)],{type:'application/json'}));
    a.download='indonesia-osm-odbl.json'; a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),15000);
  };
  return <div className="sky-cover">
    <section ref={ref} className="sky-credits" role="dialog" aria-label={id?'Sumber':'Credits'} aria-modal="true">
      <button onClick={close} aria-label={id?'Tutup':'Close'}><X/></button>
      <h2>{icon ? icon.name+' · '+icon.city : place.label}</h2>
      {icon ? <p>{id?'Miniatur dari ':'Miniature from '}{icon===icons[0]?'ImmersiveMap':'Asia 3D Assets'}.
        {' '}{id?'Warna dan taman dibuat khusus untuk permainan ini.':'The colours and landscaping were created for the game.'}</p> :
        <><p>{id?'Tata kota mengikuti urutan kartumu. Tampilan lokasi memakai cuplikan peta sekitar aset. Warna, dekorasi, dan tinggi yang belum tercatat adalah ilustrasi.':
        'You decide the city layout by playing cards. Explore map shows a sample of the surrounding area. Colours, decorations and missing heights are illustrated.'}</p>
        <p><a href={osmSource(place)} target="_blank" rel="noopener noreferrer">{id?'Buka di OpenStreetMap':'View on OpenStreetMap'}</a> · {mapSnapshot}</p></>}
      <p><a href={database.source} target="_blank" rel="noopener noreferrer">{database.credit}</a> · <a href={database.licenseUrl} target="_blank" rel="noopener noreferrer">{database.license}</a></p>
      <button onClick={download}><Download/>{id?'Unduh data peta':'Download map data'}</button>
      <p><a href={source || 'https://immersivemap.dev/models/in/jakarta/'} target="_blank" rel="noopener noreferrer">ImmersiveMap contributors</a> · CC0 · {id?'Model Jakarta disederhanakan.':'Simplified Jakarta models.'}</p>
      <p><a href="https://github.com/PandhuWibowo/asia-3d-assets" target="_blank" rel="noopener noreferrer">Asia 3D Assets</a> by PandhuWibowo · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a> · {id?'Bentuk disederhanakan, ukuran dan warna disesuaikan.':'Models simplified, resized and recoloured.'}</p>
    </section>
  </div>;
}
