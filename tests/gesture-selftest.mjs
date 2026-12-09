/**
 * 手势分类器离线自测：用合成关键点模拟 8 种手势。
 * 目的：在没有摄像头的环境下验证“分类 + 状态机 + 释放”逻辑是否真的跑通。
 * 注意：这不代表真实摄像头识别率，真机识别需按 TEST-CHECKLIST.md 实测。
 */
import { GestureClassifier } from '../js/modules/GestureClassifier.js';

const OPEN = [
  [0.50, 0.80], [0.42, 0.76], [0.36, 0.72], [0.32, 0.68], [0.29, 0.65],
  [0.44, 0.62], [0.43, 0.55], [0.42, 0.50], [0.42, 0.46],
  [0.50, 0.60], [0.50, 0.52], [0.50, 0.46], [0.50, 0.42],
  [0.56, 0.61], [0.57, 0.54], [0.58, 0.49], [0.58, 0.45],
  [0.62, 0.64], [0.64, 0.58], [0.66, 0.54], [0.67, 0.51],
];

const FIST = [
  [0.50, 0.80], [0.42, 0.76], [0.40, 0.73], [0.43, 0.71], [0.46, 0.72],
  [0.44, 0.64], [0.445, 0.675], [0.46, 0.685], [0.455, 0.645],
  [0.50, 0.62], [0.50, 0.665], [0.515, 0.675], [0.51, 0.635],
  [0.56, 0.63], [0.56, 0.675], [0.575, 0.685], [0.57, 0.645],
  [0.62, 0.66], [0.625, 0.70], [0.64, 0.71], [0.635, 0.675],
];

const PINCH = [
  [0.50, 0.80], [0.42, 0.76], [0.39, 0.70], [0.42, 0.64], [0.465, 0.49],
  [0.44, 0.62], [0.44, 0.55], [0.45, 0.51], [0.46, 0.49],
  [0.50, 0.62], [0.50, 0.665], [0.515, 0.675], [0.51, 0.635],
  [0.56, 0.63], [0.56, 0.675], [0.575, 0.685], [0.57, 0.645],
  [0.62, 0.66], [0.625, 0.70], [0.64, 0.71], [0.635, 0.675],
];

/** 只竖食指：食指与拇指保持，另外三指弯曲 */
const INDEX = OPEN.map((p, i) => (i >= 9 ? FIST[i] : p));

const blend = (a, b, t) => a.map((p, i) => [p[0] + (b[i][0] - p[0]) * t, p[1] + (b[i][1] - p[1]) * t]);

const rotate = (p, o, a) => {
  const dx = p[0] - o[0], dy = p[1] - o[1];
  return [o[0] + dx * Math.cos(a) - dy * Math.sin(a), o[1] + dx * Math.sin(a) + dy * Math.cos(a)];
};

/** 让手指按关节真实弯曲（线性插值不会产生屈伸，必须逐关节旋转） */
function flexHand(base, angle) {
  const pts = base.map(p => [...p]);
  const wrist = base[0];
  [[5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]].forEach(([m, p, d, tp]) => {
    const a = rotate(base[tp], base[m], angle);
    const b = rotate(base[tp], base[m], -angle);
    const sign = Math.hypot(a[0] - wrist[0], a[1] - wrist[1]) < Math.hypot(b[0] - wrist[0], b[1] - wrist[1]) ? 1 : -1;
    [[m, 0.5], [p, 0.7], [d, 0.5]].forEach(([joint, k]) => {
      const from = base.findIndex((_, i) => i === joint);
      for (let i = from + 1; i <= tp; i++) pts[i] = rotate(pts[i], pts[joint], sign * angle * k);
    });
  });
  return pts;
}

function toLandmarks(points, { dx = 0, dy = 0, scale = 1, rotate = 0 } = {}) {
  const wx = points[0][0], wy = points[0][1];
  const cos = Math.cos(rotate), sin = Math.sin(rotate);
  return points.map(([x, y]) => {
    const ox = (x - wx) * scale, oy = (y - wy) * scale;
    return { x: wx + dx + ox * cos - oy * sin, y: wy + dy + ox * sin + oy * cos, z: 0 };
  });
}

class Runner {
  constructor() {
    this.classifier = new GestureClassifier();
    this.classifier.setSensitivity(65);
    this.t = 1000;
    this.events = [];
    this.frames = 0;
  }
  frame(landmarks) {
    this.t += 1000 / 30;
    const result = this.classifier.update(landmarks, this.t);
    this.frames++;
    result.events.forEach(e => this.events.push({ id: e.id, phase: e.phase, at: this.t }));
    return result;
  }
  gestureOf(id) {
    return this.events.filter(e => e.id === id).map(e => e.phase);
  }
}

const results = [];
function check(name, pass, detail) {
  results.push({ name, pass, detail });
  console.log(`${pass ? '✓' : '✗'} ${name}${detail ? ' — ' + detail : ''}`);
}

// 1. 张开掌静止 → 掌心朝前静止
{
  const r = new Runner();
  for (let i = 0; i < 45; i++) r.frame(toLandmarks(OPEN));
  const g = r.gestureOf('palmStill');
  check('掌心朝前静止', g[0] === 'start', `事件 ${g.join(',') || '无'}，${r.frames} 帧`);
  // 开始移动 → 释放
  for (let i = 0; i < 30; i++) r.frame(toLandmarks(OPEN, { dx: i * 0.01, dy: i * 0.004 }));
  check('掌心朝前静止 · 释放', r.gestureOf('palmStill').includes('end'), `事件 ${r.gestureOf('palmStill').join(',')}`);
}

// 2. 张开掌缓慢下压
{
  const r = new Runner();
  for (let i = 0; i < 40; i++) r.frame(toLandmarks(OPEN, { dy: i * 0.003 }));
  const g = r.gestureOf('press');
  check('张开掌缓慢下压', g[0] === 'start', `事件 ${g.join(',') || '无'}`);
}

// 3. 张开掌空中画圈（两圈）
{
  const r = new Runner();
  for (let i = 0; i < 70; i++) {
    const a = i / 30 * Math.PI * 2 * 1.6;
    r.frame(toLandmarks(OPEN, { dx: Math.cos(a) * 0.07, dy: Math.sin(a) * 0.07 }));
  }
  const g = r.gestureOf('circle');
  check('张开掌空中画圈', g[0] === 'start', `事件 ${g.join(',') || '无'}`);
}

// 4. 捏合静止
{
  const r = new Runner();
  for (let i = 0; i < 40; i++) r.frame(toLandmarks(PINCH));
  const g = r.gestureOf('pinch');
  check('捏合静止', g[0] === 'start', `事件 ${g.join(',') || '无'}`);
  for (let i = 0; i < 25; i++) r.frame(toLandmarks(OPEN));
  check('捏合 · 张开释放', r.gestureOf('pinch').includes('end'), `事件 ${r.gestureOf('pinch').join(',')}`);
}

// 5. 连续招手（手掌半张，手指反复屈伸）
{
  const r = new Runner();
  for (let i = 0; i < 80; i++) {
    const phase = Math.sin(i / 30 * Math.PI * 2 * 1.2);
    r.frame(toLandmarks(flexHand(OPEN, 0.45 + phase * 0.35)));
  }
  const g = r.gestureOf('wave');
  check('连续招手', g[0] === 'start', `事件 ${g.join(',') || '无'}`);
}

// 6. 握拳静止
{
  const r = new Runner();
  for (let i = 0; i < 45; i++) r.frame(toLandmarks(FIST));
  const g = r.gestureOf('fist');
  check('握拳静止', g[0] === 'start', `事件 ${g.join(',') || '无'}`);
  for (let i = 0; i < 25; i++) r.frame(toLandmarks(OPEN));
  check('握拳 · 张开释放', r.gestureOf('fist').includes('end'), `事件 ${r.gestureOf('fist').join(',')}`);
}

// 7. 竖食指上下轻点
{
  const r = new Runner();
  for (let i = 0; i < 70; i++) {
    r.frame(toLandmarks(INDEX, { dy: Math.sin(i / 30 * Math.PI * 2 * 1.5) * 0.03 }));
  }
  const g = r.gestureOf('indexTap');
  check('竖食指上下轻点', g[0] === 'start', `事件 ${g.join(',') || '无'}`);
}

// 8. 张开掌缓慢后退（掌长缩小）
{
  const r = new Runner();
  for (let i = 0; i < 45; i++) r.frame(toLandmarks(OPEN, { scale: 1 - i * 0.004 }));
  const g = r.gestureOf('retreat');
  check('张开掌缓慢后退', g[0] === 'start', `事件 ${g.join(',') || '无'}`);
}

// 9. 误触发检查：静止 0.4 秒不应触发任何手势
{
  const r = new Runner();
  for (let i = 0; i < 12; i++) r.frame(toLandmarks(OPEN));
  const started = r.events.filter(e => e.phase === 'start');
  check('静置 0.4s 不误触发', started.length === 0, `触发 ${started.map(e => e.id).join(',') || '无'}`);
}

// 10. 多手势互斥：捏合时不叠加下压/静止
{
  const r = new Runner();
  for (let i = 0; i < 40; i++) r.frame(toLandmarks(PINCH, { dy: i * 0.0008 }));
  const started = r.events.filter(e => e.phase === 'start').map(e => e.id);
  check('捏合期间不叠加其他手势', started.length === 1 && started[0] === 'pinch', `触发 ${started.join(',') || '无'}`);
}

const failed = results.filter(r => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} 项通过`);
process.exit(failed.length ? 1 : 0);
