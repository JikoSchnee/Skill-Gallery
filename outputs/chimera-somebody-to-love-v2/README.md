# Somebody to Love — opening line (0:00–0:18)

Scope: the original intro through **“Can anybody find me somebody to love”**.
The MIDI has a 4 s count-in (hi-hat, no piano); it was trimmed, so this cut starts
on the piano chord and ends after “love?” (≈17.28 s) plus a short tail.

## Output

- `somebody-to-love-3d.mp4` — 1080×1920, 60 fps, **18.00 s**, H.264 + AAC 48 kHz stereo
- `audio/somebody-to-love-mix.wav` — 18.000 s, band + P1–P4
- `audio/band-18.wav` — band bed trimmed from source 4.0–22.0 s
- `heads-engine/wav/P1..P4.wav` — four dry voices
- `voices/P1..P4.json` — 60 BPM grid (1 beat = 1 s), absolute source timing
- `score/` — MusicXML working draft + lyrics text

## Arrangement

| Part | Source | Role |
|---|---|---|
| P1 | MIDI `Vocal` track | lead: Can anybody find me somebody to love |
| P2 | `Backing Vocals` tracks, highest notes | backing “ah” from 4.28 s |
| P3 | `Backing Vocals`, middle notes | backing “ah” |
| P4 | `Backing Vocals`, lowest notes | backing “ah” |
| band | Piano / Bass / Guitar / Drums tracks | FluidSynth + GeneralUser GS |

P1 has 15 notes for 13 syllables (`body` split `bo dy`, plus two melisma `-`).
P2–P4 start at 4.28 s, when the source backing vocals enter; they are not forced
to sing the first two words.

## Rebuild

```sh
python make_voices.py
python mix_firstline.py
cd heads-engine
chimera render notes ../voices/P1.json wav/P1.wav male \
  --artic artic/P1.json --frame frames/P1.json --tele tele/P1.tele --until 18
# ... P2/P3/P4 with female/female/male
python make_motion.py
cd 3d && npx esbuild main.ts --bundle --format=esm --outfile=bundle.js --platform=browser
node capture-all.mjs                 # 1080 frames
cd .. && python render_video_3d.py   # ../somebody-to-love-3d.mp4
```

## Caveats

- This is a **working transcription**, not a publisher's score; the backing split is
  pitch-order based and approximate.
- Lyrics for P2–P4 are “ah”; they do not reproduce Queen's exact backing lyrics.
- The band is General MIDI (GeneralUser GS), not the original recording.
- The MusicXML draft has no `<lyric>` on notes; lyrics live in
  `score/lyrics-from-midi.txt`.
- The 4 s count-in at the start of `source.mid` is not part of the song and is removed.
