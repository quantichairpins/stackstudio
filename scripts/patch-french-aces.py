#!/usr/bin/env python3
"""Regenerate only French aces, preserving all other clips byte-for-byte."""
import asyncio
import importlib.util
import json
from pathlib import Path
import numpy as np

HERE=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('voice_builder',HERE/'build-natural-voice-banks.py')
voice=importlib.util.module_from_spec(spec)
spec.loader.exec_module(voice)

async def main():
    base=voice.ROOT/'docs'/'voice-bank-fr'
    meta=json.loads(base.with_suffix('.json').read_text())
    old=base.with_suffix('.pcm').read_bytes()
    assert meta['voice']==voice.VOICES['fr'] and meta['sampleRate']==voice.RATE
    items=[(k,voice.speech_text('fr',k,v)) for k,v in meta['phrases'].items() if k.startswith('cA')]
    assert len(items)==4
    _,parts=await voice.render_batch('fr','aces',items,asyncio.Semaphore(1))
    bank=bytearray(); index={}
    for key,clip in meta['clips'].items():
        pcm=old[clip['offset']:clip['offset']+clip['length']]
        if key in parts:
            part=parts[key].copy()
            previous=np.frombuffer(pcm,dtype='<i2').astype(float)
            # Match the existing clip's RMS, while preserving headroom.
            gain=min(np.sqrt(np.mean(previous**2))/np.sqrt(np.mean(part**2)),23500/np.max(np.abs(part)))
            part*=gain
            fade=min(100,len(part)//2)
            part[:fade]*=np.linspace(0,1,fade);part[-fade:]*=np.linspace(1,0,fade)
            pcm=np.round(part).clip(-32768,32767).astype('<i2').tobytes()
            print(f'{key}: {meta["phrases"][key]} ({len(pcm)/32000:.2f}s)',flush=True)
        index[key]={'offset':len(bank),'length':len(pcm)}
        bank.extend(pcm)
    meta['clips']=index;meta['bytes']=len(bank)
    meta['pronunciationOverrides']={k:v for k,v in items}
    base.with_suffix('.pcm').write_bytes(bank)
    base.with_suffix('.json').write_text(json.dumps(meta,ensure_ascii=False,separators=(',',':'))+'\n')

if __name__=='__main__':
    asyncio.run(main())
