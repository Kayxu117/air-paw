// 从 GLB 中提取第一张内嵌贴图，用于识别花色（命名依据）。
import fs from 'node:fs';
import path from 'node:path';
function readGLB(file) {
  const buf = fs.readFileSync(file);
  const len = buf.readUInt32LE(8);
  let off = 12, json = null, bin = null;
  while (off < len) {
    const l = buf.readUInt32LE(off), t = buf.toString('ascii', off + 4, off + 8);
    if (t === 'JSON') json = JSON.parse(buf.toString('utf8', off + 8, off + 8 + l).replace(/\0+$/, '').trim());
    else if (t === 'BIN\0') bin = buf.subarray(off + 8, off + 8 + l);
    off += 8 + l;
  }
  return { json, bin };
}
const dir = process.argv[2], out = process.argv[3];
fs.mkdirSync(out, { recursive: true });
const files = fs.readdirSync(dir, { recursive: true }).filter(f => f.toLowerCase().endsWith('.glb'));
for (const f of files.sort()) {
  try {
    const { json: g, bin } = readGLB(path.join(dir, f));
    const img = g.images?.[0];
    const view = g.bufferViews?.[img?.bufferView];
    if (!view || !bin) { console.log(f, 'NO IMAGE'); continue; }
    const ext = (img.mimeType || 'image/png').includes('jpeg') ? 'jpg' : 'png';
    const name = path.basename(f, '.glb') + '.' + ext;
    fs.writeFileSync(path.join(out, name), bin.subarray(view.byteOffset || 0, (view.byteOffset || 0) + view.byteLength));
    console.log('OK', name);
  } catch (e) { console.log(f, 'ERR', e.message); }
}
