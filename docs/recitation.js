'use strict';
// A complete session is assembled as one ordinary WAV media resource.
// No timers or speech-synthesis callbacks are needed for the actual sound.
const Recitation = (() => {
  function clipKeys(card, mode) {
    const n='n'+card.pos, c='c'+card.code;
    return mode==='card' ? [c,n] : [n,c];
  }
  function validateBank(index, bytes) {
    if (index.sampleRate!==16000 || bytes.byteLength!==index.bytes ||
        Object.values(index.clips).length!==104) throw new Error('Incomplete voice bank');
    for(const clip of Object.values(index.clips))
      if(!Number.isInteger(clip.offset)||!Number.isInteger(clip.length)||
         clip.offset<0||clip.length<=0||clip.offset%2||clip.length%2||
         clip.offset+clip.length>bytes.byteLength) throw new Error('Invalid phrase range');
    return {sampleRate:index.sampleRate,clips:index.clips,bytes:new Uint8Array(bytes)};
  }
  async function loadBank(language='en') {
    const base=language==='fr'?'voice-bank-fr':'voice-bank';
    const [meta, pcm]=await Promise.all([fetch(base+'.json?v=natural3'),fetch(base+'.pcm?v=natural3')]);
    if(!meta.ok||!pcm.ok) throw new Error('Could not load voice bank');
    return validateBank(await meta.json(),await pcm.arrayBuffer());
  }
  function wavHeader(bytes, sampleRate) {
    const buffer=new ArrayBuffer(44), view=new DataView(buffer);
    const put=(offset,s)=>[...s].forEach((c,i)=>view.setUint8(offset+i,c.charCodeAt(0)));
    put(0,'RIFF');view.setUint32(4,36+bytes,true);put(8,'WAVE');put(12,'fmt ');
    view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);
    view.setUint32(24,sampleRate,true);view.setUint32(28,sampleRate*2,true);
    view.setUint16(32,2,true);view.setUint16(34,16,true);put(36,'data');
    view.setUint32(40,bytes,true);return buffer;
  }
  function buildTrack(bank,cards,mode,{pause=2,rate=1}={}) {
    if(!cards.length||!['position','card'].includes(mode))throw new Error('Empty recitation');
    rate=Math.max(.75,Math.min(1.5,Number(rate)||1));
    pause=Math.max(0,Math.min(12,Number(pause)||0));
    const chunks=[], cues=[], sampleRate=bank.sampleRate, frameBytes=sampleRate*2;
    let total=0;
    const append=chunk=>{chunks.push(chunk);total+=chunk.byteLength};
    const silence=seconds=>new Uint8Array(Math.round(seconds*sampleRate)*2);
    const recallGap=silence(pause*rate), afterAnswer=silence(1.0*rate);
    const phrase=key=>{
      const c=bank.clips[key];if(!c)throw new Error('Missing phrase '+key);
      return bank.bytes.subarray(c.offset,c.offset+c.length);
    };
    append(silence(.12*rate));
    for(const card of cards) {
      const keys=clipKeys(card,mode), start=total/frameBytes;
      append(phrase(keys[0])); append(recallGap);
      const reveal=total/frameBytes;
      append(phrase(keys[1])); append(afterAnswer);
      cues.push({start,reveal,end:total/frameBytes,keys,pos:card.pos});
    }
    const blob=new Blob([wavHeader(total,sampleRate),...chunks],{type:'audio/wav'});
    return {blob,cues,duration:total/frameBytes,rate};
  }
  function cueAt(cues,seconds){
    let lo=0,hi=cues.length-1;
    while(lo<hi){const mid=Math.ceil((lo+hi)/2);if(cues[mid].start<=seconds)lo=mid;else hi=mid-1;}
    return {index:lo,revealed:seconds>=cues[lo].reveal};
  }
  return {clipKeys,loadBank,validateBank,wavHeader,buildTrack,cueAt};
})();
