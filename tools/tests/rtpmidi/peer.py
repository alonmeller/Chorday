import socket, struct, time, sys
HOST = '127.0.0.1'; PORT = 15004
ctl = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); ctl.settimeout(2)
dat = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); dat.settimeout(2)
TOKEN = 0x12345678; SSRC = 0x0A0B0C0D
ok = True
def check(cond, msg):
    global ok
    print(('ok   ' if cond else 'FAIL ') + msg)
    if not cond: ok = False

inv = struct.pack('>HHIII', 0xFFFF, 0x494E, 2, TOKEN, SSRC) + b'TestMac\x00'
ctl.sendto(inv, (HOST, PORT))
r, _ = ctl.recvfrom(2048)
sig, cmd, ver, tok, rssrc = struct.unpack('>HHIII', r[:16])
check(sig == 0xFFFF and cmd == 0x4F4B and ver == 2 and tok == TOKEN, 'control invitation accepted, token echoed')
check(r[16:].rstrip(b'\x00') == b'chorday', 'our name in the reply: %r' % r[16:])
dat.sendto(inv, (HOST, PORT + 1))
r, _ = dat.recvfrom(2048)
sig, cmd, ver, tok, rssrc2 = struct.unpack('>HHIII', r[:16])
check(cmd == 0x4F4B and tok == TOKEN and rssrc2 == rssrc, 'data invitation accepted, same ssrc')

# clock sync
ts1 = 123456789
dat.sendto(struct.pack('>HHIB3xQQQ', 0xFFFF, 0x434B, SSRC, 0, ts1, 0, 0), (HOST, PORT + 1))
r, _ = dat.recvfrom(2048)
sig, cmd, s, count, a, b, c = struct.unpack('>HHIB3xQQQ', r[:36])
check(cmd == 0x434B and count == 1 and a == ts1 and s == rssrc, 'sync answered with count 1 and our timestamp kept')

# notes from the phone
got = []
dat.settimeout(1.5)
try:
    while len(got) < 3:
        r, _ = dat.recvfrom(2048)
        if r[0] == 0x80: got.append(r)
except socket.timeout:
    pass
check(len(got) == 3, 'three MIDI packets arrived (%d)' % len(got))
if len(got) == 3:
    p = got[0]
    check(p[1] == 0x61 and struct.unpack('>I', p[8:12])[0] == rssrc, 'RTP header: payload type 0x61, sender ssrc')
    check(p[12] == 11 and p[13:24] == bytes([0x90, 60, 100, 0, 0x90, 64, 100, 0, 0x90, 67, 100]), 'chord as three note-ons with zero delta times: %s' % p[12:].hex())
    check(got[1][12] == 3 and got[1][13:16] == bytes([0x80, 60, 0]), 'note off')
    seq0 = struct.unpack('>H', got[0][2:4])[0]; seq1 = struct.unpack('>H', got[1][2:4])[0]
    check(seq1 == (seq0 + 1) & 0xFFFF, 'sequence numbers count up')
    big = got[2]
    L = ((big[12] & 0x0F) << 8) | big[13]
    check(big[12] & 0x80 and L == 8 * 3 + 7 and len(big) == 14 + L, 'long list uses the two-byte length (%d)' % L)

# MIDI clock at 120 bpm: start, then ticks; mix in notes with running status and long delta times
seq = 100
def rtp(midi_list, z=False):
    global seq
    seq += 1
    n = len(midi_list)
    flags = (0x20 if z else 0)
    hdr = struct.pack('>BBHII', 0x80, 0x61, seq, int(time.time() * 10000) & 0xFFFFFFFF, SSRC)
    if n > 15: return hdr + bytes([0x80 | flags | (n >> 8), n & 0xFF]) + midi_list
    return hdr + bytes([flags | n]) + midi_list
dat.sendto(rtp(bytes([0xFA])), (HOST, PORT + 1))
t = time.perf_counter()
for i in range(49):
    if i == 10:   # tick in the middle of other traffic, with running status and a 2-byte delta
        pkt = rtp(bytes([0x90, 60, 64, 0x00, 62, 64, 0x81, 0x00, 0xF8, 0x00, 0x80, 60, 0]))
    elif i == 20: # leading delta time (Z flag) and a sysex to skip
        pkt = rtp(bytes([0x05, 0xF0, 0x7E, 0x00, 0xF7, 0x00, 0xF8]), z=True)
    elif i == 30: # long form header
        pkt = rtp(bytes([0xB0, 1, 0]) + b''.join(bytes([0x00, 0xB0, 1, k]) for k in range(1, 6)) + bytes([0x00, 0xF8]))
    else:
        pkt = rtp(bytes([0xF8]))
    dat.sendto(pkt, (HOST, PORT + 1))
    t += 60.0 / 120 / 24
    time.sleep(max(0, t - time.perf_counter()))
dat.sendto(rtp(bytes([0xFC])), (HOST, PORT + 1))
# garbage must be ignored
dat.sendto(b'\x80\x61', (HOST, PORT + 1)); dat.sendto(b'\xff\xff\x49', (HOST, PORT)); dat.sendto(bytes(40), (HOST, PORT + 1))
time.sleep(1.3)
# receiver feedback should have come back on the control port
ctl.settimeout(1.2)
last = None
try:
    while True:
        last, _ = ctl.recvfrom(2048)
except socket.timeout:
    pass
check(last is not None and last[:4] == b'\xff\xffRS' and struct.unpack('>H', last[8:10])[0] == seq, 'receiver feedback names the last packet')
ctl.sendto(struct.pack('>HHIII', 0xFFFF, 0x4259, 2, TOKEN, SSRC), (HOST, PORT))
time.sleep(0.3)
sys.exit(0 if ok else 1)
