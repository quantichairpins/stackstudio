#!/usr/bin/env python3
"""Build offline, deterministic stack-practice phrases with FFmpeg/libflite."""
import concurrent.futures
import json
import math
import subprocess
import array
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SAMPLE_RATE = 16000
ONES = ['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve','thirteen','fourteen','fifteen','sixteen','seventeen','eighteen','nineteen']
TENS = {2:'twenty',3:'thirty',4:'forty',5:'fifty'}
def number(n):
    return ONES[n] if n < 20 else TENS[n//10]+(' '+ONES[n%10] if n%10 else '')
ranks = {'A':'ace', **{str(n):number(n) for n in range(2,11)}, 'J':'jack','Q':'queen','K':'king'}
suits = {'S':'spades','H':'hearts','C':'clubs','D':'diamonds'}
phrases = {f'n{i}':number(i) for i in range(1,53)}
phrases.update({f'c{r}{s}':f'{rn} of {sn}' for r,rn in ranks.items() for s,sn in suits.items()})
def render(item):
    k, words = item
    raw = subprocess.check_output(['ffmpeg','-nostdin','-hide_banner','-loglevel','error','-f','lavfi','-i',f"flite=voice=slt:text='{words}'",'-ar',str(SAMPLE_RATE),'-ac','1','-f','s16le','pipe:1'])
    samples = array.array('h')
    samples.frombytes(raw)
    # Remove excess engine silence without clipping consonants; preserve short safety margins.
    block=160
    active=[i for i in range(0,len(samples),block) if max(map(abs,samples[i:i+block]),default=0)>230]
    if not active: raise ValueError(f'Silent phrase: {k}')
    start=max(0,active[0]-int(.06*SAMPLE_RATE))
    end=min(len(samples),active[-1]+block+int(.10*SAMPLE_RATE))
    part=samples[start:end]
    # Normalize peaks moderately and keep zero-boundary fades to avoid clicks.
    peak=max(map(abs,part))
    gain=min(2.2,23000/peak)
    fade=min(100,len(part)//2)
    for i in range(len(part)):
        edge=min(1,i/max(fade,1),(len(part)-1-i)/max(fade,1))
        part[i]=round(part[i]*gain*max(0,edge))
    return k,part.tobytes()
index={}
bank=bytearray()
with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
    for k,pcm in pool.map(render,phrases.items()):
        index[k]={'offset':len(bank),'length':len(pcm)}
        bank.extend(pcm)
(ROOT/'docs/voice-bank.pcm').write_bytes(bank)
(ROOT/'docs/voice-bank.json').write_text(json.dumps({'sampleRate':SAMPLE_RATE,'bytes':len(bank),'clips':index},separators=(',',':'))+'\n')
print(f'{len(index)} phrases · {len(bank):,} bytes · {len(bank)/(2*SAMPLE_RATE):.1f} seconds of speech')
