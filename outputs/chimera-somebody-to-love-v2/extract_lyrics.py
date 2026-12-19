#!/usr/bin/env python3
"""Extract the karaoke lyric/text track from source.mid as a readable working file."""

from __future__ import annotations

import struct
from pathlib import Path

HERE = Path(__file__).resolve().parent
SRC = HERE.parent / "chimera-somebody-to-love" / "source.mid"
OUT = HERE / "score" / "lyrics-from-midi.txt"


def var_len(data: bytes, i: int) -> tuple[int, int]:
    v = 0
    while True:
        b = data[i]
        i += 1
        v = (v << 7) | (b & 0x7F)
        if not b & 0x80:
            return v, i


def seconds_at(tick: int, tempo: list[tuple[int, float]], div: int) -> float:
    t, bpm = 0, 120.0
    sec = 0.0
    for at, value in tempo:
        if at >= tick:
            break
        sec += (at - t) / div * 60.0 / bpm
        t, bpm = at, value
    return sec + (tick - t) / div * 60.0 / bpm


def main() -> None:
    data = SRC.read_bytes()
    _, _, ntrk, div = struct.unpack(">IHHH", data[4:14])
    i = 14
    events: list[tuple[int, str]] = []
    tempo: list[tuple[int, float]] = []
    for ti in range(ntrk):
        ln = struct.unpack(">I", data[i + 4:i + 8])[0]
        j, end = i + 8, i + 8 + ln
        tick = 0
        status = 0
        while j < end:
            dt, j = var_len(data, j)
            tick += dt
            b = data[j]
            if b == 0xFF:
                j += 1
                typ = data[j]
                j += 1
                mlen, j = var_len(data, j)
                payload = data[j:j + mlen]
                j += mlen
                if typ == 0x51 and len(payload) == 3:
                    tempo.append((tick, 60_000_000 / int.from_bytes(payload, "big")))
                elif typ == 0x01 and ti == 2:
                    events.append((tick, payload.decode("utf-8", "replace")))
            elif b in (0xF0, 0xF7):
                j += 1
                mlen, j = var_len(data, j)
                j += mlen
            else:
                if b & 0x80:
                    status = b
                    j += 1
                hi = status & 0xF0
                j += 1 if hi in (0xC0, 0xD0) else 2
        i = end

    tempo.sort()
    lines: list[str] = []
    for tick, text in events:
        if text.startswith("@"):
            continue
        sec = seconds_at(tick, tempo, div)
        if text.startswith("\\"):
            lines.append("")
            text = text[1:]
        elif text.startswith("/"):
            text = text[1:]
        text = text.strip()
        if text:
            lines.append(f"{sec:7.2f}  {text}")

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"-> {OUT}  {len(events)} events, {len(lines)} text lines")


if __name__ == "__main__":
    main()
