import type { Page } from '@playwright/test';
import { writeFileSync } from 'node:fs';

// An optional copy of the in-game master bus. This never requests or records
// microphone input, and is excluded from the runtime build.
export function recordMix() {
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function(this: AudioNode, ...args: unknown[]) {
    if (args[0] instanceof AudioDestinationNode) {
      const capture = (this.context as AudioContext).createMediaStreamDestination();
      Reflect.apply(connect, this, [capture]);
      const rec = new MediaRecorder(capture.stream);
      const chunks: Blob[] = [];
      rec.ondataavailable = event => chunks.push(event.data);
      Object.assign(window, { finishRecording: () => new Promise<string>(resolve => {
        rec.onstop = () => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(',')[1]);
          reader.readAsDataURL(new Blob(chunks));
        };
        rec.stop();
      }) });
      Object.assign(window, { recordingAt: Date.now(), recordingClock: this.context });
      rec.start();
    }
    return Reflect.apply(connect, this, args);
  } as typeof connect;
}

// Timecode in the letterbox, outside the game. The release exporter reads
// it from the video to align frames with AudioContext time even on a slow GPU.
export function clockStrip() {
  const w=window as unknown as {recordingClock?:AudioContext};
  const bar=document.createElement('canvas');
  bar.width=256;bar.height=16;
  bar.style.cssText='position:fixed;top:0;left:0;z-index:99999;pointer-events:none';
  const ctx=bar.getContext('2d')!;
  document.body.append(bar);
  function paint(){
    ctx.fillStyle='black';ctx.fillRect(0,0,256,16);
    if(w.recordingClock) {
      const stamp=Math.round(w.recordingClock.currentTime*100) | 0x8001;
      ctx.fillStyle='white';
      for(let i=0;i<16;i++)if(stamp&(1<<i))ctx.fillRect(i*16,0,16,16);
    }
    requestAnimationFrame(paint);
  }
  paint();
}

export async function saveMix(page:Page,path:string) {
  const {start,base64}=await page.evaluate(async()=>{
    const source=window as unknown as { recordingAt:number; finishRecording:()=>Promise<string> };
    return { start:source.recordingAt,base64:await source.finishRecording() };
  });
  writeFileSync(path,Buffer.from(base64,'base64'));
  return start;
}
