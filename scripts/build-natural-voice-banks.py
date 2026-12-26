#!/usr/bin/env python3
"""Render the practice banks from fluent, region-specific neural speech.

Build-time only: install edge-tts==7.4.2 and numpy, and have FFmpeg available.
No speech service, model, keys, or client libraries are used in the app.
Sentence boundary metadata is checked against every intended utterance.
"""
import asyncio
import json
import hashlib
import os
import re
import subprocess
from pathlib import Path
import unicodedata
import numpy as np
import edge_tts
from edge_tts.network import SSL_CTX

ROOT=Path(__file__).resolve().parent.parent
WORK=Path(os.environ.get('TTS_WORK','/tmp/stack-natural-voices'))
WORK.mkdir(parents=True,exist_ok=True)
if os.environ.get('CODEX_PROXY_CERT'):
    SSL_CTX.load_verify_locations(cafile=os.environ['CODEX_PROXY_CERT'])
RATE=16000
VOICES={'en':'en-US-JennyNeural','fr':'fr-CA-SylvieNeural'}
ONES={
    'en':['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve','thirteen','fourteen','fifteen','sixteen','seventeen','eighteen','nineteen'],
    'fr':['zéro','un','deux','trois','quatre','cinq','six','sept','huit','neuf','dix','onze','douze','treize','quatorze','quinze','seize','dix-sept','dix-huit','dix-neuf'],
}
TENS={'en':{2:'twenty',3:'thirty',4:'forty',5:'fifty'},'fr':{2:'vingt',3:'trente',4:'quarante',5:'cinquante'}}
def number(n,lang):
    if n<20: return ONES[lang][n]
    rest=n%10
    return TENS[lang][n//10]+('' if rest==0 else (' et un' if rest==1 else '-'+ONES[lang][rest]) if lang=='fr' else '-'+ONES[lang][rest])
def phrases(lang):
    ranks={'A':'as' if lang=='fr' else 'ace',**{str(i):number(i,lang) for i in range(2,11)},'J':'valet' if lang=='fr' else 'jack','Q':'dame' if lang=='fr' else 'queen','K':'roi' if lang=='fr' else 'king'}
    suits={'S':'pique','H':'cœur','C':'trèfle','D':'carreau'} if lang=='fr' else {'S':'spades','H':'hearts','C':'clubs','D':'diamonds'}
    d={f'n{i}':number(i,lang) for i in range(1,53)}
    d.update({f'c{r}{s}':v+(' de ' if lang=='fr' else ' of ')+sn for r,v in ranks.items() for s,sn in suits.items()})
    return d
def canonical(text):
    return re.sub(r'[^\w]+',' ',unicodedata.normalize('NFC',text).casefold()).strip()
def decode(mp3):
    raw=subprocess.check_output(['ffmpeg','-v','error','-i',str(mp3),'-ar',str(RATE),'-ac','1','-f','s16le','pipe:1'])
    return np.frombuffer(raw,dtype='<i2').astype(np.float64)
def trim(part):
    # Preserve quiet consonants and natural syllable endings; remove only the
    # extra sentence-spacing silence (the app inserts its own recall pauses).
    block=160
    active=[]
    for i in range(0,len(part),block):
        frame=part[i:i+block]
        if np.sqrt(np.mean(frame**2))>12 and np.max(np.abs(frame))>55: active.append(i)
    if not active: raise ValueError('Silent phrase')
    start=max(0,active[0]-int(.065*RATE)); end=min(len(part),active[-1]+block+int(.13*RATE))
    part=part[start:end].copy()
    if len(part)<int(.14*RATE) or len(part)>6*RATE: raise ValueError(f'Bad speech duration: {len(part)/RATE}')
    return part
async def render_batch(lang,idx,items,sem):
    texts=[t[0].upper()+t[1:]+'.' for _,t in items]
    script='\n\n'.join(texts)
    # Include the input spelling and voice in the cache key, so pronunciation
    # edits never pick up old audio.
    digest=hashlib.sha256((VOICES[lang]+'\n'+script).encode()).hexdigest()[:12]
    prefix=WORK/f'{lang}-{idx}-{digest}'
    mp3=prefix.with_suffix('.mp3'); meta=prefix.with_suffix('.json')
    if mp3.exists() and mp3.stat().st_size>1000 and meta.exists():
        events=json.loads(meta.read_text())
    else:
        async with sem:
            events=[]; audio=bytearray()
            # A connected list creates more consistent, natural diction. Each
            # sentence is still one independently indexed prompt.
            tts=edge_tts.Communicate(script,VOICES[lang],rate='-5%',boundary='SentenceBoundary',max_retries=0)
            async for c in tts.stream():
                if c['type']=='audio': audio.extend(c['data'])
                elif c['type']=='SentenceBoundary': events.append(c)
            if not audio: raise ValueError('Missing audio '+str(prefix))
            mp3.write_bytes(audio);meta.write_text(json.dumps(events,ensure_ascii=False))
    if len(events)!=len(items): raise ValueError(f'Wrong sentence count {lang}-{idx}: {len(events)} vs {len(items)}')
    for got,expected in zip(events,texts):
        if canonical(got['text'])!=canonical(expected): raise ValueError(f'Incorrect sentence: {got["text"]} vs {expected}')
    audio=decode(mp3)
    # Sentence boundaries are reported in 100-ns ticks, including the
    # service's natural sentence gaps. Cross-check the quiet boundary.
    starts=[round(e['offset']*RATE/10_000_000) for e in events]
    if starts!=sorted(set(starts)) or starts[-1]>=len(audio): raise ValueError('Bad speech timing')
    rendered={}
    for i,(key,words) in enumerate(items):
        begin=max(0,starts[i]-int(.075*RATE))
        end=min(len(audio),starts[i+1]-int(.075*RATE)) if i+1<len(items) else len(audio)
        piece=audio[begin:end]
        if not len(piece): raise ValueError('Empty boundary '+key)
        rendered[key]=trim(piece)
    print(f'{lang} batch {idx}: validated {len(rendered)} utterances',flush=True)
    return lang,rendered
def speech_text(lang,key,words):
    # French card rank as is pronounced /as/. The speech engine otherwise
    # interprets it as the verb as (/a/); force the final s using phonetic spelling.
    return "asse"+words[2:] if lang=="fr" and key.startswith("cA") else words

async def main():
    sem=asyncio.Semaphore(2)
    batches=[]
    for lang in ('fr','en'):
        items=[(key,speech_text(lang,key,words)) for key,words in phrases(lang).items()]
        for i in range(0,len(items),26):
            batches.append(render_batch(lang,i//26,items[i:i+26],sem))
    all_rendered={'fr':{},'en':{}}
    for lang,parts in await asyncio.gather(*batches): all_rendered[lang].update(parts)
    for lang,parts in all_rendered.items():
        expected=phrases(lang); assert set(parts)==set(expected)
        peak=max(np.max(np.abs(a)) for a in parts.values())
        gain=min(1.6,23500/peak)
        bank=bytearray();index={}
        for key in expected:
            part=parts[key]*gain
            fade=min(100,len(part)//2); part[:fade]*=np.linspace(0,1,fade);part[-fade:]*=np.linspace(1,0,fade)
            pcm=np.round(part).clip(-32768,32767).astype('<i2').tobytes()
            index[key]={'offset':len(bank),'length':len(pcm)}
            bank.extend(pcm)
        base=ROOT/'docs'/('voice-bank-fr' if lang=='fr' else 'voice-bank')
        base.with_suffix('.pcm').write_bytes(bank)
        base.with_suffix('.json').write_text(json.dumps({'sampleRate':RATE,'bytes':len(bank),'clips':index,'phrases':expected,'voice':VOICES[lang], **({'pronunciationOverrides':{k:speech_text(lang,k,v) for k,v in expected.items() if k.startswith('cA')}} if lang=='fr' else {})},ensure_ascii=False,separators=(',',':'))+'\n')
        print(f'{lang}: {len(index)} clips, {len(bank):,} bytes',flush=True)
if __name__=='__main__':
    asyncio.run(main())
