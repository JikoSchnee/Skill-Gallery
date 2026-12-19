"""Bake CHIMERA articulation into the five standard MMD vowel channels."""
import argparse
import json, math, struct, wave
from pathlib import Path
import numpy as np
here=Path(__file__).resolve().parent
title="YYB Miku 10th"
labels=list("あいうえお")
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--track', type=Path, default=here/'yyb-lip-track.json')
parser.add_argument('--audio', type=Path, default=here/'yyb-voice.wav')
parser.add_argument('--output', type=Path, default=here/'yyb-10th-mouth.vmd')
parser.add_argument('--tract-scale', type=float, default=.93)
parser.add_argument('--score', type=Path, help='song score: use its syllables for exact vowel shapes')
args = parser.parse_args()
if args.tract_scale <= 0:
    parser.error('--tract-scale must be positive')
track=json.loads(args.track.read_text())
def visemes(frame):
    u,l,ux,lx,width,jaw=frame
    # Convert centimeters back to the reference scale used by the YYB fit.
    u,l,ux,lx=(x/args.tract_scale for x in (u,l,ux,lx))
    opening=np.clip((u-l-.02)/1.28,0,1)
    rounded=np.clip((.55-width)*1.8+((ux+lx)/2-6.45)*.38,0,1)
    spread=np.clip((width-.38)*1.5,0,1)*(1-rounded)*(1-.35*np.clip((jaw-.55),0,1))
    broad=np.clip((jaw-.4)/1.15,0,1)
    w={'あ':(1-spread-rounded),'い':spread*(1-broad),'え':spread*broad,'う':rounded*(1-broad),'お':rounded*broad}
    for absent,fallback in [('え','い'),('お','う')]:
        if absent not in labels:w[fallback]+=w[absent]
    return [opening*w[k] for k in labels]
def vowel_weights_from_score(score):
    samples=np.array(track['frames'],dtype=float)
    times=np.arange(len(samples))/track['rate']
    beat=60.0/score['bpm'];t=score.get('t0',0.3)
    starts=[]
    for _,beats in score['notes']:
        starts.append(t);t+=beats*beat
    starts=np.array(starts)
    vowels={'a':0,'i':1,'u':2,'e':3,'o':4,'ɯ':2,'ɪ':1,'ɛ':3,'ɔ':4}
    shapes={
        'a':[1,0,0,0,0],
        'i':[.18,.82,0,0,0],
        'u':[.3,0,.7,0,0],
        'e':[.22,0,0,.78,0],
        'o':[.35,0,0,0,.65],
    }
    labels=[vowels[s['nucleus']['ipa']] for s in score['syllables']]
    shape_names=list('aiueo')
    assert len(labels)==len(starts)
    out=np.zeros((len(samples),5),dtype='<f4')
    for i in range(len(out)):
        now=i/track['rate']
        ix=np.searchsorted(starts,now,side='right')-1
        if ix<0 or ix>=len(labels):
            continue
        gap=max(0.0,np.interp(now,times,samples[:,0]-samples[:,1]))
        # The CHIMERA gap closes on consonants and carries the vowel opening.
        opening=np.clip(gap/1.15,0,1)**.72
        # Keep a vowel identity slightly before the gap opens so consonants do not flicker.
        if opening>0:
            out[i]=np.array(shapes[shape_names[labels[ix]]])*opening
    return out

if args.score:
    score=json.loads(args.score.read_text())
    weights=vowel_weights_from_score(score)
else:
    weights=np.array([visemes(f) for f in track['frames']],dtype='<f4')
# Ease from and back to closed lips during the recorded phrase's silent margins.
with wave.open(str(args.audio)) as wav:
    samples=np.frombuffer(wav.readframes(wav.getnframes()),dtype='<i2')
    active=np.flatnonzero(np.abs(samples.astype(float))>100)
    start,end=active[[0,-1]]/wav.getframerate()
times=np.arange(len(weights))/track['rate']
weights*=np.minimum(np.clip((times-start+.055)/.055,0,1),np.clip((end+.065-times)/.065,0,1))[:,None]
def sjis(s,n):return s.encode('cp932').ljust(n,b'\0')
vmd=bytearray(sjis('Vocaloid Motion Data 0002',30)+sjis(title,20)+struct.pack('<I',0))
keys=[]
for frame in range(math.ceil((len(weights)-1)*30/track['rate'])+1):
    t=min(frame*track['rate']/30,len(weights)-1);a=int(t)
    w=weights[a]*(1-t+a)+weights[min(a+1,len(weights)-1)]*(t-a)
    keys.extend(sjis(label,15)+struct.pack('<If',frame,v) for label,v in zip(labels,w))
vmd+=struct.pack('<I',len(keys))+b''.join(keys)+bytes(16)
args.output.write_bytes(vmd)
