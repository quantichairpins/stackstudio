// Build the French phrase bank offline using espeak-ng@1.0.2 (GPL TTS engine,
// not included in or needed by the deployed site). Only rendered PCM is bundled.
// Usage: npm install --no-save espeak-ng@1.0.2; node scripts/build-french-voice-bank.mjs
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
const { default: ESpeakNg } = await import(process.env.ESPEAK_MODULE ? pathToFileURL(process.env.ESPEAK_MODULE).href : 'espeak-ng');
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ones=['zéro','un','deux','trois','quatre','cinq','six','sept','huit','neuf','dix','onze','douze','treize','quatorze','quinze','seize','dix-sept','dix-huit','dix-neuf'];
const tens={2:'vingt',3:'trente',4:'quarante',5:'cinquante'};
function number(n){if(n<20)return ones[n];const unit=n%10;return tens[Math.floor(n/10)]+(unit===1?' et un':unit?'-'+ones[unit]:'');}
const ranks={A:'as',...Object.fromEntries(Array.from({length:9},(_,i)=>[String(i+2),number(i+2)])),J:'valet',Q:'dame',K:'roi'};
const suits={S:'pique',H:'cœur',C:'trèfle',D:'carreau'};
const phrases=Object.fromEntries(Array.from({length:52},(_,i)=>['n'+(i+1),number(i+1)]));
for(const [rank,rankName] of Object.entries(ranks))for(const [suit,suitName] of Object.entries(suits))phrases['c'+rank+suit]=rankName+' de '+suitName;
const clips={},chunks=[];let offset=0;
for(const [key,words] of Object.entries(phrases)){
  // Card ranks are standalone names: keep the final consonants of six,
  // huit and dix before "de", rather than applying numeral sandhi.
  const spoken=key.startsWith('c')?words.replace(/^(six|huit|dix) de /,(_,rank)=>({six:'sisse',huit:'huitte',dix:'disse'}[rank])+' de '):words;
  const engine=await ESpeakNg({arguments:['-v','fr','-s','150','-w','/out.wav',spoken],printErr:s=>{if(s)console.error(s)}});
  const wav=engine.FS.readFile('/out.wav');
  const ff=spawnSync('ffmpeg',['-nostdin','-hide_banner','-loglevel','error','-i','pipe:0','-ar','16000','-ac','1','-f','s16le','pipe:1'],{input:wav,maxBuffer:4<<20});
  if(ff.status!==0)throw Error('Could not render '+key+': '+ff.stderr);
  const raw=ff.stdout, n=raw.length/2;let first=n,last=-1;
  for(let i=0;i<n;i++)if(Math.abs(raw.readInt16LE(i*2))>200){first=Math.min(first,i);last=i}
  if(last<0)throw Error('Silent phrase: '+key);
  const start=Math.max(0,first-960),end=Math.min(n,last+1601),pcm=Buffer.from(raw.subarray(start*2,end*2));
  let peak=0;for(let i=0;i<pcm.length/2;i++)peak=Math.max(peak,Math.abs(pcm.readInt16LE(i*2)));
  const gain=Math.min(2.2,23000/peak),fade=Math.min(100,pcm.length/4);
  for(let i=0;i<pcm.length/2;i++){
    const edge=Math.max(0,Math.min(1,i/fade,(pcm.length/2-1-i)/fade));
    pcm.writeInt16LE(Math.round(pcm.readInt16LE(i*2)*gain*edge),i*2);
  }
  clips[key]={offset,length:pcm.length};chunks.push(pcm);offset+=pcm.length;
  if(chunks.length%26===0)console.log(chunks.length+' of 104 phrases rendered');
}
fs.writeFileSync(path.join(root,'docs/voice-bank-fr.pcm'),Buffer.concat(chunks));
fs.writeFileSync(path.join(root,'docs/voice-bank-fr.json'),JSON.stringify({sampleRate:16000,bytes:offset,clips,phrases})+'\n');
console.log('French voice bank: '+Object.keys(clips).length+' phrases, '+offset+' bytes');
