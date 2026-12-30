import database from './indonesia.json';
import models from './landmarks.json';
import props from './props.json';
import { locations } from './locations';
import type { Point } from './model';

export interface Footprint {
  way: number;
  ring: number[];
  roof: number[];
  meters?: number;
  levels?: number;
}

export interface Area {
  label: string;
  lat: number;
  lon: number;
  radius: number;
  kind: string;
  model: string | null;
  feature?: number;
  buildings: Footprint[];
  streets: {way: number; kind: string; path: number[]}[];
}

type Geometry = {v:string; i:string; m:string};
interface PackedMesh extends Geometry {
  source?:string; palette:(string|number)[][]; mini?:Geometry; detail?:Geometry;
}
type Mesh = {
  vertices:Point[]; triangles:Uint16Array; materials:Uint8Array;
  colors:number[]; lights:number[]; center:Point; width:number; height:number;
};
export interface Painter {
  polygon:(p:Point[],color:number,shade?:number,light?:number)=>void;
}

const places:Record<string,Area> = database.places;
const catalog:Record<string,PackedMesh> = {...models,...props};
const cache=new Map<string,Mesh>();
export const monas = places.monas;
export const areaFor = (name:string) => places[locations[name]];
export const sourceFor = (area:Area) => area.model && catalog[area.model]?.source;
export const osmSource = (place:Area) => 'https://www.openstreetmap.org/' + (place.feature ?
  'way/' + place.feature : '#map=17/'+place.lat+'/'+place.lon);
export const mapSnapshot = database.snapshots.join(', ');

function bytes(str:string) {
  return Uint8Array.from(atob(str),ch=>ch.charCodeAt(0));
}

// The editor preserves centimetres and the source axes (east, up, south).
// Decode once per visited GLB, independent of rendering backend.
function decode(name:string,mini:boolean):Mesh {
  const key = mini ? name+'-mini' : name;
  const cached=cache.get(key);
  if(cached) return cached;
  const source=catalog[name];
  const input=mini ? source.mini ?? source : source.detail ?? source;
  const xyz=new Int16Array(bytes(input.v).buffer);
  const vertices: Point[]=[];
  const lower:Point=[Infinity,Infinity,Infinity], upper:Point=[-Infinity,-Infinity,-Infinity];
  for(let i=0;i<xyz.length;i+=3) {
    const v:Point=[xyz[i]/100,xyz[i+1]/100,xyz[i+2]/100];
    vertices.push(v);
    for(let n=0;n<3;n++){lower[n]=Math.min(lower[n],v[n]);upper[n]=Math.max(upper[n],v[n]);}
  }
  const center:Point=[(lower[0]+upper[0])/2,lower[1],(lower[2]+upper[2])/2];
  const width=Math.max(upper[0]-lower[0],upper[2]-lower[2]);
  const height=upper[1]-lower[1];
  const triangles=new Uint16Array(bytes(input.i).buffer);
  const materials=bytes(input.m);
  const colors=source.palette.map(([name,color])=>{
    const n=String(name);
    if(n.includes('glass'))return n.includes('dark')?0x2d6284:n.includes('shop')||n.includes('window')||n.includes('old')?0xffe09a:0x4bb6cc;
    if(n==='gold')return 0xffbd25;
    if(n==='green')return 0x119570;
    if(n==='terracotta')return 0xc84d36;
    if(n==='marble')return 0xf6e7cd;
    if(n==='white')return 0xfff6e3;
    if(n==='pale_blue')return 0x78b9dc;
    return Number(color);
  });
  const lights=source.palette.map(([n])=>{
    const s=String(n);
    if(/gold|lamp|bulb|sign|neon|light_panel|banner|menu|amber|brass/.test(s))return .95;
    if(/shop_glass|window_glass|old_glass|stained_glass|pump_face/.test(s))return .78;
    if(s.includes('glass'))return .58;
    return 0;
  });
  const mesh={vertices,triangles,materials,colors,lights,center,width,height};
  cache.set(key,mesh);
  return mesh;
}

export function drawLandmark(p:Painter,key:string,base:number,scale?:number,rise=1,detail=false) {
  const m=decode(key,scale===undefined&&!detail);
  const ratio=scale ?? Math.min((key==='monumen-nasional'?1.13:1.4)/m.width, 2.95/m.height);
  const origin:Point=scale?[0,0,0]:m.center;
  const sy=ratio*(scale?1:Math.min(2.4,Math.max(1,.48/(m.height*ratio)))*rise);
  const v=m.vertices.map(([x,y,z]):Point=>[(x-origin[0])*ratio,base+(y-origin[1])*sy,(z-origin[2])*ratio]);
  paintMesh(p,m,v);
  return base+m.height*sy;
}

export function drawProp(p:Painter, name:string, x:number,y:number,z:number, span:number, yaw=0,rise=1, detail=false, broad=1) {
  const m=decode(name,!detail);
  const s=span/m.width, c=Math.cos(yaw)*s, d=Math.sin(yaw)*s;
  const vertices=m.vertices.map(([u,v,w]):Point=>{
    const east=(u-m.center[0])*broad, south=w-m.center[2];
    return [x+c*east+d*south,y+(v-m.center[1])*s*rise,z+c*south-d*east];
  });
  paintMesh(p,m,vertices);
  return y+m.height*s*rise;
}

function paintMesh(p:Painter,m:Mesh,v:Point[]) {
  for(let i=0;i<m.triangles.length;i+=3){
    const a=v[m.triangles[i]],b=v[m.triangles[i+1]],c=v[m.triangles[i+2]];
    const x=b[0]-a[0],y=b[1]-a[1],z=b[2]-a[2];
    const u=c[0]-a[0],w=c[1]-a[1],t=c[2]-a[2];
    const nx=y*t-z*w,ny=z*u-x*t,nz=x*w-y*u;
    const size=Math.sqrt(nx*nx+ny*ny+nz*nz);
    if(size<.00000001)continue;
    const shade=.83+.30*(-nx*.50+ny*.81+nz*.33)/size;
    const material=m.materials[i/3];
    const glow=m.lights[material];
    p.polygon([a,b,c],m.colors[material],shade,glow);
  }
}

export function metrics(b:Footprint) {
  let west=Infinity,north=Infinity,east=-Infinity,south=-Infinity;
  for(let i=0;i<b.ring.length;i+=2){
    west=Math.min(west,b.ring[i]);east=Math.max(east,b.ring[i]);
    north=Math.min(north,b.ring[i+1]);south=Math.max(south,b.ring[i+1]);
  }
  return {x:(east+west)/2,z:(north+south)/2,width:east-west,depth:south-north};
}

export function measuredHeight(b:Footprint) {
  return b.meters ?? (b.levels ? b.levels*3.2 : undefined);
}

export function drawFootprint(p:Painter, b:Footprint, scale:number, height:number, wall:number,
  roof:number, base:number, detail:number, cx=0,cz=0, pitched=false) {
  const top=base+height;
  const outline:Point[]=[];
  for(let i=0;i<b.ring.length;i+=2) outline.push([(b.ring[i]-cx)*scale,top,(b.ring[i+1]-cz)*scale]);
  const n=outline.length;
  const peaked=pitched && n===4;
  const apex:Point=[0,top+Math.min(.25,height*.56),0];
  if(peaked) for(const a of outline) {apex[0]+=a[0]/n;apex[2]+=a[2]/n;}
  for(let i=0;i<n;i++){
    const a=outline[i],c=outline[(i+1)%n];
    const dx=c[0]-a[0],dz=c[2]-a[2];
    const d=Math.hypot(dx,dz);
    if(d<.0001)continue;
    const ox=dz/d,oz=-dx/d;
    const shade=.83+.18*(-ox*.85+oz*.5);
    const point=(along:number,y:number,pad=0):Point=>[a[0]+along*dx+ox*pad,y,a[2]+along*dz+oz*pad];
    p.polygon([point(0,base),point(1,base),c,a],wall,shade);
    if(peaked)p.polygon([a,c,apex],roof,shade+.18);
    if(!detail || d<.067) continue;
    const rows=Math.min(detail,Math.max(1,Math.round(height/.17)));
    const count=Math.min(detail>1?7:3, Math.max(1,Math.floor(d/.13)));
    for(let j=0;j<rows;j++) {
      const sill=base+(j+.31)*height/rows,lintel=base+(j+.79)*height/rows;
      for(let k=0;k<count;k++){
        const start=(k+.12)/count,end=(k+.88)/count;
        const lit=(i*3+j*5+k+b.way)%7<3;
        p.polygon([point(start,sill,.002),point(end,sill,.002),point(end,lintel,.002),point(start,lintel,.002)],
          lit ? 0xffdd87 : 0x23657a,shade,lit?.86:.1);
      }
    }
  }
  if(!peaked) for(let i=0;i<b.roof.length;i+=3)
    p.polygon([outline[b.roof[i]],outline[b.roof[i+1]],outline[b.roof[i+2]]],roof,1.1);
}
