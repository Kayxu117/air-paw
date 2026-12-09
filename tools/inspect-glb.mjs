// 解析 GLB 容器：读出 JSON chunk，统计动画/蒙皮/节点/尺寸，不依赖外部库。
import fs from 'node:fs';
import path from 'node:path';

function readGLB(file) {
  const buf = fs.readFileSync(file);
  if (buf.toString('ascii', 0, 4) !== 'glTF') throw new Error('not glb');
  const len = buf.readUInt32LE(8);
  let off = 12, json = null;
  while (off < len) {
    const chunkLen = buf.readUInt32LE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    if (type === 'JSON') {
      json = JSON.parse(buf.toString('utf8', off + 8, off + 8 + chunkLen).replace(/\0+$/, '').trim());
      break;
    }
    off += 8 + chunkLen;
  }
  return json;
}

function bbox(g) {
  let min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const acc = g.accessors || [];
  for (const m of g.meshes || []) for (const p of m.primitives || []) {
    const a = acc[p.attributes?.POSITION];
    if (!a?.min || !a?.max) continue;
    for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], a.min[i]); max[i] = Math.max(max[i], a.max[i]); }
  }
  return min.every(Number.isFinite) ? { min, max, size: max.map((v, i) => +(v - min[i]).toFixed(3)) } : null;
}

const dir = process.argv[2];
const files = fs.readdirSync(dir, { recursive: true }).filter(f => f.toLowerCase().endsWith('.glb'));
for (const f of files.sort()) {
  const full = path.join(dir, f);
  try {
    const g = readGLB(full);
    const anims = (g.animations || []).map(a => a.name || '(unnamed)');
    const skins = (g.skins || []).length;
    const joints = (g.skins || []).reduce((s, k) => s + (k.joints || []).length, 0);
    const meshes = (g.meshes || []).length;
    const nodes = (g.nodes || []).length;
    const box = bbox(g);
    console.log(JSON.stringify({
      file: f, kb: Math.round(fs.statSync(full).size / 1024),
      meshes, nodes, skins, joints, animations: anims.length,
      clipNames: anims, bboxSize: box?.size, bboxMin: box?.min,
    }));
  } catch (e) {
    console.log(JSON.stringify({ file: f, error: e.message }));
  }
}
