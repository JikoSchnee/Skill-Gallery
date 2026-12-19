import sys, struct

def vlq(data, i):
    v = 0
    while True:
        b = data[i]; i += 1
        v = (v << 7) | (b & 0x7F)
        if not b & 0x80:
            return v, i

def info(path):
    data = open(path, 'rb').read()
    assert data[:4] == b'MThd'
    _, fmt, ntrk, div = struct.unpack('>IHHH', data[4:14])
    print('format', fmt, 'tracks', ntrk, 'division', div)
    i = 14
    for ti in range(ntrk):
        assert data[i:i+4] == b'MTrk', (i, data[i:i+4])
        ln = struct.unpack('>I', data[i+4:i+8])[0]
        j = i + 8; end = j + ln
        tick = 0; status = 0; name = ''; inst = ''; prog = None; notes = []; tempo = None
        while j < end:
            dt, j = vlq(data, j); tick += dt
            b = data[j]
            if b == 0xFF:
                j += 1; typ = data[j]; j += 1
                mlen, j = vlq(data, j); payload = data[j:j+mlen]; j += mlen
                if typ == 0x03: name = payload.decode('utf-8', 'replace')
                elif typ == 0x04: inst = payload.decode('utf-8', 'replace')
                elif typ == 0x51: tempo = int.from_bytes(payload, 'big')
            elif b in (0xF0, 0xF7):
                j += 1; mlen, j = vlq(data, j); j += mlen
            else:
                if b & 0x80:
                    status = b; j += 1
                hi = status & 0xF0
                if hi in (0xC0, 0xD0):
                    if hi == 0xC0: prog = data[j]
                    j += 1
                else:
                    d1 = data[j]; d2 = data[j+1]; j += 2
                    if hi == 0x90 and d2 > 0:
                        notes.append((tick, d1, d2))
        print(f'track {ti:2d}: {name!r:24} inst={inst!r:18} prog={prog} notes={len(notes)}', end='')
        if notes:
            print(f' pitch={min(n[1] for n in notes)}..{max(n[1] for n in notes)} first_tick={notes[0][0]}')
        else:
            print()
        i = end

for p in sys.argv[1:]:
    info(p)
