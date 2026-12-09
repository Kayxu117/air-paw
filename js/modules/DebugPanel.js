/**
 * 开发者调试面板（默认完全隐藏，不影响原网页视觉）
 *
 * 打开方式：
 *   - 地址栏加 ?debug=1
 *   - 或按 Ctrl + Shift + D
 *
 * 用来确认：摄像头是否连接、模型是否初始化、关键点是否真的输出、
 * 当前手势候选/进度、事件是否成功触发。
 */
import { GESTURE_LIBRARY, GESTURE_PRIORITY } from '../config/gestures.js';

const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
];

const STYLE = `
#airpaw-debug{position:fixed;left:14px;bottom:14px;z-index:9999;width:268px;max-height:min(70vh,560px);
  display:flex;flex-direction:column;gap:8px;padding:12px 13px;border-radius:16px;overflow:auto;
  background:rgba(28,24,20,.92);color:#f6efe4;font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;
  box-shadow:0 18px 40px rgba(0,0,0,.28);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);}
#airpaw-debug.is-hidden{display:none}
#airpaw-debug header{display:flex;align-items:center;justify-content:space-between;gap:8px;font-weight:700;letter-spacing:.04em}
#airpaw-debug header button{all:unset;cursor:pointer;padding:2px 6px;border-radius:6px;color:#f6efe4;opacity:.6}
#airpaw-debug header button:hover{opacity:1;background:rgba(255,255,255,.1)}
#airpaw-debug .dbg-row{display:flex;justify-content:space-between;gap:10px;opacity:.86}
#airpaw-debug .dbg-row b{font-weight:600;color:#ffd9a8}
#airpaw-debug .dbg-ok{color:#8fe3a8}
#airpaw-debug .dbg-bad{color:#ff9a8b}
#airpaw-debug section{border-top:1px solid rgba(255,255,255,.14);padding-top:7px}
#airpaw-debug h4{margin:0 0 5px;font-size:11px;letter-spacing:.08em;opacity:.55;font-weight:600}
#airpaw-debug .g{display:grid;grid-template-columns:58px 1fr 34px;align-items:center;gap:6px;margin-bottom:3px}
#airpaw-debug .g span:first-child{opacity:.8}
#airpaw-debug .g .bar{height:5px;border-radius:99px;background:rgba(255,255,255,.13);overflow:hidden}
#airpaw-debug .g .bar i{display:block;height:100%;width:0;border-radius:99px;background:#ffb46a;transition:width .08s linear}
#airpaw-debug .g.is-active{color:#ffd9a8}
#airpaw-debug .g.is-active .bar i{background:#7bd88f}
#airpaw-debug .g em{font-style:normal;opacity:.55;text-align:right;font-size:11px}
#airpaw-debug .log{max-height:104px;overflow:auto;opacity:.9}
#airpaw-debug .log div{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;opacity:.75}
#airpaw-debug .log div b{color:#ffd9a8;font-weight:600}
#airpaw-landmark-canvas{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:3}
`;

export class DebugPanel {
  constructor() {
    this.root = null;
    this.canvas = null;
    this.ctx = null;
    this.video = null;
    this.rows = {};
    this.bars = {};
    this.logEl = null;
    this.logs = [];
    this.enabled = false;
  }

  mount(video) {
    if (this.root) return this;
    this.video = video;

    const style = document.createElement('style');
    style.textContent = STYLE;
    document.head.appendChild(style);

    const root = document.createElement('div');
    root.id = 'airpaw-debug';
    root.className = 'is-hidden';
    root.innerHTML = `
      <header><span>🐾 手势调试</span><button type="button" data-close title="收起">✕</button></header>
      <div class="dbg-row"><span>摄像头</span><b data-k="camera">—</b></div>
      <div class="dbg-row"><span>手部模型</span><b data-k="landmarker">—</b></div>
      <div class="dbg-row"><span>推理后端</span><b data-k="delegate">—</b></div>
      <div class="dbg-row"><span>检测到手</span><b data-k="hands">0 只</b></div>
      <div class="dbg-row"><span>关键点</span><b data-k="landmarks">—</b></div>
      <div class="dbg-row"><span>手性</span><b data-k="handedness">—</b></div>
      <div class="dbg-row"><span>帧率 / 耗时</span><b data-k="perf">—</b></div>
      <div class="dbg-row"><span>当前手势</span><b data-k="gesture">无</b></div>
      <section><h4>八种手势候选</h4><div data-k="gestures"></div></section>
      <section><h4>特征值</h4><div data-k="features" class="log"></div></section>
      <section><h4>事件日志</h4><div class="log" data-k="log"></div></section>
    `;
    document.body.appendChild(root);

    this.root = root;
    root.querySelector('[data-close]').addEventListener('click', () => this.toggle(false));

    GESTURE_PRIORITY.forEach(id => {
      const row = document.createElement('div');
      row.className = 'g';
      row.innerHTML = `<span>${GESTURE_LIBRARY[id].short}</span><span class="bar"><i></i></span><em>0%</em>`;
      root.querySelector('[data-k="gestures"]').appendChild(row);
      this.bars[id] = { row, fill: row.querySelector('i'), label: row.querySelector('em') };
    });

    ['camera', 'landmarker', 'delegate', 'hands', 'landmarks', 'handedness', 'perf', 'gesture', 'features']
      .forEach(key => { this.rows[key] = root.querySelector(`[data-k="${key}"]`); });
    this.logEl = root.querySelector('[data-k="log"]');

    // 在摄像头小窗上叠一层关键点画布
    const card = document.getElementById('camera-card');
    if (card) {
      const canvas = document.createElement('canvas');
      canvas.id = 'airpaw-landmark-canvas';
      canvas.width = 320;
      canvas.height = 240;
      card.appendChild(canvas);
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
    }
    return this;
  }

  toggle(force) {
    this.enabled = typeof force === 'boolean' ? force : !this.enabled;
    this.root?.classList.toggle('is-hidden', !this.enabled);
    if (!this.enabled && this.ctx) this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    return this.enabled;
  }

  update(state) {
    if (!this.enabled || !state) return;
    const ok = (el, text, good) => {
      el.textContent = text;
      el.className = good === undefined ? '' : good ? 'dbg-ok' : 'dbg-bad';
    };

    ok(this.rows.camera, state.camera ? '已连接' : '未连接', !!state.camera);
    ok(this.rows.landmarker, state.landmarker ? '已初始化' : '未初始化', !!state.landmarker);
    this.rows.delegate.textContent = state.delegate || '—';
    ok(this.rows.hands, `${state.hands || 0} 只`, (state.hands || 0) > 0);
    ok(this.rows.landmarks, state.landmarks ? `21 点 ${state.valid ? '有效' : '越界'}` : '无输出', !!state.landmarks);
    this.rows.handedness.textContent = state.handedness || '—';
    this.rows.perf.textContent = `${state.fps || 0} fps · ${state.inferenceMs || 0} ms`;
    this.rows.gesture.textContent = state.gesture ? GESTURE_LIBRARY[state.gesture]?.name || state.gesture : '无';

    Object.entries(this.bars).forEach(([id, bar]) => {
      const detail = state.details?.[id];
      const progress = detail ? Math.round(detail.progress * 100) : 0;
      bar.fill.style.width = `${progress}%`;
      bar.label.textContent = detail?.state === 'active' ? 'ON' : `${progress}%`;
      bar.row.classList.toggle('is-active', detail?.state === 'active');
    });

    if (state.features && this.rows.features) {
      const f = state.features;
      this.rows.features.innerHTML = [
        `伸展 ${f.extendedCount}/4 · 捏合 ${f.pinch} · 掌向 ${f.facing}`,
        `速度 ${f.speed} · 位移 ${f.travel} · 圈数 ${f.turns}`,
        `招手 ${f.strokes.wave} · 点指 ${f.strokes.tap} · 下压 ${f.pressDelta} · 后退 ${f.retreatRatio}`,
      ].map(line => `<div>${line}</div>`).join('');
    }

    this.drawLandmarks(state.landmarks);
  }

  /** 在摄像头预览上画 21 个关键点与骨骼连线 */
  drawLandmarks(landmarks) {
    if (!this.ctx || !this.canvas) return;
    const { width, height } = this.canvas;
    this.ctx.clearRect(0, 0, width, height);
    if (!landmarks) return;

    // 摄像头画面是镜像预览，这里再翻回去，保证叠加位置一致
    const project = point => ({ x: (1 - point.x) * width, y: point.y * height });

    this.ctx.lineWidth = 2;
    this.ctx.strokeStyle = 'rgba(255,180,106,.9)';
    HAND_CONNECTIONS.forEach(([a, b]) => {
      const p0 = project(landmarks[a]);
      const p1 = project(landmarks[b]);
      this.ctx.beginPath();
      this.ctx.moveTo(p0.x, p0.y);
      this.ctx.lineTo(p1.x, p1.y);
      this.ctx.stroke();
    });
    this.ctx.fillStyle = '#7bd88f';
    landmarks.forEach(point => {
      const p = project(point);
      this.ctx.beginPath();
      this.ctx.arc(p.x, p.y, 2.6, 0, Math.PI * 2);
      this.ctx.fill();
    });
  }

  pushEvent(payload) {
    const time = new Date().toLocaleTimeString('zh-CN', { hour12: false });
    const label = `${GESTURE_LIBRARY[payload.id]?.short || payload.id} ${payload.phase === 'start' ? '触发' : '释放'}`;
    this.logs.unshift(`<div>${time} <b>${label}</b></div>`);
    this.logs = this.logs.slice(0, 12);
    if (this.logEl) this.logEl.innerHTML = this.logs.join('');
  }
}
