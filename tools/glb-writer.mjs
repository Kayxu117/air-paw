/**
 * 最小 GLB（glTF 2.0 二进制）写入器。
 *
 * 只实现本项目需要的东西：带顶点色的三角网格 + 节点层级 + TRS/缩放关键帧动画。
 * 不依赖 GLTFExporter（它在 Node 下会用到 FileReader / canvas，且只为少量图元服务）。
 *
 * 用法：
 *   const glb = new GlbBuilder();
 *   const accessor = glb.addAccessor(positions, 'VEC3', FLOAT, glb.ARRAY_BUFFER, true);
 *   const bytes = glb.build({ nodes, meshes, animations });
 */

export const FLOAT = 5126;
export const UNSIGNED_INT = 5125;

const COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const TARGET_ARRAY_BUFFER = 34962;
const TARGET_ELEMENT_ARRAY_BUFFER = 34963;

export class GlbBuilder {
  constructor() {
    this.chunks = [];
    this.byteLength = 0;
    this.bufferViews = [];
    this.accessors = [];
    this.ARRAY_BUFFER = TARGET_ARRAY_BUFFER;
    this.ELEMENT_ARRAY_BUFFER = TARGET_ELEMENT_ARRAY_BUFFER;
  }

  /** 写入一段字节，返回在 BIN chunk 内的偏移；每段起点按 4 字节对齐 */
  pushBytes(bytes) {
    const pad = (4 - (this.byteLength % 4)) % 4;
    if (pad) { this.chunks.push(new Uint8Array(pad)); this.byteLength += pad; }
    const offset = this.byteLength;
    this.chunks.push(bytes);
    this.byteLength += bytes.byteLength;
    return { offset, length: bytes.byteLength };
  }

  /**
   * 注册一个 accessor。
   * @param {TypedArray} array 顶点/索引数据
   * @param {'SCALAR'|'VEC2'|'VEC3'|'VEC4'} type
   * @param {number} componentType FLOAT / UNSIGNED_INT
   * @param {number} target ARRAY_BUFFER / ELEMENT_ARRAY_BUFFER（0 表示不写）
   * @param {boolean} withBounds POSITION 必须带 min/max
   */
  addAccessor(array, type, componentType, target = 0, withBounds = false) {
    const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
    const { offset, length } = this.pushBytes(bytes);
    const viewIndex = this.bufferViews.length;
    this.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: length, ...(target ? { target } : {}) });

    const components = COMPONENTS[type];
    const accessor = { bufferView: viewIndex, componentType, count: array.length / components, type };

    if (withBounds) {
      const min = new Array(components).fill(Infinity);
      const max = new Array(components).fill(-Infinity);
      for (let i = 0; i < array.length; i++) {
        const slot = i % components;
        min[slot] = Math.min(min[slot], array[i]);
        max[slot] = Math.max(max[slot], array[i]);
      }
      accessor.min = min;
      accessor.max = max;
    }

    this.accessors.push(accessor);
    return this.accessors.length - 1;
  }

  /** 组装 GLB：12 字节头 + JSON chunk + BIN chunk */
  build({ nodes, meshes, materials, animations = [], scene = 0 }) {
    const json = {
      asset: { version: '2.0', generator: 'air-paw procedural cat' },
      scene,
      scenes: [{ nodes: [0] }],
      nodes,
      meshes,
      materials,
      accessors: this.accessors,
      bufferViews: this.bufferViews,
      buffers: [{ byteLength: this.byteLength }],
    };
    if (animations.length) json.animations = animations;

    const jsonBytes = new TextEncoder().encode(JSON.stringify(json));
    const jsonPad = (4 - (jsonBytes.length % 4)) % 4;

    const total = 12 + 8 + jsonBytes.length + jsonPad + 8 + this.byteLength;
    const out = new Uint8Array(total);
    const view = new DataView(out.buffer);

    view.setUint32(0, 0x46546c67, true);   // 'glTF'
    view.setUint32(4, 2, true);            // version
    view.setUint32(8, total, true);        // total length

    let at = 12;
    view.setUint32(at, jsonBytes.length + jsonPad, true);
    view.setUint32(at + 4, 0x4e4f534a, true); // 'JSON'
    at += 8;
    out.set(jsonBytes, at);
    at += jsonBytes.length;
    for (let i = 0; i < jsonPad; i++) out[at++] = 0x20; // 空格补齐

    view.setUint32(at, this.byteLength, true);
    view.setUint32(at + 4, 0x004e4942, true); // 'BIN\0'
    at += 8;
    for (const chunk of this.chunks) { out.set(chunk, at); at += chunk.byteLength; }

    return out;
  }
}
