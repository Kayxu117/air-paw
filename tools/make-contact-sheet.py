# 纯标准库：PNG 解码 + 拼 5 列联系表，用于目视识别 14 只猫的花色。
import struct, zlib, os, sys
def read_png(p):
    d = open(p, 'rb').read(); assert d[:8] == b'\x89PNG\r\n\x1a\n'
    off = 8; idat = b''; w = h = bd = ct = None
    while off < len(d):
        n = struct.unpack('>I', d[off:off+4])[0]; typ = d[off+4:off+8]; data = d[off+8:off+8+n]; off += 12+n
        if typ == b'IHDR': w, h, bd, ct, _, _, il = struct.unpack('>IIBBBBB', data); assert bd == 8 and il == 0
        elif typ == b'IDAT': idat += data
        elif typ == b'IEND': break
    raw = zlib.decompress(idat); ch = {0:1, 2:3, 4:2, 6:4}[ct]; stride = w*ch
    rows = []; prev = bytearray(stride); pos = 0
    def paeth(a,b,c):
        p = a+b-c; pa,pb,pc = abs(p-a),abs(p-b),abs(p-c)
        return a if pa<=pb and pa<=pc else b if pb<=pc else c
    for y in range(h):
        ft = raw[pos]; pos += 1; line = bytearray(raw[pos:pos+stride]); pos += stride
        for i in range(stride):
            a = line[i-ch] if i >= ch else 0; b = prev[i]; c = prev[i-ch] if i >= ch else 0
            if ft == 1: line[i] = (line[i]+a)&255
            elif ft == 2: line[i] = (line[i]+b)&255
            elif ft == 3: line[i] = (line[i]+((a+b)//2))&255
            elif ft == 4: line[i] = (line[i]+paeth(a,b,c))&255
        rows.append(bytes(line)); prev = line
    return w, h, ch, rows
def write_png(p, w, h, rows):
    raw = b''.join(b'\x00'+r for r in rows)
    def chunk(t, d): return struct.pack('>I', len(d))+t+d+struct.pack('>I', zlib.crc32(t+d)&0xffffffff)
    out = b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0))+chunk(b'IDAT', zlib.compress(raw, 6))+chunk(b'IEND', b'')
    open(p, 'wb').write(out)
src, out = sys.argv[1], sys.argv[2]
files = sorted(f for f in os.listdir(src) if f.endswith('.png'))
TW, TH, cols = 240, 240, 5
rows_n = (len(files)+cols-1)//cols
canvas = [bytearray(b'\xf5\xf0\xe8'*(TW*cols)) for _ in range(TH*rows_n)]
for idx, f in enumerate(files):
    w, h, ch, src_rows = read_png(os.path.join(src, f))
    scale = min((TW-8)/w, (TH-8)/h)
    nw, nh = max(1, int(w*scale)), max(1, int(h*scale))
    ox = (idx % cols)*TW + (TW-nw)//2; oy = (idx//cols)*TH + (TH-nh)//2
    for y in range(nh):
        sy = min(h-1, int(y/scale))
        srow = src_rows[sy]
        crow = canvas[oy+y]
        for x in range(nw):
            sx = min(w-1, int(x/scale))
            si = sx*ch
            r,g,b = srow[si], srow[si+1], srow[si+2]
            if ch == 4:
                a = srow[si+3]/255
                r,g,b = int(r*a+245*(1-a)), int(g*a+240*(1-a)), int(b*a+232*(1-a))
            di = (ox+x)*3
            crow[di:di+3] = bytes((r,g,b))
write_png(out, TW*cols, TH*rows_n, canvas)
print('sheet:', out, 'size', TW*cols, TH*rows_n, 'files', len(files))
print('order:', ' | '.join(f.replace('.png','') for f in files))
