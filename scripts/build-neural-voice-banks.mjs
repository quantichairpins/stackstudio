// Offline build-time speech generation using the Kokoro-82M v1.0 neural model.
// The hosted app only contains the generated PCM banks (no model or dependencies).
//
// Setup in a temporary directory:
//   npm install kokoro-js@1.2.1 espeak-ng@1.0.2
//   Download tokenizer.json and onnx/model_quantized.onnx from
//   https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX
//   into $TTS_WORK/model (the npm package includes the two voice profiles).
// Run: TTS_WORK=/path/to/work node scripts/build-neural-voice-banks.mjs
// Optional parallel rendering: launch PART=0..PARTS-1 (same TTS_WORK),
// then run with ASSEMBLE=1 to produce the bank files.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const work=path.resolve(process.env.TTS_WORK || '.');
const require=createRequire(path.join(work,'package.json'));
const dir=path.join(work,'phrases');fs.mkdirSync(dir,{recursive:true});
const frNumbers=['zéro','un','deux','trois','quatre','cinq','six','sept','huit','neuf','dix','onze','douze','treize','quatorze','quinze','seize','dix-sept','dix-huit','dix-neuf'];
const enNumbers=['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve','thirteen','fourteen','fifteen','sixteen','seventeen','eighteen','nineteen'];
const tens={en:{2:'twenty',3:'thirty',4:'forty',5:'fifty'},fr:{2:'vingt',3:'trente',4:'quarante',5:'cinquante'}};
function number(n,lang){const ones=lang==='fr'?frNumbers:enNumbers;if(n<20)return ones[n];const rest=n%10;return tens[lang][Math.floor(n/10)]+(rest===0?'':lang==='fr'?(rest===1?' et un':'-'+ones[rest]):' '+ones[rest]);}
const workItems=[];
for(const lang of ['fr','en']){
  const ranks={A:lang==='fr'?'as':'ace',...Object.fromEntries(Array.from({length:9},(_,i)=>[String(i+2),number(i+2,lang)])),J:lang==='fr'?'valet':'jack',Q:lang==='fr'?'dame':'queen',K:lang==='fr'?'roi':'king'};
  const suits=lang==='fr'?{S:'pique',H:'cœur',C:'trèfle',D:'carreau'}:{S:'spades',H:'hearts',C:'clubs',D:'diamonds'};
  for(let n=1;n<=52;n++)workItems.push({lang,key:'n'+n,text:number(n,lang)});
  for(const [rank,r] of Object.entries(ranks))for(const [suit,s] of Object.entries(suits))workItems.push({lang,key:'c'+rank+suit,text:r+(lang==='fr'?' de ':' of ')+s});
}
const file=item=>path.join(dir,item.lang+'-'+item.key+'.pcm');
function assemble(){
  for(const lang of ['en','fr']){
    const items=workItems.filter(item=>item.lang===lang),clips={},phrases={},chunks=[];let offset=0;
    for(const item of items){
      const pcm=fs.readFileSync(file(item));
      if(pcm.length<4000||pcm.length>16000*2*6||pcm.length%2)throw Error('Invalid rendered audio '+item.lang+' '+item.key+' '+pcm.length);
      clips[item.key]={offset,length:pcm.length};phrases[item.key]=item.text;chunks.push(pcm);offset+=pcm.length;
    }
    const base=path.join(root,'docs','voice-bank'+(lang==='fr'?'-fr':''));
    fs.writeFileSync(base+'.pcm',Buffer.concat(chunks));
    fs.writeFileSync(base+'.json',JSON.stringify({sampleRate:16000,bytes:offset,clips,phrases,voice:lang==='fr'?'Kokoro ff_siwis':'Kokoro af_heart'},null,0)+'\n');
    console.log('Assembled '+lang+': '+items.length+' clips '+offset+' bytes');
  }
}
if(process.env.ASSEMBLE==='1'){assemble();process.exit(0);}
const ort=require('onnxruntime-node');
const {phonemize}=await import(pathToFileURL(require.resolve('phonemizer')).href);
const {default:ESpeakNg}=await import(pathToFileURL(require.resolve('espeak-ng')).href);
const model=path.join(work,'model');
const vocab=JSON.parse(fs.readFileSync(path.join(model,'tokenizer.json'))).model.vocab;
const voiceDir=path.resolve(path.dirname(require.resolve('kokoro-js')),'../voices');
const voices={};
for(const [lang,voice] of Object.entries({en:'af_heart',fr:'ff_siwis'})){
  const buf=fs.readFileSync(path.join(voiceDir,voice+'.bin'));
  voices[lang]=new Float32Array(buf.buffer,buf.byteOffset,buf.byteLength/4);
}
const sess=await ort.InferenceSession.create(path.join(model,'onnx/model_quantized.onnx'),{
  executionProviders:['cpu'],intraOpNumThreads:Number(process.env.TTS_THREADS||1),interOpNumThreads:1,executionMode:'sequential',graphOptimizationLevel:'all'
});
async function phonemes(item){
  let p;
  if(item.lang==='fr'){
    // Isolated card ranks have their full pronunciation before "de".
    // Use IPA from French eSpeak phonemization, then the neural voice to speak it.
    const spoken=item.key.startsWith('c')?item.text.replace(/^(six|huit|dix) de /,(_,r)=>({six:'sisse',huit:'huitte',dix:'disse'}[r])+' de '):item.text;
    const lines=[];await ESpeakNg({arguments:['-v','fr','-q','--ipa',spoken],print:s=>lines.push(s),printErr:s=>{if(s)console.error(s)}});
    p=lines.join(' ').trim().replace(/[-\u200d]/g,'').replace(/yˈit/g,'ɥˈit').replace(/yit/g,'ɥit');
  }else{
    p=(await phonemize(item.text,'en-us')).join(' ').trim().replace(/ʲ/g,'j').replace(/r/g,'ɹ').replace(/x/g,'k').replace(/ɬ/g,'l').replace(/(?<=nˈaɪn)ti(?!ː)/g,'di');
  }
  p=p.replace(/[.!?]+$/,'')+'.';
  for(const ch of p)if(!Object.hasOwn(vocab,ch))throw Error('Unsupported phoneme '+JSON.stringify(ch)+' in '+item.text+' ('+p+')');
  return p;
}
const part=Number(process.env.PART||0),parts=Number(process.env.PARTS||1);
let completed=0;const myItems=workItems.filter((_,i)=>i%parts===part);
for(const item of myItems){
  if(fs.existsSync(file(item)))continue;
  const ph=await phonemes(item),ids=[0,...[...ph].map(c=>vocab[c]),0];
  const styleOffset=(ids.length-2)*256;
  const out=await sess.run({
    input_ids:new ort.Tensor('int64',BigInt64Array.from(ids.map(BigInt)),[1,ids.length]),
    style:new ort.Tensor('float32',voices[item.lang].slice(styleOffset,styleOffset+256),[1,256]),
    speed:new ort.Tensor('float32',new Float32Array([.98]),[1])
  });
  const samples=out.waveform.data;
  if(!samples.length||!samples.every(Number.isFinite))throw Error('Invalid waveform '+item.text);
  const raw=Buffer.from(samples.buffer,samples.byteOffset,samples.byteLength);
  const ff=spawnSync('ffmpeg',['-nostdin','-hide_banner','-loglevel','error','-f','f32le','-ar','24000','-ac','1','-i','pipe:0','-ar','16000','-ac','1','-f','s16le','pipe:1'],{input:raw,maxBuffer:4<<20});
  if(ff.status!==0)throw Error('Resampling failed');
  const wave=ff.stdout,n=wave.length/2;let peak=0;for(let i=0;i<n;i++)peak=Math.max(peak,Math.abs(wave.readInt16LE(i*2)));
  if(peak<350)throw Error('Silent speech '+item.text);
  // Trim only excess quiet tail/head; retain a short lead and tail for consonants.
  const threshold=Math.max(75,peak*.008);let first=n,last=-1;
  for(let i=0;i<n;i++)if(Math.abs(wave.readInt16LE(i*2))>threshold){first=Math.min(first,i);last=i;}
  const start=Math.max(0,first-960),end=Math.min(n,last+1600),pcm=Buffer.from(wave.subarray(start*2,end*2));
  const gain=Math.min(2,22000/peak),fade=Math.min(100,pcm.length/4);
  for(let i=0;i<pcm.length/2;i++){const edge=Math.min(1,i/fade,(pcm.length/2-1-i)/fade);pcm.writeInt16LE(Math.round(pcm.readInt16LE(i*2)*gain*Math.max(0,edge)),i*2)}
  fs.writeFileSync(file(item),pcm);
  fs.writeFileSync(file(item)+'.txt',ph+'\n');
  completed++;
  if(completed%8===0)console.log('Part '+part+': '+completed+'/'+myItems.length+' · '+item.lang+' '+item.text);
}
console.log('Part '+part+' complete: '+myItems.length+' utterances');
await sess.release();
if(parts===1)assemble();
