import type { District, Point } from './model';

export type Camera = { yaw:number; tilt:number; zoom:number; focus:number; time:number; night:boolean; selected:number };
export type View = { sin:number; cos:number; low:number; high:number; cx:number; cy:number; scale:number; w:number; h:number };
export interface Renderer { draw: (camera:Camera, view:View) => void; pick: (x:number,y:number) => number; dispose:()=>void; }

export function project([x,y,z]:Point, v:View):Point {
  const forward=x*v.sin+z*v.cos;
  return [
    (x*v.cos-z*v.sin-v.cx)*v.scale+v.w/2,
    (forward*v.low-y*v.high+v.cy)*v.scale+v.h/2,
    forward*v.high+y*v.low
  ];
}

export function frame(scene:District,c:Camera,w:number,h:number): View {
  const sin=Math.sin(c.yaw),cos=Math.cos(c.yaw),low=Math.sin(c.tilt),high=Math.cos(c.tilt);
  const edge=scene.pedestal?.08:.96;
  const ground=(scene.side+edge)*(Math.abs(sin)+Math.abs(cos));
  let bottom=ground*.5*low+(scene.pedestal?.14:.62)*high;
  let top=Math.max(ground*.5*low+.12,(scene.center ? scene.highest+.14 : 2.25)*high,...scene.plots.map(p =>
    p.height*high-(p.x*sin+p.z*cos)*low+.74*low));
  // Imported roofs reach over plot edges. Fit against the visible silhouette
  // of the reference scene, including the near edge when the plinth turns.
  if(scene.center){
    top=0; bottom=0;
    for(const face of scene.faces)for(const [x,y,z] of face.vertices){
      const up=y*high-(x*sin+z*cos)*low;
      if(up>top)top=up;
      if(-up>bottom)bottom=-up;
    }
  }
  const scale=Math.min(w/(ground+(scene.pedestal?.34:1.3)),h/(top+bottom+(scene.pedestal?.3:.9)))*c.zoom;
  const aim=scene.center ? {x:scene.center[0],z:scene.center[2],height:scene.center[1]*2} : scene.plots[c.selected-1];
  const focus=aim ? c.focus : 0;
  const cx=aim ? (aim.x*cos-aim.z*sin)*focus : 0;
  const cy=(top-bottom)*.5*(1-focus)+(aim ? (aim.height*.5*high-(aim.x*sin+aim.z*cos)*low)*focus : 0);
  return {sin,cos,low,high,cx,cy,scale,w,h};
}

const vertex = `
attribute vec3 position;
attribute vec4 paint;
attribute vec3 property;
uniform vec4 rot;
uniform vec4 frame;
uniform vec4 scene;
uniform float pick;
varying mediump vec3 tint;
varying mediump vec3 sunlight;
varying mediump float strength;
void main() {
  vec3 p = position;
  float elapsed = scene.x - property.y;
  if (property.y >= 0.) {
    float t = clamp(elapsed / .54,0.,1.)-1.;
    p.y = .015 + (p.y-.015)*(1.+2.35*t*t*t+1.35*t*t);
  }
  if (abs(property.z) > .5) {
    float a = abs(property.z);
    float s = sign(property.z);
    float ph = fract(a);
    float rlen = scene.y + .14;
    float wlen = scene.y + 2.2;
    if (a < 2.) p.x += s * (mod(scene.x * 1.15 + ph * rlen, rlen) - rlen * .5);
    else if (a < 3.) p.z -= s * (mod(scene.x * .32 + ph * wlen, wlen) - wlen * .5);
    else if (a < 4.) p.z += s * (mod(scene.x * 1.05 + ph * rlen, rlen) - rlen * .5);
    else p.x += s * (mod(scene.x * .28 + ph * wlen, wlen) - wlen * .5);
  }
  float extent = scene.y + (scene.y < 2. ? 1.4 : 4.);
  sunlight=vec3((p.xz+vec2(.54,-.34)*p.y)/extent+.5,(p.y+.72)/9.);
  strength=(1.-paint.a)*mix(.34,.19,scene.z)*clamp(scene.x*2.,.08,1.);
  if(pick>1.5){
    gl_Position=vec4(sunlight.xy*2.-1.,1.-2.*sunlight.z,1.);
    if(abs(property.z)>.5)gl_Position.x=3.;
    tint=vec3(sunlight.z);
    return;
  }
  float forward = dot(p.xz,rot.xy);
  vec2 screen = vec2(dot(p.xz,vec2(rot.y,-rot.x)),p.y*rot.w-forward*rot.z);
  float depth = forward*rot.w + p.y*rot.z;
  gl_Position=vec4((screen-frame.xy)*frame.zw,-depth*.035,1.);
  float night=scene.z;
  vec3 dark=paint.rgb*vec3(.33,.44,.68)+vec3(.016,.015,.038);
  tint=mix(paint.rgb,mix(dark,paint.rgb*1.32,paint.a),night);
  if (scene.w > 0. && abs(property.x-scene.w)<.5) {
    tint=mix(tint,vec3(1.,.86,.3),.13);
    tint+=vec3(.08,.065,.037);
  }
  if (property.y>=0. && elapsed>0. && elapsed<.75)
    tint+=vec3(.25,.18,.07)*sin(elapsed*4.18879);
  if (pick>.5) { tint=vec3(property.x/255.,0.,0.);strength=0.; }
}`;
const fragment = `
precision mediump float;
varying mediump vec3 tint;
varying mediump vec3 sunlight;
varying mediump float strength;
uniform sampler2D shadow;
uniform float stepSize;
float hit(vec2 offset){
  float sampleZ=texture2D(shadow,sunlight.xy+offset*stepSize).r;
  return smoothstep(.0045,.010,sampleZ-sunlight.z);
}
void main() {
  if(strength<.0001||stepSize<.00001){ gl_FragColor=vec4(tint,1.);return; }
  float shade=.25*(hit(vec2(-.74,-.74))+hit(vec2(.74,.74))+
    hit(vec2(-.74,.74))+hit(vec2(.74,-.74)));
  gl_FragColor=vec4(tint*(1.-strength*shade*vec3(1.15,.98,.64)),1.);
}`;

function gpu(canvas:HTMLCanvasElement,gl:WebGLRenderingContext, scene:District):Renderer {
  const program=gl.createProgram()!;
  function attach(type:number, source:string) {
    const shader=gl.createShader(type)!;
    gl.shaderSource(shader,source);
    gl.compileShader(shader);
    gl.attachShader(program,shader);
    gl.deleteShader(shader);
  }
  attach(gl.VERTEX_SHADER,vertex); attach(gl.FRAGMENT_SHADER,fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw new Error('Graphics context unavailable');
  gl.useProgram(program);
  const size=scene.faces.reduce((n,face)=>n+(face.vertices.length-2)*3,0);
  const data=new Float32Array(size*10);
  let index=0;
  for(const {vertices:v,color,light,lot,start,moving} of scene.faces) {
    const red=(color>>16)/255, green=(color>>8&255)/255, blue=(color&255)/255;
    for(let i=2;i<v.length;i++) for(const p of [v[0],v[i-1],v[i]]) {
      data[index++]=p[0]; data[index++]=p[1]; data[index++]=p[2];
      data[index++]=red; data[index++]=green; data[index++]=blue; data[index++]=light;
      data[index++]=lot; data[index++]=start; data[index++]=moving;
    }
  }
  const buffer=gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
  gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
  const attr=(name:string,n:number,at:number)=>{
    const id=gl.getAttribLocation(program,name);
    gl.enableVertexAttribArray(id);
    gl.vertexAttribPointer(id,n,gl.FLOAT,false,40,at*4);
  };
  attr('position',3,0); attr('paint',4,3); attr('property',3,7);
  gl.enable(gl.DEPTH_TEST); gl.disable(gl.DITHER);
  gl.depthFunc(gl.LEQUAL);
  const [rot,cam,world,mode]=['rot','frame','scene','pick'].map(name=>gl.getUniformLocation(program,name));
  const paint=(pick:boolean)=>{
    gl.uniform1f(mode,Number(pick));
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES,0,size);
  };
  // Bake the static skyline into a light-space depth map once per district.
  // Moving vehicles do not cast a stale shadow. Picking bypasses the tint.
  const shadow=gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D,shadow);
  const dim=Math.min(1024,gl.getParameter(gl.MAX_TEXTURE_SIZE),gl.getParameter(gl.MAX_RENDERBUFFER_SIZE));
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,dim,dim,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
  for(const param of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])
    gl.texParameteri(gl.TEXTURE_2D,param,gl.NEAREST);
  for(const param of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])
    gl.texParameteri(gl.TEXTURE_2D,param,gl.CLAMP_TO_EDGE);
  const depth=gl.createRenderbuffer(),target=gl.createFramebuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER,depth);
  gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT16,dim,dim);
  gl.bindFramebuffer(gl.FRAMEBUFFER,target);
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,shadow,0);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,depth);
  const shadowOK=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE;
  const sampler=gl.getUniformLocation(program,'shadow');
  if(shadowOK){
    const empty=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,empty);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));
    gl.viewport(0,0,dim,dim);
    gl.uniform4f(world,3,scene.side,0,0);
    gl.uniform1f(mode,2);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES,0,size);
    gl.deleteTexture(empty);
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  gl.bindRenderbuffer(gl.RENDERBUFFER,null);
  gl.deleteFramebuffer(target);
  gl.deleteRenderbuffer(depth);
  gl.bindTexture(gl.TEXTURE_2D,shadow);
  gl.uniform1i(sampler,0);
  gl.uniform1f(gl.getUniformLocation(program,'stepSize'),shadowOK?1/dim:0);
  return {
    draw(c,v) {
      gl.viewport(0,0,v.w,v.h);
      gl.uniform4f(rot,v.sin,v.cos,v.low,v.high);
      gl.uniform4f(cam,v.cx,v.cy,2*v.scale/v.w,2*v.scale/v.h);
      gl.uniform4f(world,c.time,scene.side,+c.night,c.selected);
      paint(false);
    },
    pick(x,y) {
      paint(true);
      const pixel=new Uint8Array(4);
      gl.readPixels(Math.floor(x),canvas.height-1-Math.floor(y),1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
      paint(false);
      return pixel[0];
    },
    dispose() {
      gl.deleteBuffer(buffer); gl.deleteProgram(program); gl.deleteTexture(shadow);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  };
}


// Some embedded browsers disable WebGL. Rasterize the same triangles with a
// small depth buffer there so selection and occlusion keep working offline.
function software(canvas:HTMLCanvasElement,scene:District):Renderer {
  const ctx=canvas.getContext('2d')!;
  let pixels:ImageData;
  let depth:Float32Array;
  let owners:Uint8Array;
  let colors:Uint32Array;
  const little=new Uint8Array(new Uint32Array([1]).buffer)[0]===1;
  function triangle(a:Point,b:Point,c:Point,color:number,owner:number,w:number,h:number){
    const minX=Math.max(0,Math.ceil(Math.min(a[0],b[0],c[0]))),maxX=Math.min(w-1,Math.floor(Math.max(a[0],b[0],c[0])));
    const minY=Math.max(0,Math.ceil(Math.min(a[1],b[1],c[1]))),maxY=Math.min(h-1,Math.floor(Math.max(a[1],b[1],c[1])));
    const dx=b[0]-a[0],dy=b[1]-a[1],ex=c[0]-a[0],ey=c[1]-a[1],det=dx*ey-dy*ex;
    if(Math.abs(det)<.00001) return;
    for(let y=minY;y<=maxY;y++) for(let x=minX;x<=maxX;x++){
      const u=((x-a[0])*ey-(y-a[1])*ex)/det;
      if(u<0 || u>1) continue;
      const v=(dx*(y-a[1])-dy*(x-a[0]))/det;
      if(v<0 || u+v>1) continue;
      const z=a[2]+u*(b[2]-a[2])+v*(c[2]-a[2]);
      const at=y*w+x;
      if(z<depth[at]) continue;
      owners[at]=owner; depth[at]=z; colors[at]=color;
    }
  }
  return {
    draw(c,v) {
      const {w,h}=v;
      if(!pixels || pixels.width!==w || pixels.height!==h) {
        pixels=ctx.createImageData(w,h);
        depth=new Float32Array(w*h);
        owners=new Uint8Array(w*h);
        colors=new Uint32Array(pixels.data.buffer);
      }
      depth.fill(-Infinity); owners.fill(0); colors.fill(0);
      for(const f of scene.faces) {
        const t=Math.max(0,Math.min(1,(c.time-f.start)/.54))-1;
        const lift=f.start<0 ? 1 : 1+2.35*t*t*t+1.35*t*t;
        let mx=0,mz=0;
        const a=Math.abs(f.moving);
        if(a>.5) {
          const s=Math.sign(f.moving), ph=a-Math.floor(a);
          const rlen=scene.side+.14, wlen=scene.side+2.2;
          const wrap=(v:number,l:number)=>((v%l)+l)%l - l*.5;
          if(a<2) mx=s*wrap(c.time*1.15+ph*rlen,rlen);
          else if(a<3) mz=-s*wrap(c.time*.32+ph*wlen,wlen);
          else if(a<4) mz=s*wrap(c.time*1.05+ph*rlen,rlen);
          else mx=s*wrap(c.time*.28+ph*wlen,wlen);
        }
        const points=f.vertices.map(([x,y,z])=>project([x+mx,.015+(y-.015)*lift,z+mz],v));
        const ch=(n:number,m:number)=>Math.min(255,Math.round(((f.color>>n)&255)*(c.night ? m+(1.32-m)*f.light : 1)+(c.selected && f.lot===c.selected ? 19 : 0)));
        const r=ch(16,.34),g=ch(8,.46),b=ch(0,.73);
        const color=little ? r+(g<<8)+(b<<16)+0xff000000 : (r<<24)+(g<<16)+(b<<8)+255;
        for(let i=2;i<points.length;i++) triangle(points[0],points[i-1],points[i],color,f.lot,w,h);
      }
      ctx.putImageData(pixels,0,0);
    },
    pick(x,y) { return owners[Math.floor(y)*canvas.width+Math.floor(x)] || 0; },
    dispose() { /* The canvas owns the software buffers. */ },
  };
}

export function renderDistrict(scene:District,forceSoftware=false) {
  let canvas=document.createElement('canvas');
  if(!forceSoftware) {
    try {
      const gl=canvas.getContext('webgl',{antialias:true,alpha:true,powerPreference:'low-power'});
      if(gl) return { canvas, renderer:gpu(canvas,gl,scene), hardware:true };
    } catch { canvas=document.createElement('canvas'); }
  }
  return {canvas,renderer:software(canvas,scene),hardware:false};
}
