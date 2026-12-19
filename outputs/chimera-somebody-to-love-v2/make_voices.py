#!/usr/bin/env python3
"""Build four 22 s CHIMERA voice JSONs from the first line of source.mid.

Uses absolute seconds as the CHIMERA beat grid (BPM 60 -> 1 beat == 1 second),
so the variable-tempo source MIDI and the FluidSynth band stay aligned.
"""

from __future__ import annotations

import json
import struct
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
SRC = HERE.parent / "chimera-somebody-to-love" / "source.mid"
OUT = HERE / "voices"
DURATION = 18.0
START = 4.0
LEAD = ["Can", "a", "ny", "bo", "dy", "find", "me", "so", "me", "bo", "dy", "to", "love"]


def vlq(data: bytes, i: int):
    v = 0
    while True:
        b = data[i]
        i += 1
        v = (v << 7) | (b & 0x7F)
        if not b & 0x80:
            return v, i


def read_midi(path: Path):
    data = path.read_bytes()
    _, _, ntrk, div = struct.unpack(">IHHH", data[4:14])
    tracks = []
    i = 14
    for _ in range(ntrk):
        ln = struct.unpack(">I", data[i + 4:i + 8])[0]
        j, end = i + 8, i + 8 + ln
        tick = 0
        status = 0
        tempos = []
        notes = []
        live = defaultdict(list)
        name = ""
        while j < end:
            dt, j = vlq(data, j)
            tick += dt
            b = data[j]
            if b == 0xFF:
                j += 1
                typ = data[j]
                j += 1
                mlen, j = vlq(data, j)
                payload = data[j:j + mlen]
                j += mlen
                if typ == 0x03:
                    name = payload.decode("utf-8", "replace")
                elif typ == 0x51 and len(payload) == 3:
                    tempos.append((tick, 60_000_000 / int.from_bytes(payload, "big")))
            elif b in (0xF0, 0xF7):
                j += 1
                mlen, j = vlq(data, j)
                j += mlen
            else:
                if b & 0x80:
                    status = b
                    j += 1
                hi = status & 0xF0
                if hi in (0xC0, 0xD0):
                    j += 1
                    continue
                d1, d2 = data[j], data[j + 1]
                j += 2
                if hi == 0x90 and d2 > 0:
                    live[d1].append((tick, d2))
                elif hi == 0x80 or (hi == 0x90 and d2 == 0):
                    if live[d1]:
                        on, vel = live[d1].pop(0)
                        notes.append((on, tick - on, d1, vel))
        tracks.append({"name": name, "tempos": tempos, "notes": notes})
        i = end
    return tracks, div


def seconds_map(tempos):
    tempos = sorted(tempos)

    def at(tick, div):
        t, bpm, sec = 0, 120.0, 0.0
        for pos, value in tempos:
            if pos >= tick:
                break
            sec += (pos - t) / div * 60.0 / bpm
            t, bpm = pos, value
        return sec + (tick - t) / div * 60.0 / bpm

    return at


def main() -> None:
    tracks, div = read_midi(SRC)
    at = seconds_map(tracks[0]["tempos"])

    def timed(index):
        out = []
        for on, dur, pitch, vel in tracks[index]["notes"]:
            s = at(on, div) - START
            e = at(on + dur, div) - START
            if e <= 0:
                continue
            s, e = max(0.0, s), min(DURATION, e)
            if s < DURATION and e > s:
                out.append((s, e, pitch, vel))
        return sorted(out)

    lead = timed(6)
    backing = timed(7) + timed(8)
    print("lead notes", len(lead), "backing notes", len(backing))

    # group backing notes by near-identical onset (50 ms)
    clusters = []
    for n in sorted(backing):
        if not clusters or n[0] - clusters[-1][0][0] > 0.05:
            clusters.append([n])
        else:
            clusters[-1].append(n)

    voices = {"P2": [], "P3": [], "P4": []}
    for group in clusters:
        by_pitch = sorted({n[2]: n for n in group}.values(), key=lambda n: n[2])
        if len(by_pitch) >= 3:
            assign = [("P4", by_pitch[0]), ("P3", by_pitch[len(by_pitch) // 2]), ("P2", by_pitch[-1])]
        elif len(by_pitch) == 2:
            assign = [("P4", by_pitch[0]), ("P2", by_pitch[1])]
        else:
            assign = [("P2", by_pitch[0])]
        for pid, (s, e, pitch, vel) in assign:
            voices[pid].append((s, e, pitch))

    def monophonic(items):
        items = sorted(items)
        out = []
        for s, e, p in items:
            if out and s < out[-1][1]:
                out[-1] = (out[-1][0], max(out[-1][1], s), out[-1][2])
            out.append((s, e, p))
        # remove duplicate overlaps, keep the later note
        clean = []
        for s, e, p in out:
            if clean and s < clean[-1][1]:
                clean[-1] = (clean[-1][0], min(clean[-1][1], s), clean[-1][2])
            clean.append((s, e, p))
        return [(s, e, p) for s, e, p in clean if e > s + 0.02]

    # P1 lead, monophonic
    p1 = monophonic([(s, e, p) for s, e, p, _ in lead])

    def to_json(seq, lyrics):
        notes = []
        t = 0.0
        for s, e, p in seq:
            if s > t + 0.02:
                notes.append([0, round(s - t, 3)])
                t = s
            notes.append([p, round(max(0.05, e - s), 3)])
            t = e
        if t < DURATION:
            notes.append([0, round(DURATION - t, 3)])
        return {"bpm": 60.0, "t0": 0.0, "lyrics": lyrics, "notes": notes}

    OUT.mkdir(parents=True, exist_ok=True)
    p1_lyrics = LEAD[:len(p1)] + ["-"] * max(0, len(p1) - len(LEAD))
    if len(p1) > len(LEAD):
        print("warning: lead has more notes than syllables; extra -> -")
    (OUT / "P1.json").write_text(json.dumps(to_json(p1, " ".join(p1_lyrics)), indent=1), encoding="utf-8")

    for pid in ("P2", "P3", "P4"):
        seq = monophonic(voices[pid])
        (OUT / f"{pid}.json").write_text(
            json.dumps(to_json(seq, " ".join(["ah"] * len(seq))), indent=1), encoding="utf-8"
        )
    print("wrote", OUT)
    for pid in ("P1", "P2", "P3", "P4"):
        d = json.loads((OUT / f"{pid}.json").read_text(encoding="utf-8"))
        print(pid, "notes", sum(1 for m, b in d["notes"] if m), "tokens", len(d["lyrics"].split()), "beats", round(sum(b for _, b in d["notes"]), 3))


if __name__ == "__main__":
    main()
