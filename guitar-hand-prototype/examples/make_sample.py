"""Regenerate the original GP5 sample with PyGuitarPro 0.11."""
from pathlib import Path

from guitarpro import models, write

# One quarter note per entry. Strings follow the printed six-line tab.
BARS = (
    ((3, 2, "index"), (3, 4, None), (2, 3, "middle"), (1, 0, None)),
    ((2, 7, "index"), (2, 9, None), (1, 8, None), None),
    ((3, 10, "index"), (3, 12, None), (2, 11, "middle"), (1, 0, None)),
    ((2, 2, "index"), (3, 4, None), (3, 2, "index"), None),
)

song = models.Song(title="Position Shifts", tempo=100)
track = song.tracks[0]
track.name = "Guitar"
track.measures.clear()
song.measureHeaders.clear()
for number, events in enumerate(BARS, 1):
    header = models.MeasureHeader(number=number, start=960 + (number - 1) * 3840)
    song.measureHeaders.append(header)
    measure = models.Measure(track, header)
    track.measures.append(measure)
    voice = measure.voices[0]
    for offset, event in enumerate(events):
        beat = models.Beat(voice, start=header.start + offset * 960)
        voice.beats.append(beat)
        if event is None:
            beat.status = models.BeatStatus.rest
            continue
        string, fret, finger = event
        beat.status = models.BeatStatus.normal
        note = models.Note(beat, value=fret, string=string, type=models.NoteType.normal)
        if finger:
            note.effect.leftHandFinger = getattr(models.Fingering, finger)
        beat.notes.append(note)
write(song, str(Path(__file__).with_name("position-shifts.gp5")), version=(5, 1, 0))
