import { gameTitle } from '../game/deal';
import type { GameState } from '../game/types';
import { collection, icons } from './collection';
import { buildDistrict, type District } from './model';
import { project, renderDistrict, type Camera, type View } from './render';

/** The city as a tabletop model. Loose wakes and boats need a sea around them. */
export function diorama(scene:District):District {
  return {...scene,faces:scene.faces.filter(face=>Math.abs(face.moving)<1.5 &&
    !face.vertices.every(([,y])=>y===-.56))};
}

export function districtFor(state:Pick<GameState,'city'>,fresh=new Set<string>()):District {
  const lots=state.city ?? [];
  return diorama(buildDistrict(lots,fresh,icons[collection(lots).equipped]));
}

/** Keep tall towers behind low roofs, so a flat picture shows as many assets as possible. */
function clearestYaw(scene:District) {
  let best=.72, least=Infinity;
  for(let turn=0;turn<4;turn++){
    const yaw=.72+turn*Math.PI/2;
    const hidden=scene.plots.reduce((sum,p)=>sum+(p.height-.5)*(p.x*Math.sin(yaw)+p.z*Math.cos(yaw)),0);
    if(hidden<least-.001){least=hidden;best=yaw;}
  }
  return best;
}

/** Fit the real silhouette, not the bounding cube. */
function tightView(scene:District,yaw:number,tilt:number,w:number,h:number):View {
  const flat:View={sin:Math.sin(yaw),cos:Math.cos(yaw),low:Math.sin(tilt),high:Math.cos(tilt),cx:0,cy:0,scale:1,w:0,h:0};
  let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
  for(const face of scene.faces) if(!face.moving) for(const vertex of face.vertices){
    const [x,y]=project(vertex,flat);
    left=Math.min(left,x); right=Math.max(right,x);
    top=Math.min(top,y); bottom=Math.max(bottom,y);
  }
  return {...flat,w,h,cx:(left+right)/2,cy:-(top+bottom)/2,
    scale:Math.min(w*.965/(right-left),h*.965/(bottom-top))};
}

/** A finished, transparent picture of the player's city. Nothing stays on the GPU. */
export async function citySnapshot(state:GameState,opts:{width:number;height:number;night?:boolean}):Promise<HTMLCanvasElement> {
  // Let the dialog paint before the geometry work starts.
  await new Promise(resolve=>setTimeout(resolve,0));
  const scene=districtFor(state);
  const result=document.createElement('canvas');
  result.width=opts.width; result.height=opts.height;
  const pen=result.getContext('2d')!;
  pen.imageSmoothingQuality='high';
  const night=opts.night ?? gameTitle.includes('Capitalist');
  const shoot=(software:boolean)=>{
    const {canvas,renderer,hardware}=renderDistrict(scene,software);
    try {
      const density=hardware ? Math.min(2,2560/Math.max(opts.width,opts.height)) : 1;
      canvas.width=Math.round(opts.width*density); canvas.height=Math.round(opts.height*density);
      const camera:Camera={yaw:clearestYaw(scene),tilt:.46,zoom:1,focus:0,time:3,night,selected:0};
      renderer.draw(camera,tightView(scene,camera.yaw,camera.tilt,canvas.width,canvas.height));
      const gl=hardware ? canvas.getContext('webgl') : null;
      if(gl?.isContextLost()) return false;
      pen.drawImage(canvas,0,0,opts.width,opts.height);
      if(night){
        // Small screens and photo feeds swallow the darkest streets.
        pen.globalCompositeOperation='lighter'; pen.globalAlpha=.5;
        pen.drawImage(canvas,0,0,opts.width,opts.height);
        pen.globalCompositeOperation='source-over'; pen.globalAlpha=1;
      }
      return true;
    } finally {
      renderer.dispose();
      canvas.width=canvas.height=1;
    }
  };
  if(!shoot(false)) shoot(true);
  return result;
}
