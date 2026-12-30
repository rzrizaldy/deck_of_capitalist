import { noteShare } from './stats';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Download, MessageCircle, Send, X } from 'lucide-react';
import { citySnapshot } from './city/snapshot';
import { CARD_TEMPLATES } from './game/data';
import { duelCode, gameTitle, openingScore } from './game/deal';
import { MARKET_DIFFICULTY } from './game/engine';
import type { GameState } from './game/types';
import { useDialog } from './motion';
import './share.css';

type Locale='id'|'en';
type Format='feed'|'story';
type Words=[id:string,en:string,quipId:string,quipEn:string];

const noir=gameTitle.includes('Capitalist');
const store=noir ? '' : 'https://rzrizaldy.itch.io/deck-of-prosperity';
const levels={casual:'Santai',trader:'Pasar',tycoon:'Kelas berat'};

// The middle ranks follow the kind of property that earned the most points.
const bright:{ranks:Words[];local:Record<string,[Words,Words]>}={
  ranks:[
    ['Juragan Lahan Kosong','Empty Lot Tycoon','Tanahnya luas, bangunannya nyusul.','Plenty of land. Buildings coming soon, promise.'],
    ['Anak Kos Ambisius','Ambitious Room Renter','Mimpinya punya gedung, bayar kos masih nawar.','Dreams in towers, pays rent in coins.'],
    ['Calon Konglomerat','Almost a Mogul','Kartu namanya udah jadi, tinggal nunggu kayanya.','The business cards are printed. The money is on its way.'],
    ['Wali Kota Dadakan','Accidental Mayor','Nggak ikut pilkada, eh malah punya kota.','Never ran for office. Ended up with a city.'],
    ['Penguasa Cakrawala','Ruler of the Skyline','Matahari mau terbit aja izin dulu.','Even the sunrise asks permission now.'],
  ],
  local:{
    RESIDENTIAL:[
      ['Juragan Kontrakan','Rent Day Boss','Tiap tanggal satu, semua penghuni mendadak tidur.','Every first of the month, all the tenants go quiet.'],
      ['Sultan Perumahan','Suburb Sultan','Satpamnya hafal bunyi klaksonnya.','The guards know that car horn by heart.']],
    COMMERCIAL:[
      ['Raja Ruko','Shophouse King','Baru satu ruko laku, gayanya udah kayak punya mal.','Sold one shop. Already acts like it’s a mall.'],
      ['Penguasa Mal','Mall Monarch','Mal punya sendiri, tetap lupa parkir di lantai berapa.','Owns the mall. Still can’t find the car.']],
    INNOVATION:[
      ['Bos Pabrik Rumahan','Backyard Factory Boss','Pabriknya kecil, berisiknya sekecamatan.','Small factory. The whole district can hear it.'],
      ['Suhu Startup','Startup Sensei','Kantornya banyak, colokan tetap rebutan.','So many offices. Still fighting over one socket.']],
    INFRASTRUCTURE:[
      ['Mandor Jalan Baru','Roadworks Foreman','Kemarin diaspal, besok digali lagi.','Paved yesterday. Digging it up again tomorrow.'],
      ['Raja Jalan Tol','Toll Road King','Semua orang lewat, dia yang senyum.','Everyone drives through. One person smiles.']],
  },
};
const dark:typeof bright={
  ranks:[
    ['Baron Tanah Kosong','Baron of Nothing','Dipagari dulu, dibangunnya entah kapan.','Fence first. Buildings whenever.'],
    ['Makelar Magang','Intern Middleman','Modalnya nekat sama nomor HP orang dalam.','Runs on nerve and one insider’s phone number.'],
    ['Konglomerat Tanggung','Nearly a Tycoon','Belum kaya banget, tapi udah minta karpet merah.','Not that rich yet. Wants the red carpet anyway.'],
    ['Oligark Akhir Pekan','Weekend Oligarch','Senin rapat, Sabtu beli pulau.','Meetings on Monday. Buys an island on Saturday.'],
    ['Penguasa Cakrawala','Owner of the Skyline','Langit udah dikavling, tinggal dipagari.','The sky is subdivided. The fence goes up next.'],
  ],
  local:{
    RESIDENTIAL:[
      ['Raja Kosan','Boarding House King','Bocornya gratis, air panasnya bayar.','Leaks are free. Hot water is extra.'],
      ['Kolektor Perumahan','House Hoarder','Rumahnya puluhan, yang ditinggali nggak ada.','Owns dozens of homes. Lives in none of them.']],
    COMMERCIAL:[
      ['Raja Ruko','Shophouse King','Rukonya kosong, harganya tetap naik.','The shops are empty. The price still goes up.'],
      ['Bandar Mal','Mall Baron','Semua tenant senyum, soalnya semua nunggak.','Every tenant smiles. Every tenant owes rent.']],
    INDUSTRIAL:[
      ['Juragan Cerobong','Chimney Boss','Asapnya buat warga, untungnya buat dia.','The smoke is shared. The profit isn’t.'],
      ['Kaisar Cerobong','Smokestack Emperor','Langitnya kelabu, laporannya hijau.','Grey skies. Very green report.']],
    UTILITY:[
      ['Juragan Tiang Listrik','Power Pole Boss','Listriknya mati, tagihannya tetap nyala.','The power is out. The bill still works.'],
      ['Penguasa Meteran','Meter Overlord','Keran netes sekali, meterannya lari.','One drip from the tap and the meter sprints.']],
    TRANSPORT:[
      ['Tuan Palang Parkir','Parking Gate Lord','Palangnya macet, tarifnya jalan terus.','The gate is stuck. The meter isn’t.'],
      ['Raja Gerbang Tol','Tollgate King','Macet dua jam, bayarnya tetap penuh.','Two hours of traffic. Full price.']],
  },
};

function earnedRank(state:GameState,id:boolean) {
  const book=noir ? dark : bright;
  const lots=state.city ?? [];
  const won=state.phase==='victory';
  // 0 empty, 1 beginner, 2 and 3 follow the city, 4 to 6 are the top table.
  let tier:number;
  if(!lots.length) tier=0;
  else if(state.quick) tier=1+[.35,.7,1.05,1.5,2.2].filter(step=>state.runScore>=openingScore*step).length;
  else if(won) tier=state.difficulty==='casual' ? 5 : 6;
  else tier=[1,2,2,3,3,4,4,5,5][Math.max(0,Math.min(8,state.round-1))];
  const totals=new Map<string,number>();
  for(const lot of lots){
    const group=CARD_TEMPLATES.find(card=>card.id===lot.id)?.group;
    if(group) totals.set(group,(totals.get(group) ?? 0)+lot.points);
  }
  const main=[...totals].sort((a,b)=>b[1]-a[1])[0]?.[0];
  const words=tier===2||tier===3 ? book.local[main ?? 'RESIDENTIAL'][tier-2] : book.ranks[tier<2 ? tier : tier-2];
  return {tier,title:words[id?0:1],quip:words[id?2:3]};
}

type Card={
  title:string; quip:string; level:string; score:string; scoreLabel:string;
  facts:[string,string][]; best:string; hook:string; code:string; where:string;
};
const ink=noir ? {
  sky:['#100b24','#35183b','#8c3438'],disc:['#ff9a4c','#e2533f'],ray:'#ffb07010',
  title:'#ffedd2',quip:'#f6c9a0',ticket:'#1b1226',paper:'#ffe9cb',soft:'#c9a5a6',accent:'#ff9a55',
  pill:'#ff9a55',pillText:'#251018',edge:'#ff9a5566',credit:'#ffdcc0',shade:'#08041199',
} : {
  sky:['#ffe9b8','#ffd493','#63c9bd'],disc:['#fff7d2','#ffbf57'],ray:'#fffbe34d',
  title:'#0d3f3c',quip:'#36554a',ticket:'#fffaea',paper:'#123f3a',soft:'#5b746a',accent:'#c6472f',
  pill:'#123f3a',pillText:'#ffe08a',edge:'#123f3a30',credit:'#0c3936',shade:'#0b45425c',
};
const sans=(weight:number,size:number)=>weight+' '+size+'px "Manrope Variable", sans-serif';
const mono=(size:number)=>'500 '+size+'px "DM Mono", monospace';
const osmCredit=['© OpenStreetMap contributors · openstreetmap.org/copyright','ImmersiveMap · Asia 3D Assets by PandhuWibowo (CC BY 4.0)'];

function wrap(pen:CanvasRenderingContext2D,text:string,width:number) {
  const lines=[''];
  for(const word of text.split(' ')){
    const line=lines.at(-1)!;
    const longer=line ? line+' '+word : word;
    if(line && pen.measureText(longer).width>width) lines.push(word);
    else lines[lines.length-1]=longer;
  }
  // Avoid leaving one short word alone at the end.
  if(lines.length===2 && !lines[1].includes(' ')){
    const first=lines[0].split(' ');
    if(first.length>2) lines[1]=first.pop()+' '+lines[1];
    lines[0]=first.join(' ');
  }
  return lines;
}
function fit(pen:CanvasRenderingContext2D,text:string,font:(size:number)=>string,size:number,width:number) {
  pen.font=font(size);
  const actual=Math.floor(Math.min(size,size*width/pen.measureText(text).width));
  pen.font=font(actual);
  return actual;
}

function drawCard(city:HTMLCanvasElement,card:Card,format:Format) {
  const story=format==='story';
  const width=1080,height=story ? 1920 : 1350;
  // Stories keep their own buttons over the first 250 and the last 340 pixels.
  const top=story ? 268 : 62,bottom=story ? 1566 : 1318;
  const canvas=document.createElement('canvas');
  canvas.width=width; canvas.height=height;
  const pen=canvas.getContext('2d')!;

  pen.textBaseline='alphabetic';
  const size=fit(pen,card.title,n=>sans(800,n),132,936);
  const titleY=top+76+size*.86;
  pen.font=sans(700,37);
  const quip=wrap(pen,card.quip,900);
  const cityTop=titleY+62+(quip.length-1)*46+6;
  const middle=cityTop+398;

  const sky=pen.createLinearGradient(0,0,0,height);
  ink.sky.forEach((color,i)=>sky.addColorStop(i/2,color));
  pen.fillStyle=sky; pen.fillRect(0,0,width,height);
  pen.save();
  pen.translate(540,middle);
  pen.fillStyle=ink.ray;
  for(let i=0;i<18;i++){
    pen.rotate(Math.PI/9);
    pen.beginPath(); pen.moveTo(0,0); pen.lineTo(-150,-1500); pen.lineTo(150,-1500); pen.fill();
  }
  pen.restore();
  const disc=pen.createLinearGradient(0,middle-370,0,middle+370);
  disc.addColorStop(0,ink.disc[0]); disc.addColorStop(1,ink.disc[1]);
  pen.fillStyle=disc;
  pen.beginPath(); pen.arc(540,middle,372,0,Math.PI*2); pen.fill();

  pen.fillStyle=ink.title;
  pen.font=sans(800,34); pen.fillText(gameTitle,72,top+28);
  pen.textAlign='right'; pen.font=mono(29); pen.fillText(card.level,1008,top+28);
  pen.textAlign='left';
  pen.font=sans(800,size);
  pen.fillText(card.title,68,titleY);
  pen.fillStyle=ink.quip; pen.font=sans(700,37);
  quip.forEach((line,i)=>pen.fillText(line,72,titleY+62+i*46));

  const ticketH=416, ticketY=bottom-82-ticketH;
  const room=ticketY+44-cityTop;
  const ratio=Math.min(1080/city.width,room/city.height);
  const w=city.width*ratio,h=city.height*ratio;
  const cityY=cityTop+(room-h)/2;
  pen.save();
  // A gradient, because canvas blur is missing on older iPhones.
  pen.translate(540,cityY+h*.8); pen.scale(1,.31);
  const shade=pen.createRadialGradient(0,0,w*.12,0,0,w*.46);
  shade.addColorStop(0,ink.shade); shade.addColorStop(1,ink.shade.slice(0,7)+'00');
  pen.fillStyle=shade; pen.fillRect(-w/2,-w/2,w,w);
  pen.restore();
  pen.imageSmoothingQuality='high';
  pen.drawImage(city,(1080-w)/2,cityY,w,h);

  // A ticket to the same deal, with the usual torn edge.
  const x=44,right=1036,tear=ticketY+238;
  pen.save();
  pen.shadowColor=noir ? '#0009' : '#0a3b3a55'; pen.shadowBlur=34; pen.shadowOffsetY=12;
  pen.fillStyle=ink.ticket;
  pen.beginPath();
  pen.moveTo(x+26,ticketY); pen.arcTo(right,ticketY,right,ticketY+60,26);
  pen.lineTo(right,tear-19); pen.arc(right,tear,19,-Math.PI/2,Math.PI/2,true);
  pen.arcTo(right,ticketY+ticketH,right-60,ticketY+ticketH,26);
  pen.arcTo(x,ticketY+ticketH,x,ticketY+ticketH-60,26);
  pen.lineTo(x,tear+19); pen.arc(x,tear,19,Math.PI/2,-Math.PI/2,true);
  pen.arcTo(x,ticketY,x+60,ticketY,26);
  pen.closePath(); pen.fill();
  pen.restore();
  pen.strokeStyle=ink.edge; pen.lineWidth=3; pen.setLineDash([11,11]);
  pen.beginPath(); pen.moveTo(x+34,tear); pen.lineTo(right-34,tear); pen.stroke(); pen.setLineDash([]);

  const label=(text:string,px:number,py:number)=>{
    pen.fillStyle=ink.soft; pen.font=sans(700,27); pen.fillText(text,px,py);
  };
  label(card.scoreLabel,84,ticketY+55);
  pen.fillStyle=ink.accent;
  const digits=fit(pen,card.score,n=>sans(800,n),124,500);
  pen.fillText(card.score,79,ticketY+68+digits*.8);
  card.facts.forEach(([name,value],i)=>{
    const px=640+i*190;
    label(name,px,ticketY+55);
    pen.fillStyle=ink.paper; fit(pen,value,n=>sans(800,n),62,i ? 172 : 170);
    pen.fillText(value,px,ticketY+120);
  });
  if(card.best){
    pen.fillStyle=ink.paper; fit(pen,card.best,n=>sans(700,n),32,912);
    pen.fillText(card.best,84,ticketY+208);
  }
  pen.fillStyle=ink.paper; fit(pen,card.hook,n=>sans(800,n),43,912);
  pen.fillText(card.hook,84,tear+62);
  fit(pen,card.code,mono,45,470);
  const codeW=pen.measureText(card.code).width+52;
  pen.fillStyle=ink.pill; pen.beginPath(); pen.roundRect(84,tear+88,codeW,68,15); pen.fill();
  pen.fillStyle=ink.pillText; pen.fillText(card.code,110,tear+137);
  if(card.where){
    pen.fillStyle=ink.soft; fit(pen,card.where,n=>sans(700,n),28,right-40-(84+codeW+26));
    pen.fillText(card.where,84+codeW+26,tear+132);
  }

  pen.textAlign='center'; pen.fillStyle=ink.credit; pen.font=sans(600,23);
  osmCredit.forEach((line,i)=>pen.fillText(line,540,bottom-34+i*31,960));
  return new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>{
    canvas.width=canvas.height=1;
    if(blob) resolve(blob); else reject(new Error('Image export unavailable'));
  },'image/png'));
}

export default function ShareResult({state,locale,onClose}:{state:GameState;locale:Locale;onClose:()=>void}) {
  const id=locale==='id';
  const [format,setFormat]=useState<Format>('feed');
  const [images,setImages]=useState<Partial<Record<Format,{url:string;file:File}>>>({});
  const [failed,setFailed]=useState(false);
  const [copied,setCopied]=useState(false);
  const [manual,setManual]=useState(false);
  const field=useRef<HTMLTextAreaElement>(null);
  const dialog=useDialog(onClose);
  const code=duelCode(state,state.runScore);

  const {card,text}=useMemo(()=>{
    const number=(n:number)=>n.toLocaleString(id ? 'id-ID' : 'en-US');
    const won=state.phase==='victory';
    const rounds=won ? 8 : state.round-1;
    const lots=state.city ?? [];
    const score=number(state.runScore);
    const rank=earnedRank(state,id);
    const level=state.quick ? (id ? 'Duel kilat' : 'Quick duel') : id ? levels[state.difficulty] : MARKET_DIFFICULTY[state.difficulty].label;
    const stat=state.quick ? (id ? '4 giliran' : '4 hands') : id ? 'Lolos '+rounds+'/8 pasar' : rounds+'/8 markets cleared';
    const top=lots.reduce<typeof lots[number]|undefined>((best,lot)=>!best || lot.points>best.points ? lot : best,undefined);
    const place=CARD_TEMPLATES.find(item=>item.id===top?.id)?.name;
    const hook=!lots.length ? (id ? 'Kotaku masih kosong. Kamu bisa lebih rame?' : 'My city’s still empty. What’s your excuse?')
      : rank.tier>=4 ? (id ? 'Kartunya sama persis. Masa kalah sama aku?' : 'Same exact cards. Surely you can keep up?')
        : (id ? 'Skor segini aja belum tentu kamu lewat.' : 'Go on, beat this. It’s not even my best.');
    const web=window.top===window && /^https?:$/.test(location.protocol) && !location.hostname.endsWith('.itch.zone');
    const url=web ? location.origin+location.pathname+'#deal='+code : store;
    const site=url.replace(/^https?:\/\//,'').replace(/#.*$/,'').replace(/\/$/,'');
    const made:Card={
      title:rank.title,quip:rank.quip,level,score,scoreLabel:id ? 'Skor' : 'Score',
      facts:[[id ? 'Aset' : 'Properties',String(lots.length)],state.quick ? [id ? 'Giliran' : 'Hands','4'] : [id ? 'Pasar' : 'Markets',rounds+'/8']],
      best:top && place ? (id ? 'Paling cuan: ' : 'Best district: ')+place+' · '+number(top.points)
        : id ? 'Belum ada aset. Tanahnya masih buat main bola.' : 'No properties yet. Good spot for football, though.',
      hook,code,where:site || (id ? 'Tantangan → masukkan kode' : 'Challenges → enter code'),
    };
    return {card:made,text:[gameTitle+' · '+level,rank.title+' · '+stat+' · '+score,hook,
      (id ? 'Tantangan → ' : 'Challenges → ')+code,url].filter(Boolean).join('\n')};
  },[state,id,code]);

  useEffect(()=>{
    let cancelled=false;
    const urls:string[]=[];
    setImages({}); setFailed(false);
    (async()=>{
      // Canvas text does not trigger font loading by itself.
      const [city]=await Promise.all([
        citySnapshot(state,{width:1080,height:640,night:noir}),
        document.fonts.load('800 40px "Manrope Variable"'),document.fonts.load('500 40px "DM Mono"'),
      ]);
      for(const kind of ['feed','story'] as const){
        if(cancelled) return;
        const blob=await drawCard(city,card,kind);
        if(cancelled) return;
        const url=URL.createObjectURL(blob);
        urls.push(url);
        const file=new File([blob],code+(kind==='story' ? '-story' : '')+'.png',{type:'image/png'});
        setImages(ready=>({...ready,[kind]:{url,file}}));
      }
    })().catch(()=>{ if(!cancelled) setFailed(true); });
    return ()=>{ cancelled=true; urls.forEach(url=>URL.revokeObjectURL(url)); };
  },[state,card,code]);

  const image=images[format];
  const copy=async()=>{
    noteShare();
    try { await navigator.clipboard.writeText(text); setCopied(true); setManual(false); }
    catch { setManual(true); field.current?.focus(); field.current?.select(); }
  };
  const send=async()=>{
    noteShare();
    const files=image ? [image.file] : [];
    const picture=files.length>0 && typeof navigator.canShare==='function' && navigator.canShare({files});
    try { await navigator.share(picture ? {title:gameTitle,text,files} : {title:gameTitle,text}); }
    catch(error) { if(!(error instanceof DOMException && error.name==='AbortError')) await copy(); }
  };
  const whatsapp=()=>{ noteShare(); window.open('https://wa.me/?text='+encodeURIComponent(text),'_blank','noopener,noreferrer'); };
  const native=typeof navigator.share==='function';

  return <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
    <section ref={dialog} className={'modal challenge share share-sheet'+(noir ? ' noir' : '')} role="dialog" aria-modal="true"
      aria-label={id ? 'Bagikan skor' : 'Share score'} onMouseDown={event=>event.stopPropagation()}>
      <header>
        <h2>{id ? 'Pamerin kotamu' : 'Show off your city'}</h2>
        <button className="icon-button" onClick={onClose} aria-label={id ? 'Tutup' : 'Close'}><X aria-hidden="true" /></button>
      </header>
      <div className="modal-body">
        <figure className={format} aria-busy={!image && !failed}>
          {image ? <img key={format} alt={gameTitle+' · '+card.title+' · '+card.score+' · '+code} src={image.url} />
            : <span role="status">{failed ? (id ? 'Gambarnya gagal dibuat. Pesannya tetap bisa dikirim.' : 'Couldn’t make the picture. You can still send the message.')
              : id ? 'Lagi motret kotamu…' : 'Taking a photo of your city…'}</span>}
        </figure>
        <div>
          <div className="share-format" role="group" aria-label={id ? 'Ukuran gambar' : 'Picture size'}>
            <button type="button" aria-pressed={format==='feed'} onClick={()=>setFormat('feed')}><i />Feed</button>
            <button type="button" aria-pressed={format==='story'} onClick={()=>setFormat('story')}><i />Story</button>
          </div>
          {native && <button type="button" className="primary" disabled={!image && !failed} onClick={send}><Send aria-hidden="true" />{id ? 'Kirim ke teman' : 'Send to a friend'}</button>}
          <button type="button" className={native ? 'share-whatsapp' : 'share-whatsapp lead'} onClick={whatsapp}><MessageCircle aria-hidden="true" />WhatsApp</button>
          <div className="share-pair">
            {image ? <a download={image.file.name} href={image.url}><Download aria-hidden="true" />{id ? 'Simpan gambar' : 'Save image'}</a>
              : <span className="share-wait"><Download aria-hidden="true" />{id ? 'Simpan gambar' : 'Save image'}</span>}
            <button type="button" className="secondary" onClick={copy}><Copy aria-hidden="true" />{copied ? (id ? 'Tersalin!' : 'Copied!') : id ? 'Salin pesan' : 'Copy message'}</button>
          </div>
          <textarea ref={field} readOnly value={text} aria-label={id ? 'Pesan tantangan' : 'Challenge message'} onFocus={event=>event.target.select()} />
          <small role="status">{manual && !copied ? (id ? 'Pesannya udah dipilih. Tinggal salin.' : 'The message is selected. Copy it from there.') : ''}</small>
        </div>
      </div>
    </section>
  </div>;
}
