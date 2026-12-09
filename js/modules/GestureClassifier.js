/**
 * 手势分类模块（不依赖 MediaPipe，只接收 21 个关键点）
 *
 * MediaPipe 只负责“手在哪、骨骼长什么样”，真正的 8 种手势判定在这里完成：
 *   1. 每帧提取几何特征（手指伸直度、捏合距离、掌心朝向、移动速度）
 *   2. 用滑动窗口做连续帧分析（画圈转角、招手屈伸次数、食指上下点动次数）
 *   3. 每个手势一条状态机：候选 → 稳定保持 → 触发 → 释放 → 冷却
 *
 * 坐标系：已镜像到屏幕方向（x 向右、y 向下），单位是画面比例 0~1。
 */
import { GESTURE_LIBRARY, GESTURE_PRIORITY, GESTURE_THRESHOLDS } from '../config/gestures.js';

const T = GESTURE_THRESHOLDS;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** 手指伸直度：首尾直线距离 / 关节折线总长。伸直≈1，握紧≈0.3~0.5 */
function straightness(points) {
  let path = 0;
  for (let i = 1; i < points.length; i++) path += dist(points[i - 1], points[i]);
  if (path < 1e-6) return 0;
  return clamp(dist(points[0], points[points.length - 1]) / path);
}

/** 关节屈曲度：相邻指节夹角的平均值（0=完全伸直，越大越弯） */
function jointFlexion(points) {
  let sum = 0, count = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const ax = points[i - 1].x - points[i].x, ay = points[i - 1].y - points[i].y;
    const bx = points[i + 1].x - points[i].x, by = points[i + 1].y - points[i].y;
    const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
    if (la < 1e-6 || lb < 1e-6) continue;
    // 伸直时两向量反向（夹角≈π），所以屈曲度 = π − 夹角
    sum += Math.PI - Math.acos(clamp((ax * bx + ay * by) / (la * lb), -1, 1));
    count++;
  }
  return count ? sum / count : 0;
}

/**
 * 往复运动计数器：检测“方向反转”，用于招手（手指屈伸）与竖食指（上下点动）。
 * 带最小振幅阈值，避免手抖被当成一次动作。
 */
class StrokeCounter {
  constructor(windowMs = 1800) {
    this.windowMs = windowMs;
    this.strokes = [];
    this.reset();
  }
  reset() {
    this.ready = false;
    this.dir = 0;
    this.ref = 0;
    this.strokes.length = 0;
  }
  push(value, now, amplitude) {
    if (!this.ready) { this.ready = true; this.ref = value; return; }
    if (this.dir === 0) {
      if (value > this.ref + amplitude) { this.dir = 1; this.ref = value; }
      else if (value < this.ref - amplitude) { this.dir = -1; this.ref = value; }
    } else if (this.dir > 0) {
      if (value > this.ref) this.ref = value;
      else if (value < this.ref - amplitude) { this.dir = -1; this.ref = value; this.strokes.push(now); }
    } else {
      if (value < this.ref) this.ref = value;
      else if (value > this.ref + amplitude) { this.dir = 1; this.ref = value; this.strokes.push(now); }
    }
    this.prune(now);
  }
  prune(now) {
    while (this.strokes.length && now - this.strokes[0] > this.windowMs) this.strokes.shift();
  }
  count(now) { this.prune(now); return this.strokes.length; }
}

/** 单个手势的状态机：候选 → 保持 → 触发 → 释放 → 冷却 */
class GestureChannel {
  constructor(id, def) {
    this.id = id;
    this.def = def;
    this.state = 'idle';
    this.holdStart = 0;
    this.lastTrue = 0;
    this.cooldownUntil = 0;
    this.progress = 0;
    this.condition = false;
    this.triggerCount = 0;
    this.holdScale = 1;
    this.releaseScale = 1;
  }

  update(now, condition, progress, blocked) {
    this.condition = condition;
    this.progress = clamp(progress);
    const holdMs = this.def.hold * this.holdScale;

    if (this.state === 'idle') {
      if (blocked || now < this.cooldownUntil || !condition) { this.holdStart = 0; return null; }
      if (!this.holdStart) this.holdStart = now;
      // 需要“连续保持”，中途断开就重新计时，避免一闪而过就触发。
      if (now - this.holdStart >= holdMs) {
        this.state = 'active';
        this.lastTrue = now;
        this.triggerCount++;
        return 'start';
      }
      return null;
    }

    if (condition) { this.lastTrue = now; return null; }
    if (now - this.lastTrue >= this.def.release * this.releaseScale) {
      this.state = 'idle';
      this.holdStart = 0;
      this.cooldownUntil = now + this.def.cooldown;
      return 'end';
    }
    return null;
  }

  reset() {
    this.state = 'idle';
    this.holdStart = 0;
    this.lastTrue = 0;
    this.progress = 0;
    this.condition = false;
  }
}

export class GestureClassifier {
  constructor() {
    this.sensitivity = 0.65;
    // 统一手感系数：1.8（迟钝）→ 0.55（极灵敏）。保持时长、振幅、静止阈值、
    // 画圈圈数、平滑系数都用它换算，两端才有可感知的差别。
    this.k = 1;
    this.channels = {};
    Object.entries(GESTURE_LIBRARY).forEach(([id, def]) => { this.channels[id] = new GestureChannel(id, def); });
    this.history = [];                 // 最近 2.4 秒的手掌轨迹
    this.curlStrokes = new StrokeCounter(1900);
    this.tapStrokes = new StrokeCounter(1900);
    this.active = null;
    this.features = null;
    this.smooth = null;
    this.speed = 0;
    this.lastTime = 0;
    this.details = {};
  }

  /** 灵敏度 0–100 → 统一系数 k：越低越迟钝（保持更久、动作更大），越高越跟手。 */
  setSensitivity(percent) {
    this.sensitivity = clamp(percent / 100, 0.05, 1);
    const s = this.sensitivity;
    this.k = 1.8 - s * 1.25;
    Object.values(this.channels).forEach(channel => {
      channel.holdScale = this.k;
      channel.releaseScale = 1.3 - s * 0.45;
    });
  }

  reset(now = performance.now()) {
    Object.values(this.channels).forEach(channel => channel.reset());
    this.curlStrokes.reset();
    this.tapStrokes.reset();
    this.history.length = 0;
    this.smooth = null;
    this.speed = 0;
    this.active = null;
    this.lastTime = 0;
    this.details = {};
  }

  /** 主入口：传入一帧关键点，返回该帧的手势判定结果。 */
  update(landmarks, now) {
    const f = this.extract(landmarks, now);
    this.features = f;
    this.history.push({ t: now, x: f.palm.x, y: f.palm.y, span: f.span, curl: f.curl, tipY: f.tipY });
    while (this.history.length > 160 || (this.history.length && now - this.history[0].t > 2400)) this.history.shift();

    const sens = this.sensitivity;
    const k = this.k;
    const openSlack = (1 - sens) * 0.06;
    // 静止阈值：低灵敏容忍轻微手抖，高灵敏要求真正停住
    const stillMotion = T.stillMotion * (2.0 - sens * 1.5);
    const circleTurns = 2.5 - sens;
    const extCount = f.extendedCount;

    // ---------- 1. 捏合静止（只依赖手，不依赖位置） ----------
    const pinchOn = T.pinchClose + openSlack;
    const pinchOff = T.pinchOpen + openSlack;
    const pinched = f.pinch < (this.channels.pinch.state === 'active' ? pinchOff : pinchOn);
    const othersCurled = ['middle', 'ring', 'pinky'].filter(finger => f.curled[finger]).length >= 2;
    // 捏合时食指是向前伸的，握拳时食指是收起的；用它区分“捏”和“握”
    const pinchCond = pinched && othersCurled && !f.curled.index && extCount <= 2;
    const pinchProgress = clamp((pinchOn - f.pinch) / Math.max(0.08, pinchOn - 0.12));

    // ---------- 2. 握拳静止 ----------
    const fistCond = extCount === 0 && f.motion < stillMotion;
    const fistProgress = clamp((1.05 - f.curl) / 0.5) * (1 - clamp(f.motion / 0.12));

    // ---------- 3. 竖食指上下轻点 ----------
    const indexOnly = f.extended.index && !f.extended.middle && !f.extended.ring && !f.extended.pinky;
    const tapAmp = Math.max(0.01, f.span * 0.12 * k);
    this.tapStrokes.push(f.tipY, now, tapAmp);
    const tapCount = this.tapStrokes.count(now);
    const indexTapCond = indexOnly && tapCount >= T.tapStrokes;
    const indexTapProgress = tapCount / T.tapStrokes;

    // ---------- 4. 连续招手（手指屈伸，且手掌没有大范围平移） ----------
    const waveAmp = 0.07 * k;
    this.curlStrokes.push(f.curl, now, waveAmp);
    const waveCount = this.curlStrokes.count(now);
    const waveCond = extCount >= 2 && !indexOnly && waveCount >= T.waveStrokes && f.travel < 0.11;
    const waveProgress = waveCount / T.waveStrokes;

    // ---------- 5. 张开掌空中画圈 ----------
    const circle = this.circularity(now);
    const circleCond = f.openPalm && Math.abs(circle.signed) >= Math.PI * 2 * circleTurns && Math.abs(circle.signed) >= 0.72 * circle.total;
    const circleProgress = Math.abs(circle.signed) / (Math.PI * 2 * circleTurns);

    // ---------- 6. 张开掌缓慢下压 ----------
    // 低灵敏要“慢而大”：观察窗口和位移阈值一起放大，短促下压不会被算成下压；
    // 高灵敏窗口更短，小幅下压就能被看见。两端实际触发时间因此拉开 2 倍以上。
    const pressWindow = 450 * k;
    const pressRef = this.sampleBefore(now, pressWindow);
    const pressDelta = pressRef ? f.palm.y - pressRef.y : 0;
    const pressCond = f.openPalm && pressDelta > T.pressDelta * k && f.speed < 0.55 && f.speed > 0.04;
    const pressProgress = clamp(pressDelta / (T.pressDelta * k));

    // ---------- 7. 张开掌缓慢后退（画面中变小 / 深度增加） ----------
    const retreatRef = this.sampleBefore(now, 560);
    const retreatRatio = retreatRef ? f.span / Math.max(0.001, retreatRef.span) : 1;
    const retreatCond = f.openPalm && retreatRatio < T.retreatRatio && f.speed < 0.6;
    const retreatProgress = clamp((1 - retreatRatio) / (1 - T.retreatRatio));

    // ---------- 8. 掌心朝前静止 ----------
    // 除了“手不动”，还要求手掌大小和手指弯曲度稳定，
    // 否则招手、后退这类“手掌几乎不移动”的动作会被误判成静止。
    const stillRef = this.sampleBefore(now, 420);
    const spanStable = stillRef ? Math.abs(f.span / Math.max(0.001, stillRef.span) - 1) < 0.05 : true;
    const curlStable = stillRef ? Math.abs(f.curl - stillRef.curl) < 0.08 : true;
    const palmStillCond = f.openPalm && f.facing > T.palmFacing && f.motion < stillMotion && spanStable && curlStable;
    const palmStillProgress = clamp((f.facing - T.palmFacing) / 0.4) * (1 - clamp(f.motion / stillMotion));

    const detections = {
      pinch: { cond: pinchCond, progress: pinchProgress },
      fist: { cond: fistCond, progress: fistProgress },
      indexTap: { cond: indexTapCond, progress: indexTapProgress },
      wave: { cond: waveCond, progress: waveProgress },
      circle: { cond: circleCond, progress: circleProgress },
      press: { cond: pressCond, progress: pressProgress },
      retreat: { cond: retreatCond, progress: retreatProgress },
      palmStill: { cond: palmStillCond, progress: palmStillProgress },
    };

    const events = [];
    const blockedBy = this.active; // 已有手势生效时，不让其他手势插队
    GESTURE_PRIORITY.forEach(id => {
      const channel = this.channels[id];
      const blocked = !!blockedBy && blockedBy !== id;
      const event = channel.update(now, detections[id].cond, detections[id].progress, blocked);
      if (event) events.push({ id, phase: event, def: channel.def });
    });

    // 记录每个手势的候选状态，调试面板直接展示
    this.details = {};
    GESTURE_PRIORITY.forEach(id => {
      const channel = this.channels[id];
      this.details[id] = {
        state: channel.state,
        progress: +channel.progress.toFixed(2),
        condition: channel.condition,
        hold: channel.def.hold * channel.holdScale,
      };
    });

    let started = null, ended = null;
    events.forEach(event => {
      if (event.phase === 'start') { this.active = event.id; started = event; }
      else if (event.phase === 'end') { if (this.active === event.id) this.active = null; ended = event; }
    });

    return {
      active: this.active,
      activeDef: this.active ? GESTURE_LIBRARY[this.active] : null,
      started,
      ended,
      events,
      details: this.details,
      features: {
        extendedCount: extCount,
        extended: f.extended,
        pinch: +f.pinch.toFixed(2),
        facing: +f.facing.toFixed(2),
        curl: +f.curl.toFixed(2),
        speed: +f.speed.toFixed(2),
        motion: +f.motion.toFixed(3),
        travel: +f.travel.toFixed(3),
        strokes: { wave: waveCount, tap: tapCount },
        turns: +(circle.signed / (Math.PI * 2)).toFixed(2),
        pressDelta: +pressDelta.toFixed(3),
        retreatRatio: +retreatRatio.toFixed(2),
      },
      palm: f.palm,
    };
  }

  /** 提取单帧几何特征 */
  extract(lm, now) {
    const palm = { x: 0, y: 0 };
    [0, 5, 9, 13, 17].forEach(i => { palm.x += lm[i].x / 5; palm.y += lm[i].y / 5; });

    const span = Math.max(0.02, dist(lm[0], lm[9]));
    const width = dist(lm[5], lm[17]);

    const straight = {
      thumb: straightness([lm[2], lm[3], lm[4]]),
      index: straightness([lm[5], lm[6], lm[7], lm[8]]),
      middle: straightness([lm[9], lm[10], lm[11], lm[12]]),
      ring: straightness([lm[13], lm[14], lm[15], lm[16]]),
      pinky: straightness([lm[17], lm[18], lm[19], lm[20]]),
    };
    const extended = {
      thumb: straight.thumb > T.extendStraight - 0.12,
      index: straight.index > T.extendStraight,
      middle: straight.middle > T.extendStraight,
      ring: straight.ring > T.extendStraight,
      pinky: straight.pinky > T.extendStraight,
    };
    const curled = {
      index: straight.index < T.curlStraight,
      middle: straight.middle < T.curlStraight,
      ring: straight.ring < T.curlStraight,
      pinky: straight.pinky < T.curlStraight,
    };
    const extCount = ['index', 'middle', 'ring', 'pinky'].filter(k => extended[k]).length;
    // 屈曲度用关节夹角计算：对“手指小幅屈伸”比首尾直线比更敏感
    const flexion = {
      index: jointFlexion([lm[5], lm[6], lm[7], lm[8]]),
      middle: jointFlexion([lm[9], lm[10], lm[11], lm[12]]),
      ring: jointFlexion([lm[13], lm[14], lm[15], lm[16]]),
      pinky: jointFlexion([lm[17], lm[18], lm[19], lm[20]]),
    };
    const curl = ['index', 'middle', 'ring', 'pinky']
      .reduce((sum, k) => sum + clamp(flexion[k] / 1.6), 0) / 4;

    // 平滑位置与速度，抑制关键点抖动；低灵敏更稳，高灵敏更跟手
    const alpha = 0.18 + this.sensitivity * 0.5;
    if (!this.smooth) this.smooth = { ...palm };
    const prev = { ...this.smooth };
    this.smooth.x += (palm.x - this.smooth.x) * alpha;
    this.smooth.y += (palm.y - this.smooth.y) * alpha;
    const dt = this.lastTime ? Math.max(0.012, (now - this.lastTime) / 1000) : 1 / 30;
    const instant = Math.hypot(this.smooth.x - prev.x, this.smooth.y - prev.y) / dt;
    this.speed += (instant - this.speed) * 0.4;
    this.lastTime = now;

    const travelRef = this.sampleBefore(now, 900);
    const travel = travelRef ? Math.hypot(this.smooth.x - travelRef.x, this.smooth.y - travelRef.y) : 0;

    return {
      palm: { ...this.smooth },
      span,
      width,
      facing: width / span,
      pinch: dist(lm[4], lm[8]) / span,
      tipY: lm[8].y,
      straight,
      extended,
      curled,
      extendedCount: extCount,
      // 五指张开：四指伸直 + 拇指不过度收拢
      openPalm: extCount >= 4 && straight.thumb > 0.7,
      curl,
      speed: this.speed,
      motion: this.speed,
      travel,
      at: now,
    };
  }

  /** 取 now - ms 之前最近的一条历史样本 */
  sampleBefore(now, ms) {
    const target = now - ms;
    for (let i = this.history.length - 1; i >= 0; i--) {
      if (this.history[i].t <= target) return this.history[i];
    }
    return null;
  }

  /** 画圈检测：最近 2.2 秒内，手掌绕轨迹质心累计转过的角度 */
  circularity(now) {
    const points = this.history.filter(p => now - p.t <= 2200);
    if (points.length < 10) return { signed: 0, total: 1, radius: 0 };
    const cx = points.reduce((s, p) => s + p.x, 0) / points.length;
    const cy = points.reduce((s, p) => s + p.y, 0) / points.length;
    let signed = 0, total = 0, radius = 0;
    for (let i = 1; i < points.length; i++) {
      const a0 = Math.atan2(points[i - 1].y - cy, points[i - 1].x - cx);
      const a1 = Math.atan2(points[i].y - cy, points[i].x - cx);
      let d = a1 - a0;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      signed += d;
      total += Math.abs(d);
    }
    points.forEach(p => { radius += Math.hypot(p.x - cx, p.y - cy); });
    radius /= points.length;
    // 半径太小的抖动直接判为无效画圈
    if (radius < 0.025) return { signed: 0, total: 1, radius };
    return { signed, total, radius };
  }
}
