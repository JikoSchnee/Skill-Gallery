# Somebody to Love — MusicXML working draft

Source: `../chimera-somebody-to-love/source.mid` (15-track karaoke MIDI).
Generated for internal work only; **not a publisher's score** and not for redistribution.

## Files

| File | What it is |
|---|---|
| `somebody-source.musicxml` | Full song, 12 parts, 129 measures, from `source.mid` |
| `somebody-first60.musicxml` | First 23 measures (≈60.04 s at the MIDI tempo map), 12 parts |
| `lyrics-from-midi.txt` | 451 karaoke text events with tempo-correct timestamps |
| `../audio/band.wav` | 60 s band render from Piano/Bass/Guitar/Drums tracks (FluidSynth + GeneralUser GS) |
| `../midi/somebody-band.mid` | Instrument-only MIDI used for the band render |

## What is preserved

- Note pitches / durations, track names, instrument programs.
- Tempo map (58 → 69 → 100 BPM in the first minute).
- 12 parts:
  - Piano (2 tracks merged into separate parts)
  - Bass
  - Guitar (multiple tracks)
  - Vocal
  - Backing Vocals (2 parts)
  - Drums

## What the MIDI → MusicXML conversion loses

1. **No `<lyric>` attached to notes.** The source MIDI stores karaoke words as
   text meta events on a separate "Words" track, not as lyric events on the vocal
   notes. They are exported separately in `lyrics-from-midi.txt`.
2. **Vocal tracks are not SATB.** There is one `Vocal` part and two polyphonic
   `Backing Vocals` parts; they still need to be split into P1–P4.
3. **No articulations / slurs / precise beaming.** Fine for timing and pitch
   reference, not for a print-quality score.
4. Duplicate Piano/Guitar tracks remain as separate parts; they should be merged
   or muted when arranging.

## Consequence

`musicxml_to_chimera.py` currently **skips the Vocal/Backing parts** because they
have no `<lyric>` nodes. The next step is either:

- attach the text events to the Vocal notes and split the backing parts into
  P2/P3/P4; or
- keep this as the timing/instrument reference and write the four vocal lines
  from the old 60 BPM arrangement.

The band render is already available; the four-voice render and video will start
only after the vocal parts have lyrics and a clean SATB split.
