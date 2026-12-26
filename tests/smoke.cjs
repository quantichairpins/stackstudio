const vm=require('vm'),fs=require('fs'),assert=require('node:assert/strict');
const html=fs.readFileSync('docs/index.html','utf8');
const ids=[...html.matchAll(/id="([^"]+)"/g)].map(m=>m[1]).concat(['summaryRestart','summaryMissed']);
const elements=Object.fromEntries(ids.map(id=>[id,{
  value:'',style:{setProperty(key,val){this[key]=String(val)}},
  classList:{classes:new Set(),toggle(name,on){if(on)this.classes.add(name);else this.classes.delete(name);},contains(name){return this.classes.has(name)}},
  attrs:{},setAttribute(key,val){this.attrs[key]=val;},removeAttribute(key){delete this.attrs[key];},
  querySelector(){return {textContent:''}},events:{},addEventListener(key,fn){this.events[key]=fn;},
  showModal(){this.open=true;},close(){this.open=false;},setPointerCapture(){}
}]));
for(const [id,value] of Object.entries({range:'all',pace:'2',speed:'1'}))elements[id].value=value;
Object.defineProperty(elements.order,'innerHTML',{set(v){this.value=v.match(/value="([^"]+)"/)[1]}});
const doc={getElementById:id=>elements[id]||null,querySelectorAll:()=>[],events:{},addEventListener(key,fn){this.events[key]=fn},activeElement:{tagName:'BODY'}};
const missedOption={textContent:''};elements.range.querySelector=()=>missedOption;
const media=elements.recitationAudio;
Object.assign(media,{currentTime:0,paused:true,ended:false,playCalls:0,pauseCalls:0,
  play(){this.paused=false;this.playCalls++;this.events.play?.();return Promise.resolve()},
  pause(){if(!this.paused){this.paused=true;this.pauseCalls++;this.events.pause?.()}},
  load(){this.currentTime=0;this.ended=false;},
});
const meta=JSON.parse(fs.readFileSync('docs/voice-bank.json')), raw=fs.readFileSync('docs/voice-bank.pcm');
const frMeta=JSON.parse(fs.readFileSync('docs/voice-bank-fr.json')), frRaw=fs.readFileSync('docs/voice-bank-fr.pcm');
const stored=new Map(),requestedFiles=[];
const ctx=vm.createContext({document:doc,window:{addEventListener(){}},navigator:{},
  localStorage:{getItem(key){return stored.get(key)??null},setItem(key,value){stored.set(key,value)}},clearTimeout,setTimeout,confirm:()=>{throw new Error('Native confirmation must not be used')},Blob,URL,
  fetch:async path=>{requestedFiles.push(path);const french=path.includes('-fr.'),m=french?frMeta:meta,r=french?frRaw:raw;return {ok:true,json:async()=>m,arrayBuffer:async()=>r.buffer.slice(r.byteOffset,r.byteOffset+r.byteLength)}}
});
vm.runInContext(fs.readFileSync('docs/recitation.js','utf8'),ctx);
vm.runInContext(fs.readFileSync('docs/app.js','utf8'),ctx);
const run=code=>vm.runInContext(code,ctx);
(async()=>{
  await new Promise(resolve=>setImmediate(resolve));
  const tests=[
    ["French is default and settings are initialized","preferences.language==='fr'&&$('language').value==='fr'&&$('stackChoice').value==='mnemonica'&&$('speed').value==='1'&&$('pace').value==='2'"],
    ["settings open and close without interrupting practice","$('settingsOpen').onclick();var open=$('settingsDialog').open;$('settingsDone').onclick();open&&!$('settingsDialog').open&&cursor===0"],
    ["stack has 52 valid cards","deck.length===52&&new Set(deck.map(c=>c.code)).size===52"],
    ["12 illustrated court card mappings","var courts=deck.filter(c=>['J','Q','K'].includes(c.rank));courts.length===12&&new Set(courts.map(c=>courtHTML(c))).size===12"],
    ["number pip counts","deck.filter(c=>Number(c.rank)>=2&&Number(c.rank)<=10).every(c=>pipLayouts[c.rank].length===Number(c.rank))"],
    ["initial position drill","queue.length===52&&queue[0].pos===1&&mode==='position'&&!revealed"],
    ["number face has no printed Position word","!numberHTML(deck[0]).includes('<small>')&&numberHTML(deck[0]).includes('<strong>1</strong>')"],
    ["initial single flippable card","$('stage').innerHTML.includes('flip-card')&&$('grade').hidden&&$('stage').attrs['aria-label']==='Position 1, tap to reveal'"],
    ["tap reveals in place","var markup=$('stage').innerHTML;$('stage').onclick();revealed&&$('stage').classList.contains('is-revealed')&&$('stage').innerHTML===markup&&$('stage').attrs['aria-label']==='4 of Clubs, tap to flip back'"],
    ["tap again flips back","$('stage').onclick();!revealed&&cursor===0&&!$('stage').classList.contains('is-revealed')"],
    ["swipe left moves next and ignores generated click","stage.events.pointerdown({pointerId:1,clientX:160,clientY:80,button:0});stage.events.pointerup({pointerId:1,clientX:40,clientY:85});stage.onclick();cursor===1&&!revealed"],
    ["swipe right moves previous","stage.events.pointerdown({pointerId:1,clientX:40,clientY:80,button:0});stage.events.pointerup({pointerId:1,clientX:160,clientY:78});stage.onclick();cursor===0&&!revealed"],
    ["tap after swipe works","stage.events.pointerdown({pointerId:1,clientX:60,clientY:80,button:0});stage.events.pointerup({pointerId:1,clientX:61,clientY:81});stage.onclick();revealed&&!$('grade').hidden"],
    ["grade miss and move","grade(false);missed.has(1)&&cursor===1&&!revealed"],
    ["reverse order starts ace spades then hearts","changeMode('card');queue[0].code==='AS'&&queue[1].code==='AH'"],
    ["reverse drill flips face to number and back","var reverseMarkup=$('stage').innerHTML;var startsWithFace=$('stage').attrs['aria-label']==='Ace of Spades, tap to reveal';reveal();var showsNumber=$('stage').attrs['aria-label']==='Position 7, tap to flip back';reveal();startsWithFace&&showsNumber&&!revealed&&$('stage').innerHTML===reverseMarkup"],
    ["second quarter range","$('range').value='2';startSession();queue.length===13&&queue.every(c=>c.pos>=14&&c.pos<=26)"],
    ["random order contains selected cards","$('order').value='random';startSession();new Set(queue.map(c=>c.pos)).size===13"],
    ["missed drill","$('range').value='missed';startSession();queue.length===1&&queue[0].pos===1"],
    ["correct removes miss, round ends","reveal();grade(true);done&&missed.size===0"],
    ["reference has 52 compact entries in 13 rows","$('refPosition').onclick();($('refList').innerHTML.match(/listitem/g)||[]).length===52&&$('refList').style['--rows']==='13'&&!$('refList').innerHTML.includes('ref-name')"],
    ["position reference remains in original stack sequence","referenceCards('position').every((c,i)=>c.pos===i+1)"],
    ["card-value reference has one full suit per column","$('refCard').onclick();var refCards=referenceCards('value');suits.every((s,i)=>refCards.slice(i*13,i*13+13).every((c,j)=>c.suit===s&&c.rank===ranks[j]))&&$('refList').innerHTML.indexOf('King of Spades')<$('refList').innerHTML.indexOf('Ace of Hearts')"],
    ["reference toggle selection is independent of practice mode","var practiceModeBefore=mode,practiceCursorBefore=cursor;$('refPosition').onclick();var positionSelected=$('refPosition').classList.contains('active')&&$('refPosition').attrs['aria-pressed']==='true'&&$('refCard').attrs['aria-pressed']==='false';$('refCard').onclick();positionSelected&&$('refCard').classList.contains('active')&&$('refCard').attrs['aria-pressed']==='true'&&$('refPosition').attrs['aria-pressed']==='false'&&mode===practiceModeBefore&&cursor===practiceCursorBefore"],
    ["reference keeps chosen layout on reopening","$('reference').onclick();var kept=refOrder==='value'&&$('refCard').classList.contains('active')&&$('referenceDialog').open;$('closeRef').onclick();kept&&!$('referenceDialog').open"],
    ["French audio bank loaded with all 104 phrases","bankState==='ready'&&Object.keys(bank.clips).length===104&&deck.every(c=>bank.clips['n'+c.pos]&&bank.clips['c'+c.code])"],
    ["French position recitation uses number then card","$('range').value='all';changeMode('position');$('order').value='position';startSession();Recitation.clipKeys(queue[0],mode).join(',')==='n1,c4C'"],
    ["one continuous WAV follows exact session and selected pause","var track=Recitation.buildTrack(bank,queue.slice(0,3),mode,{pause:3,rate:1.2});track.cues.length===3&&track.blob.type==='audio/wav'&&track.cues[0].keys.join(',')==='n1,c4C'&&Math.abs((track.cues[0].reveal-track.cues[0].start-bank.clips.n1.length/32000)/1.2-3)<.001"],
    ["start audio with whole selected queue","togglePlay();playing&&audioPlan.cues.length===52&&media.playCalls===1&&audioPlan.cues[0].keys.join(',')==='n1,c4C'"],
    ["audio timing flips card at answer cue","media.currentTime=audioPlan.cues[0].reveal+.01;media.events.timeupdate();cursor===0&&revealed&&$('grade').hidden"],
  ];
  tests.push(
    ["audio resumes visual sync after a background time jump","media.currentTime=audioPlan.cues[8].start+.01;document.events.visibilitychange();cursor===8&&!revealed"],
    ["pause leaves the continuous track ready to resume","togglePlay();!playing&&audioPlan!==null&&media.paused"],
    ["resume uses the same track and offset","var oldURL=audioURL,oldTime=media.currentTime;togglePlay();playing&&audioURL===oldURL&&media.currentTime===oldTime"],
    ["manual navigation stops recitation","advance();!playing&&audioPlan===null&&cursor===9"],
    ["French reverse recitation uses card then number","changeMode('card');$('order').value='value';startSession();togglePlay();playing&&audioPlan.cues[0].keys.join(',')==='cAS,n7'"],
    ["reverse audio flips the card to the index","media.currentTime=audioPlan.cues[0].reveal+.01;media.events.timeupdate();revealed&&$('stage').attrs['aria-label']==='Position 7, tap to flip back'"],
    ["end of continuous recitation completes the session","media.ended=true;media.events.ended();done&&!playing&&audioPlan===null&&recitedCount===52&&$('summary').innerHTML.includes('Recitation complete')"],
    ["selection respects partial range and current position","$('range').value='4';startSession();advance();togglePlay();audioPlan.cues.length===12&&audioPlan.startIndex===1&&audioPlan.cues[0].pos===queue[1].pos"],
    ["settings changes safely stop old audio","$('pace').value='5';reciteSettingsChanged();!playing&&audioPlan===null"]
  );
  for(const [label,code] of tests){assert.equal(run(code),true,label);console.log('PASS',label)}
  // Exercise real click handlers, cancellation, persistence and range updates.
  run("$('range').value='all';changeMode('position');startSession();reveal();grade(false);reveal();grade(false)");
  assert.equal(run("missed.size===2&&$('missedCount').textContent===2&&!$('resetMissed').disabled"),true);
  assert.equal(missedOption.textContent,'Missed cards (2)');
  run("$('resetMissed').onclick()");
  assert.equal(run("$('clearMissedDialog').open===true"),true);
  assert.match(elements.clearMissedMessage.textContent,/2 saved cards/);
  run("$('clearMissedCancel').onclick()");
  assert.equal(run("!$('clearMissedDialog').open&&missed.size===2"),true);
  run("var priorCursor=cursor,priorQueue=queue;togglePlay();var priorPlan=audioPlan;$('resetMissed').onclick();$('clearMissedConfirm').onclick()");
  assert.equal(run("missed.size===0&&$('missedCount').textContent===0&&$('resetMissed').disabled&&!$('clearMissedDialog').open&&cursor===priorCursor&&queue===priorQueue&&playing&&audioPlan===priorPlan"),true);
  assert.equal(missedOption.textContent,'Missed cards (0)');
  assert.equal(stored.get('stack-studio-mnemonica-misses'),'[]');
  run("stopAudio();startSession();reveal();grade(false);$('range').value='missed';startSession();$('resetMissed').onclick();$('clearMissedConfirm').onclick()");
  assert.equal(run("missed.size===0&&queue.length===0&&$('trainer').hidden&&!$('summary').hidden&&$('summary').innerHTML.includes('No cards to review')"),true);
  run("$('summaryRestart').onclick();reveal();grade(false);done=true;render();$('resetMissed').onclick();$('clearMissedConfirm').onclick()");
  assert.equal(run("done&&missed.size===0&&!$('summary').innerHTML.includes('summaryMissed')"),true);
  console.log('PASS Clear misses opens an in-app confirmation, cancels safely, persists empty review list, updates summary/range, and does not interrupt regular playback');
  assert.equal((html.match(/data-mode=/g)||[]).length,2);
  assert.ok(!html.includes('id="refSort"'));assert.ok(html.includes('id="refPosition"')&&html.includes('id="refCard"'));assert.ok(!html.includes('id="reveal"'));assert.ok(!html.includes('id="refSearch"'));
  assert.ok(requestedFiles.includes('voice-bank-fr.pcm?v=natural3'));assert.ok(requestedFiles.includes('voice-bank-fr.json?v=natural3'));
  assert.equal(meta.voice,'en-US-JennyNeural');assert.equal(frMeta.voice,'fr-CA-SylvieNeural');
  assert.deepEqual(frMeta.pronunciationOverrides,{cAS:'asse de pique',cAH:'asse de cœur',cAC:'asse de trèfle',cAD:'asse de carreau'});
  assert.deepEqual(['cAS','cAH','cAC','cAD'].map(k=>frMeta.phrases[k]),['as de pique','as de cœur','as de trèfle','as de carreau']);
  assert.equal(meta.phrases.n5,'five');
  assert.deepEqual(['c5S','c5H','c5C','c5D'].map(k=>meta.phrases[k]),['five of spades','five of hearts','five of clubs','five of diamonds']);
  for(const k of Object.keys(meta.clips))assert.ok(frMeta.clips[k]&&frMeta.phrases[k]&&meta.phrases[k],k);
  for(const [m,r] of [[meta,raw],[frMeta,frRaw]]){
    assert.equal(Object.keys(m.clips).length,104);
    let offset=0;
    for(const c of Object.values(m.clips)){assert.equal(c.offset,offset);assert.ok(c.length>=4000&&c.length<=192000&&c.length%2===0);assert.ok(r.subarray(c.offset,c.offset+c.length).some(x=>x!==0));offset+=c.length;}
    assert.equal(offset,r.length);
  }
  assert.deepEqual([frMeta.phrases.n21,frMeta.phrases.n52,frMeta.phrases.cAS,frMeta.phrases.cQH,frMeta.phrases.cJD,frMeta.phrases.cKC],['vingt et un','cinquante-deux','as de pique','dame de cœur','valet de carreau','roi de trèfle']);
  assert.equal(Object.keys(frMeta.clips).length,104);
  for(const c of Object.values(frMeta.clips)){const part=frRaw.subarray(c.offset,c.offset+c.length);assert.equal(part.length,c.length);assert.ok(part.some(x=>x!==0));}
  const wav=Buffer.from(await run('track.blob').arrayBuffer());
  assert.equal(wav.subarray(0,4).toString(),'RIFF');assert.equal(wav.subarray(8,12).toString(),'WAVE');assert.equal(wav.readUInt32LE(40),wav.length-44);assert.equal(wav.readUInt32LE(24),16000);
  const fra=frMeta.clips.n1,frClip=frRaw.subarray(fra.offset,fra.offset+fra.length);
  const clipOffset=44+Math.round(run('track.cues[0].start')*16000)*2;
  assert.ok(wav.subarray(clipOffset,clipOffset+fra.length).equals(frClip));
  console.log('PASS French WAV contains the exact bundled French prompt');
  run("$('language').value='en';$('language').onchange()");
  assert.equal(run('bankState'), 'loading');
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(run("bankState==='ready'&&preferences.language==='en'"),true);
  assert.ok(requestedFiles.includes('voice-bank.pcm?v=natural3'));
  assert.equal(JSON.parse(stored.get('stack-studio-settings')).language,'en');
  run("$('range').value='all';changeMode('position');startSession();$('speed').value='.8';$('speed').onchange();togglePlay()");
  assert.equal(run("playing&&audioPlan.rate===.8&&audioPlan.cues[0].keys.join(',')==='n1,c4C'"),true);
  const enwav=Buffer.from(await run('audioPlan.blob').arrayBuffer()),en=meta.clips.n1,enClip=raw.subarray(en.offset,en.offset+en.length),enOffset=44+Math.round(run('audioPlan.cues[0].start')*16000)*2;
  assert.ok(enwav.subarray(enOffset,enOffset+en.length).equals(enClip));
  run("$('language').value='fr';$('language').onchange();$('language').value='en';$('language').onchange()");
  assert.equal(run("!playing&&audioPlan===null&&bankState==='loading'"),true);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(run("bankState==='ready'&&preferences.language==='en'&&bank.bytes.byteLength=== "+raw.length),true);
  assert.equal(run("readPreferences().language==='en'&&readPreferences().speed==='.8'&&readPreferences().pace==='5'"),true);
  assert.ok(!html.includes('id="reciteSettingsToggle"')&&html.includes('id="settingsOpen"')&&html.indexOf('id="settingsOpen"')<html.indexOf('</header>'));
  console.log('PASS English WAV, language switching, rapid changes, saved preferences and app header settings');
  console.log('PASS valid PCM WAV header; exactly two tabs and no reveal button');
})().catch(e=>{console.error(e);process.exitCode=1});
