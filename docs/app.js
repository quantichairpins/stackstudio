'use strict';
const STACKS={mnemonica:{name:'Mnemonica',author:'Juan Tamariz',cards:'4C 2H 7D 3C 4H 6D AS 5H 9S 2S QH 3D QC 8H 6S 5S 9H KC 2D JH 3S 8S 6H 10C 5D KD 2C 3H 8D 5C KS JD 8C 10S KH JC 7S 10H AD 4S 7H 4D AC 9C JS QD 7C QS 10D 6C AH 9D'.split(' ')}};
const stack=STACKS.mnemonica, ranks=['A','2','3','4','5','6','7','8','9','10','J','Q','K'], suits=['S','H','C','D'], suitName={S:'Spades',H:'Hearts',C:'Clubs',D:'Diamonds'}, symbol={S:'♠',H:'♥',C:'♣',D:'♦'}, rankName={A:'Ace',J:'Jack',Q:'Queen',K:'King'};
const deck=stack.cards.map((code,i)=>({code,pos:i+1,rank:code.slice(0,-1),suit:code.slice(-1)}));
const $=id=>document.getElementById(id), isRed=c=>c.suit==='H'||c.suit==='D', name=c=>(rankName[c.rank]||c.rank)+' of '+suitName[c.suit], valueSort=(a,b)=>ranks.indexOf(a.rank)-ranks.indexOf(b.rank)||suits.indexOf(a.suit)-suits.indexOf(b.suit);
let missed=new Set();try{missed=new Set(JSON.parse(localStorage.getItem('stack-studio-mnemonica-misses')||'[]').filter(p=>Number.isInteger(p)&&p>=1&&p<=52));}catch{}
let mode='position',queue=[],cursor=0,revealed=false,outcomes={},done=false,playing=false,generation=0,stageKey=null,recitedCount=0;
const media=$('recitationAudio');
let bank=null,bankState='loading',audioPlan=null,audioURL=null,audioStatus='',bankRequest=0;
const PREF_KEY='stack-studio-settings';
const defaults={stack:'mnemonica',language:'fr',speed:'1',pace:'2'};
function readPreferences(){
  let saved={};try{saved=JSON.parse(localStorage.getItem(PREF_KEY)||'{}')||{}}catch{}
  return {
    stack:Object.hasOwn(STACKS,saved.stack)?saved.stack:defaults.stack,
    language:['en','fr'].includes(saved.language)?saved.language:defaults.language,
    speed:['.8','1','1.2'].includes(saved.speed)?saved.speed:defaults.speed,
    pace:['1','2','3','5','8'].includes(saved.pace)?saved.pace:defaults.pace
  };
}
let preferences=readPreferences();
function applyPreferences(){for(const [id,key] of [['stackChoice','stack'],['language','language'],['speed','speed'],['pace','pace']])$(id).value=preferences[key];}
function savePreferences(){try{localStorage.setItem(PREF_KEY,JSON.stringify(preferences))}catch{}}

const pipLayouts={2:[[1,2],[7,2]],3:[[1,2],[4,2],[7,2]],4:[[1,1],[1,3],[7,1],[7,3]],5:[[1,1],[1,3],[4,2],[7,1],[7,3]],6:[[1,1],[1,3],[4,1],[4,3],[7,1],[7,3]],7:[[1,1],[1,3],[3,2],[4,1],[4,3],[7,1],[7,3]],8:[[1,1],[1,3],[3,2],[4,1],[4,3],[5,2],[7,1],[7,3]],9:[[1,1],[1,3],[3,1],[3,3],[4,2],[5,1],[5,3],[7,1],[7,3]],10:[[1,1],[1,3],[2,2],[3,1],[3,3],[5,1],[5,3],[6,2],[7,1],[7,3]]};
// Portrait atlas drawn in four columns and three slightly different-height rows.
// A two-pixel inset removes the original sheet's divider lines.
function courtHTML(c){const row=['J','Q','K'].indexOf(c.rank),col=suits.indexOf(c.suit),edges=[0,485,1024,1536],x=col*256+2,y=edges[row]+2,w=252,h=edges[row+1]-edges[row]-4;return '<div class="court-art" data-court="'+c.code+'" style="--court-x:'+(x/(1024-w)*100)+'%;--court-y:'+(y/(1536-h)*100)+'%;--court-w:'+(1024/w*100)+'%;--court-h:'+(1536/h*100)+'%" aria-hidden="true"></div>'}
function cardHTML(c){let middle;const s=symbol[c.suit];if(c.rank==='A')middle='<span class="ace">'+s+'</span>';else if(pipLayouts[c.rank])middle='<div class="pips">'+pipLayouts[c.rank].map(([r,col])=>'<span class="pip '+(r>4?'invert':'')+'" style="grid-row:'+r+';grid-column:'+col+'">'+s+'</span>').join('')+'</div>';else middle=courtHTML(c);const corner='<span>'+c.rank+'</span><i>'+s+'</i>';return '<div class="playing-card '+(isRed(c)?'red':'')+'" role="img" aria-label="'+name(c)+'"><span class="corner">'+corner+'</span>'+middle+'<span class="corner bottom">'+corner+'</span></div>'}
function numberHTML(c){return '<div class="number-card" role="img" aria-label="Position '+c.pos+'"><div class="position"><strong>'+c.pos+'</strong></div></div>'}
function flashcardHTML(c){const front=mode==='position'?numberHTML(c):cardHTML(c), back=mode==='position'?cardHTML(c):numberHTML(c);return '<div class="flip-card" aria-hidden="true"><div class="flip-inner"><div class="flip-side flip-front">'+front+'</div><div class="flip-side flip-back">'+back+'</div></div></div>'}
function saveMisses(){try{localStorage.setItem('stack-studio-mnemonica-misses',JSON.stringify([...missed]));}catch{}$('missedCount').textContent=missed.size;$('resetMissed').disabled=!missed.size;const opt=$('range').querySelector('[value="missed"]');opt.textContent='Missed cards ('+missed.size+')';}
function stopAudio(){
  generation++;
  const old=audioURL; audioPlan=null; audioURL=null; playing=false;
  media.pause();
  if(old){media.removeAttribute('src');media.load();URL.revokeObjectURL(old);}
  audioStatus=''; updatePlay();
}
function updatePlay(){
  $('play').textContent=playing?'Ⅱ Pause':audioPlan?'▶ Resume':bankState==='error'?'Retry audio':'▶ Recite';
  $('play').disabled=bankState==='loading'||!queue.length||done;
  $('play').setAttribute('aria-label',playing?'Pause recitation':audioPlan?'Resume recitation':bankState==='error'?'Retry loading recitation audio':'Start recitation');
  $('audioStatus').textContent=bankState==='loading'?'Preparing recitation audio…':bankState==='error'?'Audio could not load. Tap Retry audio.':audioStatus;
  if(navigator.mediaSession) {
    try{navigator.mediaSession.playbackState=playing?'playing':audioPlan?'paused':'none'}catch{}
  }
}
async function prepareBank(){
  const request=++bankRequest, language=preferences.language;
  bank=null;bankState='loading';updatePlay();
  try{const loaded=await Recitation.loadBank(language);if(request!==bankRequest)return;bank=loaded;bankState='ready';}
  catch{if(request!==bankRequest)return;bankState='error';}
  updatePlay();
}
function shuffle(arr){for(let i=arr.length-1;i>0;i--){let j=Math.floor(Math.random()*(i+1));[arr[i],arr[j]]=[arr[j],arr[i]];}return arr}
function configureOrder(){const options=[[mode==='position'?'position':'value',mode==='position'?'Position order':'Card value order'],['random','Random order']];const old=$('order').value;$('order').innerHTML=options.map(([v,l])=>'<option value="'+v+'">'+l+'</option>').join('');if(options.some(([v])=>v===old))$('order').value=old;}
function startSession(){
  stopAudio();const range=$('range').value;
  queue=deck.filter(c=>range==='all'||(range==='missed'?missed.has(c.pos):Math.ceil(c.pos/13)===Number(range)));
  const order=$('order').value;if(order==='value')queue.sort(valueSort);if(order==='random')shuffle(queue);
  cursor=0;revealed=false;stageKey=null;outcomes={};done=false;recitedCount=0;render();
}
function render(){
  saveMisses();$('trainer').hidden=done||!queue.length;$('summary').hidden=!done&&queue.length>0;
  if(done||!queue.length){
    const answered=Object.values(outcomes),correct=answered.filter(x=>x===true).length;
    $('summary').innerHTML=queue.length?'<div class="summary-suit">♠</div><h2>'+(recitedCount?'Recitation complete':'Round complete')+'</h2><p>'+(recitedCount?'You listened to '+recitedCount+' card'+(recitedCount===1?'':'s')+'.':correct+' correct · '+(answered.length-correct)+' marked Again<br>'+(queue.length-answered.length)+' ungraded')+'</p><button class="primary" id="summaryRestart">Practice again</button>'+(missed.size?'<button class="outline" id="summaryMissed">Review missed cards</button>':''):'<h2>No cards to review</h2><p>Cards marked Again will appear here.</p><button class="primary" id="summaryRestart">Back to full deck</button>';
    $('summaryRestart').onclick=()=>{if(!queue.length)$('range').value='all';startSession()};
    if($('summaryMissed'))$('summaryMissed').onclick=()=>{$('range').value='missed';startSession()};
    return;
  }
  const c=queue[cursor],graded=Object.values(outcomes);
  $('counter').textContent=(cursor+1)+' / '+queue.length;
  $('progress').style.width=((cursor+1)/queue.length*100)+'%';
  $('score').textContent=playing?'Reciting':audioPlan?'Recitation paused':graded.length?graded.filter(Boolean).length+'/'+graded.length+' correct':'Recall practice';
  $('prompt').textContent=revealed?'Make the association':mode==='position'?'Which card is at this position?':'What is the stack position?';
  renderStage(c);
  $('answerLine').textContent=revealed?c.pos+' · '+name(c):playing?'Listen and recall':'Tap to flip · Swipe to move';
  $('grade').hidden=!revealed||playing;
  $('prev').disabled=cursor===0;
  $('next').textContent=cursor===queue.length-1?'Finish ›':'Next ›';
  updatePlay();
}
function renderStage(c){
  const stage=$('stage'),key=mode+':'+c.pos;
  if(stageKey!==key){stage.innerHTML=flashcardHTML(c);stageKey=key;}
  stage.classList.toggle('is-revealed',revealed);
  stage.setAttribute('aria-pressed',String(revealed));
  const showingNumber=(mode==='position')!==revealed;
  stage.setAttribute('aria-label',(showingNumber?'Position '+c.pos:name(c))+(revealed?', tap to flip back':', tap to reveal'));
}
function reveal(){if(done||!queue.length)return;if(audioPlan)stopAudio();revealed=!revealed;render();}
function advance(){if(!queue.length||done)return;stopAudio();if(cursor===queue.length-1)done=true;else{cursor++;revealed=false;}render();}
function back(){if(!queue.length||done||cursor===0)return;stopAudio();cursor--;revealed=false;render();}
function grade(ok){if(!revealed||done||playing)return;let p=queue[cursor].pos;outcomes[p]=ok;if(ok)missed.delete(p);else missed.add(p);saveMisses();advance();}
function syncAudio(){
  if(!audioPlan||done)return;
  const cue=Recitation.cueAt(audioPlan.cues,media.currentTime||0),next=audioPlan.startIndex+cue.index;
  if(cursor!==next||revealed!==cue.revealed){cursor=next;revealed=cue.revealed;render();}
}
function pauseRecitation(){
  if(!audioPlan)return;media.pause();playing=false;audioStatus='';syncAudio();render();
}
function resumeRecitation(){
  if(!audioPlan||done)return;
  const token=generation;
  playing=true;audioStatus='';render();
  try{
    if(navigator.audioSession)navigator.audioSession.type='playback';
  }catch{}
  try{
    media.play().catch(()=>{
      if(token!==generation||!audioPlan)return;
      playing=false;audioStatus='Playback could not start. Tap Resume to try again.';render();
    });
  }catch{
    if(token===generation){playing=false;audioStatus='Playback could not start. Tap Resume to try again.';render();}
  }
}
function togglePlay(){
  if(bankState==='error'){prepareBank();return;}
  if(!queue.length||done||bankState!=='ready')return;
  if(playing){pauseRecitation();return;}
  if(audioPlan){resumeRecitation();return;}
  try{
    const rate=Number(preferences.speed),pause=Number(preferences.pace);
    const track=Recitation.buildTrack(bank,queue.slice(cursor),mode,{pause,rate});
    generation++;audioPlan={...track,startIndex:cursor};
    audioURL=URL.createObjectURL(track.blob);
    media.src=audioURL;media.defaultPlaybackRate=track.rate;media.playbackRate=track.rate;
    if('preservesPitch' in media)media.preservesPitch=true;
    if('webkitPreservesPitch' in media)media.webkitPreservesPitch=true;
    revealed=false;
    if(navigator.mediaSession&&typeof MediaMetadata!=='undefined'){
      try{navigator.mediaSession.metadata=new MediaMetadata({title:mode==='position'?'Stack number → card':'Card → stack number',artist:'Stack Studio',album:preferences.language==='fr'?'Mnemonica · Français':'Mnemonica practice'});}catch{}
    }
    resumeRecitation();
  }catch(e){stopAudio();audioStatus='Could not build recitation. Tap Recite to try again.';render();}
}
media.addEventListener('timeupdate',syncAudio);
media.addEventListener('seeked',syncAudio);
media.addEventListener('play',()=>{if(audioPlan){playing=true;audioStatus='';syncAudio();render();}});
media.addEventListener('pause',()=>{if(audioPlan&&!media.ended){playing=false;syncAudio();render();}});
media.addEventListener('ended',()=>{if(!audioPlan)return;recitedCount=audioPlan.cues.length;cursor=queue.length-1;revealed=true;done=true;stopAudio();render();});
media.addEventListener('error',()=>{if(audioPlan){stopAudio();audioStatus='Audio playback failed. Tap Recite to try again.';render();}});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)syncAudio();});
if(navigator.mediaSession){
  try{
    navigator.mediaSession.setActionHandler('play',()=>resumeRecitation());
    navigator.mediaSession.setActionHandler('pause',()=>pauseRecitation());
    navigator.mediaSession.setActionHandler('stop',()=>{stopAudio();render();});
  }catch{}
}
function changeMode(m){if(mode===m||!['position','card'].includes(m))return;mode=m;document.querySelectorAll('.tabs button[data-mode]').forEach(b=>{b.classList.toggle('active',b.dataset.mode===mode);b.setAttribute('aria-pressed',String(b.dataset.mode===mode))});configureOrder();startSession()}
document.querySelectorAll('.tabs button[data-mode]').forEach(b=>b.onclick=()=>changeMode(b.dataset.mode));
$('order').onchange=startSession;$('range').onchange=startSession;
const stage=$('stage');let gesture=null,suppressClick=false;
stage.addEventListener('pointerdown',e=>{
  if(e.isPrimary===false||e.button>0)return;
  gesture={id:e.pointerId,x:e.clientX,y:e.clientY};suppressClick=false;
  try{stage.setPointerCapture(e.pointerId)}catch{}
});
stage.addEventListener('pointerup',e=>{
  if(!gesture||gesture.id!==e.pointerId)return;
  const dx=e.clientX-gesture.x,dy=e.clientY-gesture.y;gesture=null;
  if(Math.abs(dx)>=40&&Math.abs(dx)>Math.abs(dy)*1.3){
    suppressClick=true;
    if(dx<0)advance();else back();
  }
});
stage.addEventListener('pointercancel',()=>{gesture=null;suppressClick=true;});
stage.onclick=()=>{if(suppressClick){suppressClick=false;return;}reveal();};
stage.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();reveal()}};
$('miss').onclick=()=>grade(false);$('correct').onclick=()=>grade(true);
$('next').onclick=advance;$('prev').onclick=back;$('restart').onclick=startSession;$('play').onclick=togglePlay;
$('settingsOpen').onclick=()=>$('settingsDialog').showModal();
$('settingsClose').onclick=$('settingsDone').onclick=()=>$('settingsDialog').close();
$('settingsDialog').addEventListener('click',e=>{if(e.target===$('settingsDialog'))$('settingsDialog').close()});
function reciteSettingsChanged(){
  const oldLanguage=preferences.language,wasReciting=!!audioPlan;
  preferences={stack:$('stackChoice').value,language:$('language').value,speed:$('speed').value,pace:$('pace').value};
  savePreferences();
  if(wasReciting){stopAudio();audioStatus='Settings updated. Tap Recite to continue from this card.';render();}
  if(oldLanguage!==preferences.language)prepareBank();
}
for(const id of ['stackChoice','language','pace','speed'])$(id).onchange=reciteSettingsChanged;
const clearMissedDialog=$('clearMissedDialog');
$('resetMissed').onclick=()=>{
  if(!missed.size)return;
  $('clearMissedMessage').textContent='Remove '+missed.size+' saved '+(missed.size===1?'card':'cards')+' from your review list? Your current practice results will be kept.';
  clearMissedDialog.showModal();
};
$('clearMissedCancel').onclick=()=>clearMissedDialog.close();
clearMissedDialog.addEventListener('click',e=>{if(e.target===clearMissedDialog)clearMissedDialog.close()});
$('clearMissedConfirm').onclick=()=>{
  clearMissedDialog.close();
  missed.clear();
  // Rebuild a missed-only queue, or update the footer and round summary
  // without disturbing a regular practice or recitation session.
  if($('range').value==='missed')startSession();else render();
};
let refOrder='position';
function referenceCards(order){
  const list=deck.slice();
  // The reference reads down each column, so group by suit first in card-value order.
  // Keep the separate drill ordering unchanged.
  if(order==='value')list.sort((a,b)=>suits.indexOf(a.suit)-suits.indexOf(b.suit)||ranks.indexOf(a.rank)-ranks.indexOf(b.rank));
  return list;
}
function renderRef(){const list=referenceCards(refOrder);for(const [id,order] of [['refPosition','position'],['refCard','value']]){const selected=refOrder===order;$(id).classList.toggle('active',selected);$(id).setAttribute('aria-pressed',String(selected));}$('refList').style.setProperty('--rows',13);$('refList').innerHTML=list.map(c=>'<div class="ref-item" role="listitem"><span class="ref-pos">'+c.pos+'</span><span class="mini-card '+(isRed(c)?'red':'')+'" role="img" aria-label="'+name(c)+'">'+c.rank+symbol[c.suit]+'</span></div>').join('')}
$('reference').onclick=()=>{stopAudio();renderRef();$('referenceDialog').showModal()};$('closeRef').onclick=()=>$('referenceDialog').close();$('refPosition').onclick=()=>{refOrder='position';renderRef()};$('refCard').onclick=()=>{refOrder='value';renderRef()};$('referenceDialog').addEventListener('click',e=>{if(e.target===$('referenceDialog'))$('referenceDialog').close()});
document.addEventListener('keydown',e=>{if($('referenceDialog').open||$('settingsDialog').open||clearMissedDialog.open||['INPUT','SELECT','TEXTAREA','BUTTON'].includes(document.activeElement.tagName))return;if(e.key==='ArrowRight')advance();if(e.key==='ArrowLeft')back();if(e.code==='Space'){e.preventDefault();reveal();}});
if(deck.length!==52||new Set(stack.cards).size!==52||deck.some(c=>!ranks.includes(c.rank)||!suits.includes(c.suit)))throw Error('Invalid stack data');
applyPreferences();configureOrder();startSession();prepareBank();
