#!/usr/bin/env python3
"""Extract the band tracks from the karaoke MIDI, leaving vocals out.

Track map in source.mid:
  0 tempo/meta, 1 Soft Karaoke, 2 Words
  3 Piano, 4 Bass, 5 Guitar, 6 Vocal, 7-8 Backing Vocals
  9-11 Guitar, 12 Drums, 13 Guitar, 14 Piano

Writes a format-1 MIDI with the tempo track plus 3/4/5/9/10/11/12/13/14.
"""

from __future__ import annotations

import struct
from pathlib import Path

HERE = Path(__file__).resolve().parent
SRC = HERE.parent / "chimera-somebody-to-love" / "source.mid"
OUT = HERE / "midi" / "somebody-band.mid"
KEEP = [0, 3, 4, 5, 9, 10, 11, 12, 13, 14]


def chunks(data: bytes) -> list[bytes]:
    assert data[:4] == b"MThd"
    _, fmt, ntrk, div = struct.unpack(">IHHH", data[4:14])
    assert fmt == 1, fmt
    assert div == 240, div
    out, i = [], 14
    for _ in range(ntrk):
        assert data[i:i + 4] == b"MTrk", (i, data[i:i + 4])
        ln = struct.unpack(">I", data[i + 4:i + 8])[0]
        out.append(data[i:i + 8 + ln])
        i += 8 + ln
    assert i == len(data), (i, len(data))
    return out


def main() -> None:
    data = SRC.read_bytes()
    tr = chunks(data)
    chosen = [tr[i] for i in KEEP]
    header = b"MThd" + struct.pack(">IHHH", 6, 1, len(chosen), 240)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_bytes(header + b"".join(chosen))
    print(f"-> {OUT}  {OUT.stat().st_size} bytes, {len(chosen)} tracks")


if __name__ == "__main__":
    main()
