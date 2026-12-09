/**
 * 掌心喵 · 手绘简笔风猫模型生成器
 *
 * 产出：assets/models/cat.glb（覆盖旧模型，旧版已备份为 cat-legacy.glb）
 *
 * 设计取向（对应本轮需求：轮廓块面、比例不对、贴图色块脏）：
 *   1. 不用任何贴图，颜色全部烘到顶点色里 —— 彻底消除 256px 贴图的块状与串色；
 *   2. 分块几何（球 / 胶囊 / 锥）拼出 Q 版大头短腿，头身比 1:1.4，比旧模型更圆；
 *   3. 色块边界用带起伏的阈值刷出来，像手绘上色而不是贴图接缝；
 *   4. 面数约 8k–10k（旧模型 1.7k），轮廓足够圆润；
 *   5. 描边不写进 GLB（glTF 表达不了背面剔除），由页面端按 entry.outline 生成。
 *
 * 运行：node tools/build-cat-glb.mjs
 */
import * as THREE from '../vendor/three.module.js';
import { writeFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { GlbBuilder, FLOAT, UNSIGNED_INT } from './glb-writer.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const OUT = join(here, '..', 'assets', 'models', 'cat.glb');

// ==================== 调色板（sRGB，写入时转线性空间） ====================
const PALETTE = {
  cream: 0xf6bd8b,      // 主色奶油橘
  creamDeep: 0xd9884a,  // 头顶 / 背部深橘斑
  white: 0xfff9f0,      // 肚皮 / 口鼻 / 爪尖
  pink: 0xf3a4a6,       // 耳内 / 腮红
  nose: 0xe0777c,       // 鼻头
  ink: 0x3b2f27,        // 眼睛 / 嘴
  glint: 0xffffff,      // 眼里的高光
};

const toLinear = v => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
const linearColor = hex => [
  toLinear(((hex >> 16) & 255) / 255),
  toLinear(((hex >> 8) & 255) / 255),
  toLinear((hex & 255) / 255),
];
const COL = Object.fromEntries(Object.entries(PALETTE).map(([key, hex]) => [key, linearColor(hex)]));
const DEG = Math.PI / 180;

// ==================== 几何拼装 ====================
/**
 * 把一个图元变换到指定位置并烘上顶点色。
 * paint 可按变换后的局部坐标逐顶点换色（用来刷出不规则的手绘色块）。
 */
function addShape(list, geometry, { color, position = [0, 0, 0], rotation = [0, 0, 0], scale = [1, 1, 1], paint }) {
  geometry.deleteAttribute('uv');
  const matrix = new THREE.Matrix4().compose(
    new THREE.Vector3(...position),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)),
    new THREE.Vector3(...scale),
  );
  geometry.applyMatrix4(matrix);

  const base = COL[color];
  const positionAttr = geometry.attributes.position;
  const count = positionAttr.count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const custom = paint?.(positionAttr.getX(i), positionAttr.getY(i), positionAttr.getZ(i));
    const rgb = custom || base;
    colors[i * 3] = rgb[0];
    colors[i * 3 + 1] = rgb[1];
    colors[i * 3 + 2] = rgb[2];
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  list.push(geometry);
  return geometry;
}

/** 合并同一节点的所有图元：position / normal / color 交错存放，索引统一为 Uint32 */
function merge(geometries) {
  let vertices = 0, indices = 0;
  for (const geometry of geometries) {
    vertices += geometry.attributes.position.count;
    indices += geometry.index ? geometry.index.count : geometry.attributes.position.count;
  }

  const position = new Float32Array(vertices * 3);
  const normal = new Float32Array(vertices * 3);
  const color = new Float32Array(vertices * 3);
  const index = new Uint32Array(indices);

  let vertexOffset = 0, indexOffset = 0;
  for (const geometry of geometries) {
    const positionAttr = geometry.attributes.position;
    position.set(positionAttr.array, vertexOffset * 3);
    normal.set(geometry.attributes.normal.array, vertexOffset * 3);
    color.set(geometry.attributes.color.array, vertexOffset * 3);

    if (geometry.index) {
      for (let i = 0; i < geometry.index.count; i++) index[indexOffset++] = geometry.index.array[i] + vertexOffset;
    } else {
      for (let i = 0; i < positionAttr.count; i++) index[indexOffset++] = i + vertexOffset;
    }
    vertexOffset += positionAttr.count;
  }

  return { position, normal, color, index, vertices, triangles: indices / 3 };
}

const TAU = Math.PI * 2;

// ==================== 各部位几何 ====================
/** 头部：圆头 + 口鼻白斑 + 鼻 + 腮红 + 嘴，头顶刷出带起伏的深橘色块 */
function buildHead() {
  const parts = [];

  addShape(parts, new THREE.SphereGeometry(0.90, 44, 32), {
    scale: [1.03, 0.96, 0.98],
    color: 'cream',
    paint: (x, y, z) => {
      // 边界加入低频起伏，看起来像手绘描出的色块，而不是贴图接缝
      const edge = 0.30 + 0.12 * Math.sin(x * 3.1) + 0.08 * Math.cos(z * 2.4);
      return y > edge && z < 0.66 ? COL.creamDeep : null;
    },
  });

  // 口鼻白斑（向前凸出的贴片）
  addShape(parts, new THREE.SphereGeometry(0.42, 30, 22), {
    position: [0, -0.26, 0.64],
    scale: [1.02, 0.78, 0.64],
    color: 'white',
  });

  addShape(parts, new THREE.SphereGeometry(0.085, 18, 14), {
    position: [0, -0.07, 0.90],
    scale: [1.25, 0.85, 0.8],
    color: 'nose',
  });

  // 嘴：一条横向细胶囊
  addShape(parts, new THREE.CapsuleGeometry(0.017, 0.09, 4, 10), {
    position: [0, -0.35, 0.88],
    rotation: [0, 0, Math.PI / 2],
    color: 'ink',
  });

  // 胡须：手绘简笔里最能提辨识度的一笔，用深色细胶囊当笔触
  for (const side of [1, -1]) {
    for (let i = 0; i < 3; i++) {
      addShape(parts, new THREE.CapsuleGeometry(0.011, 0.20 - i * 0.02, 4, 8), {
        position: [side * 0.40, -0.20 - i * 0.055, 0.70],
        rotation: [0, 0, side * (1.42 - i * 0.06)],
        color: 'ink',
      });
    }
  }

  for (const side of [1, -1]) {
    addShape(parts, new THREE.SphereGeometry(0.15, 18, 14), {
      position: [0.57 * side, -0.25, 0.53],
      scale: [1, 0.55, 0.34],
      color: 'pink',
    });
  }

  return parts;
}

/** 眼睛：独立节点，靠节点 scale.y 压扁就能眨眼 */
function buildEye() {
  const parts = [];
  addShape(parts, new THREE.SphereGeometry(0.105, 22, 18), {
    scale: [1, 1.22, 0.62],
    color: 'ink',
  });
  addShape(parts, new THREE.SphereGeometry(0.036, 12, 10), {
    position: [0.032, 0.055, 0.068],
    color: 'glint',
  });
  return parts;
}

/** 耳朵：外耳奶油色 + 内耳粉色，锥体偏宽，接近猫耳的圆三角 */
function buildEar() {
  const parts = [];
  addShape(parts, new THREE.ConeGeometry(0.38, 0.50, 22), {
    position: [0, 0.14, 0],
    rotation: [-0.07, 0, 0],
    color: 'cream',
  });
  addShape(parts, new THREE.ConeGeometry(0.24, 0.34, 20), {
    position: [0, 0.11, 0.07],
    rotation: [-0.07, 0, 0],
    scale: [1, 1, 0.62],
    color: 'pink',
  });
  return parts;
}

/** 身体：椭球 + 白肚皮贴片，背部刷深橘 */
function buildBody() {
  const parts = [];
  addShape(parts, new THREE.SphereGeometry(0.70, 36, 26), {
    position: [0, 0.16, 0],
    scale: [1.02, 1.02, 0.90],
    color: 'cream',
    paint: (x, y, z) => (z < -0.16 && y > 0.06 ? COL.creamDeep : null),
  });
  addShape(parts, new THREE.SphereGeometry(0.42, 28, 20), {
    position: [0, 0.10, 0.42],
    scale: [0.92, 1.02, 0.40],
    color: 'white',
  });
  return parts;
}

/** 腿：短粗胶囊 + 白色爪尖，总长约 1.08，脚底正好落在 y = 0 */
function buildLeg() {
  const parts = [];
  addShape(parts, new THREE.CapsuleGeometry(0.19, 0.42, 10, 22), {
    position: [0, -0.34, 0],
    color: 'cream',
  });
  addShape(parts, new THREE.SphereGeometry(0.215, 22, 18), {
    position: [0, -0.90, 0.03],
    scale: [1, 0.80, 1.06],
    color: 'white',
  });
  return parts;
}

/** 尾巴分段：胶囊沿 -Z 延伸并带 tilt 上翘，首尾相接成一条上卷的曲线 */
function buildTail(radius, total, tilt = 0) {
  const length = Math.max(0.02, total - radius * 2);
  const parts = [];
  addShape(parts, new THREE.CapsuleGeometry(radius, length, 10, 20), {
    position: [0, (total / 2) * Math.sin(tilt), -(total / 2) * Math.cos(tilt)],
    rotation: [-Math.PI / 2 + tilt, 0, 0],
    color: 'cream',
  });
  return parts;
}

function buildTailTip() {
  const parts = [];
  addShape(parts, new THREE.SphereGeometry(0.105, 20, 16), {
    color: 'creamDeep',
  });
  return parts;
}

// ==================== 骨架层级 ====================
// 所有节点的初始 rotation 都是 0，几何按意图摆放，因此动画关键帧就是绝对姿态，
// 读起来直观，也不会被初始旋转叠加。
const TAIL = [
  // 尾巴从身体右侧伸出并向上卷，正面能看到整条弧线
  { name: 'Tail_01', translation: [0.60, 0.06, -0.24], total: 0.34, radius: 0.13, tilt: 0.20 },
  { name: 'Tail_02', translation: [0.06, 0.12, -0.28], total: 0.30, radius: 0.115, tilt: 0.55 },
  { name: 'Tail_03', translation: [0.02, 0.16, -0.20], total: 0.26, radius: 0.10, tilt: 0.85 },
];

/** 胯部高度：腿长按这个值配平，改体型只改这一处 */
const HIPS_Y = 1.08;

const RIG = {
  name: 'Hips',
  translation: [0, HIPS_Y, 0],
  children: [
    {
      name: 'Spine',
      translation: [0, 0.18, 0],
      mesh: 'body',
      children: [
        {
          name: 'Chest',
          translation: [0, 0.52, 0],
          children: [
            {
              name: 'Neck',
              translation: [0, 0.34, 0.02],
              children: [
                {
                  name: 'Head',
                  translation: [0, 0.36, 0],
                  mesh: 'head',
                  children: [
                    { name: 'EarL', translation: [0.52, 0.56, -0.05], rotation: [0, 0, -0.22], mesh: 'ear' },
                    { name: 'EarR', translation: [-0.52, 0.56, -0.05], rotation: [0, 0, 0.22], mesh: 'ear' },
                    { name: 'EyeL', translation: [0.35, 0.05, 0.83], mesh: 'eye' },
                    { name: 'EyeR', translation: [-0.35, 0.05, 0.83], mesh: 'eye' },
                  ],
                },
              ],
            },
            ...TAIL.map((segment, index) => ({
              name: segment.name,
              translation: index === 0 ? segment.translation : [segment.translation[0], segment.translation[1], segment.translation[2]],
              mesh: `tail${index + 1}`,
              children: index === TAIL.length - 1
                ? [{ name: 'TailTip', translation: [0, 0, -segment.total], mesh: 'tailTip' }]
                : [],
            })),
          ],
        },
      ],
    },
    { name: 'LegFL', translation: [0.36, 0, 0.24], mesh: 'leg' },
    { name: 'LegFR', translation: [-0.36, 0, 0.24], mesh: 'leg' },
    { name: 'LegBL', translation: [0.35, 0, -0.26], mesh: 'leg' },
    { name: 'LegBR', translation: [-0.35, 0, -0.26], mesh: 'leg' },
  ],
};

// ==================== 8 段动画 ====================
// rotation 用角度制 [t, x, y, z]；position / scale 用 [t, x, y, z] 绝对值。
// 循环片段的第一个和最后一个关键帧必须一致，否则播放会跳一下。
const ANIMATIONS = {
  // 待机：呼吸 + 尾巴慢摆 + 一次眨眼（片段名对应 ACTION_LIBRARY.idle）
  'Sit And Watch': {
    duration: 3.0,
    tracks: {
      Hips: { position: [[0, 0, HIPS_Y, 0], [1.5, 0, HIPS_Y - 0.005, 0], [3, 0, HIPS_Y, 0]] },
      Chest: { rotation: [[0, 0, 0, 0], [1.5, 1.4, 0, 0], [3, 0, 0, 0]] },
      Neck: { rotation: [[0, 0, 0, 0], [1.5, -1.2, 0, 0], [3, 0, 0, 0]] },
      Head: { rotation: [[0, 0, 0, 0], [1.2, -1.6, 0, 2.2], [2.1, 1.4, 0, -2.0], [3, 0, 0, 0]] },
      Tail_01: { rotation: [[0, 6, 0, 0], [1.5, 10, 0, 0], [3, 6, 0, 0]] },
      Tail_02: { rotation: [[0, 0, 8, 0], [1.5, 0, 14, 0], [3, 0, 8, 0]] },
      Tail_03: { rotation: [[0, 0, 10, 0], [1.5, 0, 18, 0], [3, 0, 10, 0]] },
      // 眨眼：靠压扁眼球节点实现，不需要 blend shape
      EyeL: { scale: [[0, 1, 1, 1], [2.50, 1, 1, 1], [2.58, 1, 0.12, 1], [2.68, 1, 1, 1], [3, 1, 1, 1]] },
      EyeR: { scale: [[0, 1, 1, 1], [2.50, 1, 1, 1], [2.58, 1, 0.12, 1], [2.68, 1, 1, 1], [3, 1, 1, 1]] },
      EarL: { rotation: [[0, 0, 0, 0], [1.5, 0, 0, -2.5], [3, 0, 0, 0]] },
      EarR: { rotation: [[0, 0, 0, 0], [1.5, 0, 0, 2.5], [3, 0, 0, 0]] },
    },
  },

  // 招手：身体前探、尾巴竖起、前腿交替小幅抬起
  Approach: {
    duration: 2.0,
    tracks: {
      Hips: { position: [[0, 0, HIPS_Y, 0], [0.9, 0, HIPS_Y + 0.035, 0.10], [2, 0, HIPS_Y, 0]] },
      Spine: { rotation: [[0, 0, 0, 0], [0.9, -5, 0, 0], [2, 0, 0, 0]] },
      Chest: { rotation: [[0, 0, 0, 0], [0.9, -4, 0, 0], [2, 0, 0, 0]] },
      Neck: { rotation: [[0, 0, 0, 0], [0.9, -12, 0, 0], [2, 0, 0, 0]] },
      Head: { rotation: [[0, 0, 0, 0], [0.9, -8, 0, 4], [2, 0, 0, 0]] },
      Tail_01: { rotation: [[0, 38, 0, 0], [1.0, 46, 0, 0], [2, 38, 0, 0]] },
      Tail_02: { rotation: [[0, 16, 0, 0], [1.0, 22, 0, 0], [2, 16, 0, 0]] },
      Tail_03: { rotation: [[0, 8, 0, 0], [1.0, 12, 0, 0], [2, 8, 0, 0]] },
      LegFL: { rotation: [[0, 0, 0, 0], [0.5, -10, 0, 0], [1.0, 0, 0, 0], [1.5, -10, 0, 0], [2, 0, 0, 0]] },
      LegFR: { rotation: [[0, 0, 0, 0], [0.5, -6, 0, 0], [1.0, 0, 0, 0], [1.5, -6, 0, 0], [2, 0, 0, 0]] },
      EarL: { rotation: [[0, 0, 0, 0], [1.0, -4, 0, -3], [2, 0, 0, 0]] },
      EarR: { rotation: [[0, 0, 0, 0], [1.0, -4, 0, 3], [2, 0, 0, 0]] },
    },
  },

  // 下压：整只趴下去，头埋低，尾巴收平
  'Lie Down': {
    duration: 2.5,
    tracks: {
      Hips: { position: [[0, 0, HIPS_Y, 0], [0.65, 0, HIPS_Y - 0.35, 0.05], [1.85, 0, HIPS_Y - 0.35, 0.05], [2.5, 0, HIPS_Y, 0]] },
      Spine: { rotation: [[0, 0, 0, 0], [0.65, 24, 0, 0], [1.85, 24, 0, 0], [2.5, 0, 0, 0]] },
      Chest: { rotation: [[0, 0, 0, 0], [0.65, 10, 0, 0], [1.85, 10, 0, 0], [2.5, 0, 0, 0]] },
      Neck: { rotation: [[0, 0, 0, 0], [0.65, 8, 0, 0], [1.85, 8, 0, 0], [2.5, 0, 0, 0]] },
      Head: { rotation: [[0, 0, 0, 0], [0.65, 12, 0, 0], [1.85, 12, 0, 0], [2.5, 0, 0, 0]] },
      Tail_01: { rotation: [[0, 6, 0, 0], [0.65, -14, 0, 0], [1.85, -14, 0, 0], [2.5, 6, 0, 0]] },
      Tail_02: { rotation: [[0, 0, 8, 0], [0.65, 0, -10, 0], [1.85, 0, -10, 0], [2.5, 0, 8, 0]] },
      LegFL: { rotation: [[0, 0, 0, 0], [0.65, 62, 0, 0], [1.85, 62, 0, 0], [2.5, 0, 0, 0]] },
      LegFR: { rotation: [[0, 0, 0, 0], [0.65, 62, 0, 0], [1.85, 62, 0, 0], [2.5, 0, 0, 0]] },
      LegBL: { rotation: [[0, 0, 0, 0], [0.65, 40, 0, 0], [1.85, 40, 0, 0], [2.5, 0, 0, 0]] },
      LegBR: { rotation: [[0, 0, 0, 0], [0.65, 40, 0, 0], [1.85, 40, 0, 0], [2.5, 0, 0, 0]] },
    },
  },

  // 捏脸翻滚：侧向翻一圈，头保持抬起
  'Roll Over': {
    duration: 2.0,
    tracks: {
      Hips: {
        position: [[0, 0, HIPS_Y, 0], [0.7, 0, HIPS_Y - 0.17, 0], [1.4, 0, HIPS_Y - 0.17, 0], [2, 0, HIPS_Y, 0]],
        rotation: [[0, 0, 0, 0], [0.7, 0, 0, -140], [1.4, 0, 0, -168], [2, 0, 0, 0]],
      },
      Head: { rotation: [[0, 0, 0, 0], [0.7, 0, 0, 34], [1.4, 0, 0, 22], [2, 0, 0, 0]] },
      Neck: { rotation: [[0, 0, 0, 0], [0.7, 6, 0, 12], [1.4, 4, 0, 8], [2, 0, 0, 0]] },
      Tail_01: { rotation: [[0, 6, 0, 0], [0.7, 28, 0, 0], [1.4, 24, 0, 0], [2, 6, 0, 0]] },
      LegFL: { rotation: [[0, 0, 0, 0], [0.7, -30, 0, 0], [1.4, -24, 0, 0], [2, 0, 0, 0]] },
      LegFR: { rotation: [[0, 0, 0, 0], [0.7, -18, 0, 0], [1.4, -14, 0, 0], [2, 0, 0, 0]] },
    },
  },

  // 画圈蹭手：头左右歪着蹭，身体跟着轻轻转
  HeadTiltRub: {
    duration: 2.5,
    tracks: {
      Neck: { rotation: [[0, 0, 0, 0], [0.6, 0, 0, 14], [1.3, 0, 0, -12], [1.9, 0, 0, 9], [2.5, 0, 0, 0]] },
      Head: { rotation: [[0, 0, 0, 0], [0.6, 4, 0, 10], [1.3, -4, 0, -8], [1.9, 3, 0, 6], [2.5, 0, 0, 0]] },
      Chest: { rotation: [[0, 0, 0, 0], [0.6, 0, 5, 0], [1.3, 0, -5, 0], [2.5, 0, 0, 0]] },
      Tail_01: { rotation: [[0, 6, 0, 0], [0.8, 14, 0, 0], [1.7, 10, 0, 0], [2.5, 6, 0, 0]] },
      EarL: { rotation: [[0, 0, 0, 0], [0.6, -6, 0, -6], [1.3, -2, 0, 4], [2.5, 0, 0, 0]] },
      EarR: { rotation: [[0, 0, 0, 0], [0.6, -2, 0, 4], [1.3, -6, 0, -6], [2.5, 0, 0, 0]] },
    },
  },

  // 握拳嗅嗅：头低下前探，鼻尖抽动
  HeadTiltSniff: {
    duration: 2.5,
    tracks: {
      Neck: { rotation: [[0, 6, 0, 0], [0.6, 26, 0, 0], [1.1, 21, 0, 0], [1.7, 27, 0, 0], [2.5, 6, 0, 0]] },
      Head: { rotation: [[0, 6, 0, 0], [0.6, 18, 0, 0], [1.1, 13, 0, 0], [1.7, 19, 0, 0], [2.5, 6, 0, 0]] },
      Chest: { rotation: [[0, 0, 0, 0], [0.6, 5, 0, 0], [1.7, 5, 0, 0], [2.5, 0, 0, 0]] },
      Tail_01: { rotation: [[0, 6, 0, 0], [1.2, 12, 0, 0], [2.5, 6, 0, 0]] },
      EarL: { rotation: [[0, 0, 0, 0], [0.6, 10, 0, -4], [2.5, 0, 0, 0]] },
      EarR: { rotation: [[0, 0, 0, 0], [0.6, 10, 0, 4], [2.5, 0, 0, 0]] },
    },
  },

  // 点指扑握：右前爪挥两下，身体跟着晃
  PawSwat: {
    duration: 1.2,
    tracks: {
      LegFR: { rotation: [[0, 0, 0, 0], [0.22, -62, 0, 0], [0.45, -16, 0, 0], [0.68, -58, 0, 0], [0.95, -8, 0, 0], [1.2, 0, 0, 0]] },
      Chest: { rotation: [[0, 0, 0, 0], [0.22, 0, -6, 0], [0.68, 0, 5, 0], [1.2, 0, 0, 0]] },
      Neck: { rotation: [[0, 0, 0, 0], [0.3, -4, 0, 3], [0.8, -2, 0, -3], [1.2, 0, 0, 0]] },
      Head: { rotation: [[0, 0, 0, 0], [0.3, -5, 0, 4], [0.8, -3, 0, -3], [1.2, 0, 0, 0]] },
      Tail_01: { rotation: [[0, 20, 0, 0], [0.5, 32, 0, 0], [1.2, 20, 0, 0]] },
      EarL: { rotation: [[0, 0, 0, 0], [0.3, -5, 0, -4], [1.2, 0, 0, 0]] },
      EarR: { rotation: [[0, 0, 0, 0], [0.3, -5, 0, 4], [1.2, 0, 0, 0]] },
    },
  },

  // 后退目送：坐直、略微后仰、耳朵竖起看人
  'Idle Alert': {
    duration: 2.5,
    tracks: {
      Hips: { position: [[0, 0, HIPS_Y, 0], [0.5, 0, HIPS_Y + 0.025, -0.06], [2.0, 0, HIPS_Y + 0.025, -0.06], [2.5, 0, HIPS_Y, 0]] },
      Spine: { rotation: [[0, 0, 0, 0], [0.5, -4, 0, 0], [2.0, -4, 0, 0], [2.5, 0, 0, 0]] },
      Neck: { rotation: [[0, -3, 0, 0], [1.25, -9, 0, 0], [2.5, -3, 0, 0]] },
      Head: { rotation: [[0, -2, 0, 0], [0.8, -4, 0, 5], [1.6, -4, 0, -5], [2.5, -2, 0, 0]] },
      EarL: { rotation: [[0, 0, 0, 0], [1.2, -8, 0, -4], [2.5, 0, 0, 0]] },
      EarR: { rotation: [[0, 0, 0, 0], [1.2, -8, 0, 4], [2.5, 0, 0, 0]] },
      Tail_01: { rotation: [[0, -8, 0, 0], [1.25, -4, 0, 0], [2.5, -8, 0, 0]] },
      Tail_02: { rotation: [[0, 0, -6, 0], [1.25, 0, -3, 0], [2.5, 0, -6, 0]] },
      EyeL: { scale: [[0, 1, 1, 1], [1.10, 1, 1, 1], [1.18, 1, 0.14, 1], [1.28, 1, 1, 1], [2.5, 1, 1, 1]] },
      EyeR: { scale: [[0, 1, 1, 1], [1.10, 1, 1, 1], [1.18, 1, 0.14, 1], [1.28, 1, 1, 1], [2.5, 1, 1, 1]] },
    },
  },
};

// ==================== 动画采样 ====================
const FPS = 30;

function sampleKeys(keys, t) {
  if (t <= keys[0][0]) return keys[0].slice(1);
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i][0]) {
      const a = keys[i - 1], b = keys[i];
      const span = Math.max(1e-6, b[0] - a[0]);
      const f = (t - a[0]) / span;
      return a.slice(1).map((value, index) => value + (b[index + 1] - value) * f);
    }
  }
  return keys[keys.length - 1].slice(1);
}

/** 把关键帧展开成逐帧数据：rotation → 四元数，position / scale → 直接取值 */
function sampleTrack(path, keys, duration) {
  const count = Math.max(2, Math.round(duration * FPS) + 1);
  const size = path === 'rotation' ? 4 : 3;
  const input = new Float32Array(count);
  const output = new Float32Array(count * size);
  const euler = new THREE.Euler();
  const quat = new THREE.Quaternion();

  for (let i = 0; i < count; i++) {
    const t = (i / (count - 1)) * duration;
    input[i] = t;
    const value = sampleKeys(keys, t);
    if (path === 'rotation') {
      euler.set(value[0] * DEG, value[1] * DEG, value[2] * DEG, 'XYZ');
      quat.setFromEuler(euler);
      output[i * 4] = quat.x;
      output[i * 4 + 1] = quat.y;
      output[i * 4 + 2] = quat.z;
      output[i * 4 + 3] = quat.w;
    } else {
      output[i * 3] = value[0];
      output[i * 3 + 1] = value[1];
      output[i * 3 + 2] = value[2];
    }
  }
  return { input, output, count, size };
}

// ==================== 组装 GLB ====================
const glb = new GlbBuilder();

const MESH_PARTS = {
  head: buildHead(),
  eye: buildEye(),
  ear: buildEar(),
  body: buildBody(),
  leg: buildLeg(),
  tail1: buildTail(TAIL[0].radius, TAIL[0].total, TAIL[0].tilt),
  tail2: buildTail(TAIL[1].radius, TAIL[1].total, TAIL[1].tilt),
  tail3: buildTail(TAIL[2].radius, TAIL[2].total, TAIL[2].tilt),
  tailTip: buildTailTip(),
};

const meshes = [];
const meshIndex = new Map();
let totalTriangles = 0, totalVertices = 0;

for (const [key, geometries] of Object.entries(MESH_PARTS)) {
  const merged = merge(geometries);
  totalTriangles += merged.triangles;
  totalVertices += merged.vertices;

  const POSITION = glb.addAccessor(merged.position, 'VEC3', FLOAT, glb.ARRAY_BUFFER, true);
  const NORMAL = glb.addAccessor(merged.normal, 'VEC3', FLOAT, glb.ARRAY_BUFFER);
  const COLOR_0 = glb.addAccessor(merged.color, 'VEC3', FLOAT, glb.ARRAY_BUFFER);
  const indices = glb.addAccessor(merged.index, 'SCALAR', UNSIGNED_INT, glb.ELEMENT_ARRAY_BUFFER);

  meshIndex.set(key, meshes.length);
  meshes.push({ primitives: [{ attributes: { POSITION, NORMAL, COLOR_0 }, indices, material: 0 }] });
}

const nodes = [];
const nodeIndex = new Map();
const IDENTITY_QUAT = [0, 0, 0, 1];

/** 节点 rotation 允许写成欧拉角（3 个弧度值），统一转成四元数再写入 glTF */
function toQuaternion(rotation) {
  if (!rotation) return IDENTITY_QUAT;
  if (rotation.length === 4) return rotation;
  const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(rotation[0], rotation[1], rotation[2], 'XYZ'));
  return [quat.x, quat.y, quat.z, quat.w];
}

function addNode(def) {
  const index = nodes.length;
  nodes.push({
    name: def.name,
    translation: def.translation || [0, 0, 0],
    // 四元数必须是单位四元数：[0,0,0,0] 会让节点矩阵塌缩，整只猫不可见
    rotation: toQuaternion(def.rotation),
    scale: def.scale || [1, 1, 1],
  });
  nodeIndex.set(def.name, index);
  if (def.mesh) {
    const mesh = meshIndex.get(def.mesh);
    if (mesh === undefined) throw new Error(`未定义的 mesh：${def.mesh}`);
    nodes[index].mesh = mesh;
  }
  if (def.children?.length) nodes[index].children = def.children.map(addNode);
  return index;
}
addNode(RIG);

const animations = [];
for (const [name, anim] of Object.entries(ANIMATIONS)) {
  const samplers = [];
  const channels = [];

  for (const [nodeName, paths] of Object.entries(anim.tracks)) {
    const node = nodeIndex.get(nodeName);
    if (node === undefined) throw new Error(`动画 ${name} 引用了不存在的节点：${nodeName}`);

    for (const [path, keys] of Object.entries(paths)) {
      const { input, output, count, size } = sampleTrack(path, keys, anim.duration);
      // 循环片段：首尾帧必须一致，否则循环回来会跳一下
      if (anim.loop !== false) {
        for (let i = 0; i < size; i++) {
          if (Math.abs(output[i] - output[(count - 1) * size + i]) > 1e-4) {
            throw new Error(`${name} / ${nodeName}.${path} 首尾帧不一致，循环会跳帧`);
          }
        }
      }
      const inputAccessor = glb.addAccessor(input, 'SCALAR', FLOAT, 0);
      const outputAccessor = glb.addAccessor(output, path === 'rotation' ? 'VEC4' : 'VEC3', FLOAT, 0);
      samplers.push({ input: inputAccessor, output: outputAccessor, interpolation: 'LINEAR' });
      channels.push({ sampler: samplers.length - 1, target: { node, path } });
    }
  }

  animations.push({ name, samplers, channels });
}

// 单一 PBR 材质：颜色全部来自顶点色，因此 baseColorFactor 保持白色
const materials = [{
  name: 'handdrawn-flat',
  pbrMetallicRoughness: {
    baseColorFactor: [1, 1, 1, 1],
    metallicFactor: 0,
    roughnessFactor: 0.92,
  },
  doubleSided: false,
}];

const bytes = glb.build({ nodes, meshes, materials, animations });
writeFileSync(OUT, bytes);

console.log(`已写入 ${OUT}`);
console.log(`顶点 ${totalVertices} · 三角面 ${totalTriangles} · 节点 ${nodes.length} · 动画 ${animations.length}`);
console.log(`文件 ${(statSync(OUT).size / 1024).toFixed(1)} KB`);
console.log(`动画：${animations.map(anim => anim.name).join(' / ')}`);
