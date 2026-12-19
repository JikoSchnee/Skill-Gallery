"""Convert the karaoke MIDI into four time-aligned CHIMERA parts."""
import bisect
import copy
import json
from collections import defaultdict
from functools import cache
from pathlib import Path
import subprocess
import sys

import mido

ROOT = Path(__file__).resolve().parent
CLI = Path(r"S:\dsh-chimera\chimera\target\release\chimera.exe")
DURATION = 60.0
BODIES = {"P1": "male", "P2": "female", "P3": "female", "P4": "male"}
midi = mido.MidiFile(ROOT.parent / "source.mid")


def events(index):
    tick = 0
    for event in midi.tracks[index]:
        tick += event.time
        yield tick, event


tempo_ticks, tempos, tempo_seconds = [0], [500000], [0.0]
for tick, event in events(0):
    if event.type == "set_tempo":
        elapsed = mido.tick2second(tick - tempo_ticks[-1], midi.ticks_per_beat, tempos[-1])
        tempo_seconds.append(tempo_seconds[-1] + elapsed)
        tempo_ticks.append(tick)
        tempos.append(event.tempo)


def seconds(tick):
    i = bisect.bisect_right(tempo_ticks, tick) - 1
    return tempo_seconds[i] + mido.tick2second(tick - tempo_ticks[i], midi.ticks_per_beat, tempos[i])


def notes(index):
    active = defaultdict(list)
    result = []
    for tick, event in events(index):
        if event.type not in ("note_on", "note_off"):
            continue
        key = event.channel, event.note
        if event.type == "note_on" and event.velocity:
            active[key].append(tick)
        elif active[key]:
            start = active[key].pop(0)
            result.append((start, tick, event.note))
    return sorted(result)


@cache
def syllables(text):
    raw = subprocess.check_output([str(CLI), "syllables", text], encoding="utf-8")
    return json.loads(raw)


def continuation(previous):
    return dict(text="~", onset=[], nucleus=copy.deepcopy(previous["nucleus"]), coda=[],
                melisma=True, wordEnd=True, phraseEnd=False)


def main():
    extra_only = "--extra-only" in sys.argv
    origin = seconds(notes(3)[0][0])
    lead = notes(6)
    starts = [note[0] for note in lead]
    markers = {tick: event.text for tick, event in events(2)
               if event.type in ("text", "lyrics") and not event.text.startswith("@")}
    word_groups = []
    for index, tick in enumerate(starts):
        text = markers.get(tick, "").strip().strip("/\\").strip()
        if text:
            word_groups.append((index, text))
    lead_syllables = [syllables("ah")[0]] * len(lead)
    for (start, word), (stop, _) in zip(word_groups, word_groups[1:] + [(len(lead), "")]):
        if seconds(starts[start]) >= origin + DURATION:
            break
        items = copy.deepcopy(syllables(word))
        if len(items) < stop - start:
            items.extend(continuation(items[-1]) for _ in range(stop - start - len(items)))
        lead_syllables[start:stop] = items[:stop - start]

    # Combine the two polyphonic backing tracks and assign each chord's low/middle/high
    # pitches to the three monophonic synth voices. Humanized MIDI onsets stay intact.
    clusters = []
    for note in sorted(notes(7) + notes(8)):
        if seconds(note[0]) >= origin + DURATION:
            break
        if not clusters or note[0] - clusters[-1][0][0] > 22:
            clusters.append([])
        clusters[-1].append(note)
    parts = {"P1": list(zip(lead, lead_syllables)), "P2": [], "P3": [], "P4": []}
    extra = defaultdict(list)
    for group in clusters:
        unique = {note[2]: note for note in group}
        tones = sorted(unique)
        if len(tones) >= 3:
            selected = zip(("P4", "P3", "P2"), (tones[0], tones[(len(tones)-1)//2], tones[-1]))
        elif len(tones) == 2:
            selected = zip(("P4", "P2"), tones)
        else:
            selected = [("P2" if tones[0] >= 67 else "P4", tones[0])]
        selected = list(selected)
        foreground = {pitch for _, pitch in selected}
        additional = [(f"H{i + 1}", pitch) for i, pitch in
                      enumerate(pitch for pitch in tones if pitch not in foreground)]
        for pid, pitch in selected + additional:
            note = unique[pitch]
            i = bisect.bisect_left(starts, note[0])
            nearby = min(range(max(0, i - 1), min(len(starts), i + 1)),
                         key=lambda k: abs(starts[k] - note[0]))
            track = extra[pid] if pid.startswith("H") else parts[pid]
            if note[0] < 5800 and abs(starts[nearby] - note[0]) <= 30:
                syl = copy.deepcopy(lead_syllables[nearby])
                if not track and syl.get("melisma"):
                    syl = syllables("ah")[0]
            else:
                syl = syllables("ah")[0]
            track.append((note, syl))

    if not extra_only:
        for directory in ("wav", "artic", "frames", "tele", "../voices"):
            (ROOT / directory).mkdir(exist_ok=True)
    else:
        parts = extra

    for pid, items in parts.items():
        melody = {"bpm": 60.0, "t0": 0.0, "lyrics": "", "notes": [], "syllables": []}
        cursor = 0.0
        for i, ((tick, off, pitch), syl) in enumerate(items):
            start = seconds(tick) - origin
            if start >= DURATION:
                break
            end = min(seconds(off) - origin, DURATION)
            if i + 1 < len(items):
                end = min(end, seconds(items[i + 1][0][0]) - origin)
            if end <= max(start, cursor):
                continue
            if start > cursor:
                melody["notes"].append([0, start - cursor])
            melody["notes"].append([pitch, end - max(start, cursor)])
            melody["syllables"].append(syl)
            cursor = end
        if cursor < DURATION:
            melody["notes"].append([0, DURATION - cursor])
        melody["lyrics"] = " ".join(syl["text"] for syl in melody["syllables"])
        path = ROOT.parent / "voices" / f"{pid}.json"
        path.write_text(json.dumps(melody, ensure_ascii=False), encoding="utf-8")
        if extra_only:
            pitches = sorted(note[0] for note in melody["notes"] if note[0])
            body = "female" if pitches[len(pitches) // 2] >= 62 else "male"
            exports = []
        else:
            body = BODIES[pid]
            exports = ["--artic", f"artic/{pid}.json", "--frame", f"frames/{pid}.json",
                       "--tele", f"tele/{pid}.tele"]
        subprocess.run([str(CLI), "render", "notes", str(path), f"wav/{pid}", body,
                        *exports, "--until", str(DURATION)], cwd=ROOT, check=True)

    if extra_only:
        return
    for body in sorted(set(BODIES.values())):
        subprocess.run([str(CLI), "render", "rest", f"rest-{body}.json", body], cwd=ROOT, check=True)


if __name__ == "__main__":
    main()
