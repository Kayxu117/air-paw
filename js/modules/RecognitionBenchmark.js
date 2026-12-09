/**
 * 真机识别率实测模块（Recognition Benchmark）
 *
 * 职责：
 *   1. 引导用户依次做 8 种手势，每个手势有「准备」与「采集」两个阶段
 *   2. 采集期间从 GestureRecognizer 的逐帧采样与手势事件中累计原始数据
 *   3. 按明确口径计算识别率并导出 JSON 报告
 *
 * 重要边界：
 *   - 本模块只做统计，不产生手势、不猜测结果。所有数字来自真实摄像头采集。
 *   - 统计类 BenchmarkAccumulator 不依赖 DOM，可离线用已知序列验证口径。
 *   - 虚拟摄像头 / 快速模式仅用于验证流程与统计逻辑，不代表真实识别率。
 */
import { GESTURE_LIBRARY } from '../config/gestures.js';

/** 实测顺序：与 GESTURE_LIBRARY 定义一致，便于与 TEST-CHECKLIST 对照 */
export const BENCHMARK_ORDER = [
  'press', 'circle', 'pinch', 'wave', 'palmStill', 'fist', 'indexTap', 'retreat',
];

const ratio = (a, b) => (b > 0 ? +(a / b).toFixed(4) : null);
const avg = list => (list.length ? +(list.reduce((s, v) => s + v, 0) / list.length).toFixed(1) : null);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/**
 * 单个手势的统计累加器。纯计算，不碰 DOM / 摄像头。
 *
 * 口径：
 *   totalFrames        采集窗口内收到的逐帧采样数（每个新视频帧一次）
 *   handFrames         其中检测到手的帧数（sample.present）
 *   targetFrames       其中分类结果等于目标手势的帧数（sample.gesture === id）
 *   handDetectionRate  handFrames / totalFrames —— 手部检出率
 *   frameAccuracy      targetFrames / handFrames —— 帧级命中率（目标手势生效帧占比）
 *   startEvents        窗口内所有手势 start 事件数
 *   correctStarts      目标手势的 start 次数 —— 真命中
 *   falseStarts        其他手势的 start 次数 —— 误触发
 *   eventAccuracy      correctStarts / startEvents —— 事件级命中率
 *   firstHitMs         从采集窗口开始到首次真命中的耗时；未命中为 null
 *   avgFps             窗口内有效 fps 均值
 *
 * 分母为 0 时一律返回 null（不是 0），避免把「没测到」伪装成「测出 0 分」。
 */
export class BenchmarkAccumulator {
  constructor(id, startedAt = 0) {
    this.id = id;
    this.name = GESTURE_LIBRARY[id]?.name || id;
    this.startedAt = startedAt;
    this.totalFrames = 0;
    this.handFrames = 0;
    this.targetFrames = 0;
    this.startEvents = 0;
    this.correctStarts = 0;
    this.falseStarts = 0;
    this.endEvents = 0;
    this.firstHitMs = null;
    this.fpsSamples = [];
    this.eventLog = [];
  }

  /** 逐帧采样：GestureRecognizer 的 onGesture 回调 */
  pushSample(sample = {}, now) {
    this.totalFrames++;
    if (sample.present) this.handFrames++;
    if (sample.gesture === this.id) this.targetFrames++;
    const fps = Number(sample.fps);
    if (Number.isFinite(fps) && fps > 0) this.fpsSamples.push(fps);
    return this;
  }

  /** 手势事件：GestureRecognizer 的 onGestureEvent 回调 */
  pushEvent(payload = {}, now) {
    const at = Number.isFinite(payload.at) ? payload.at : (now ?? 0);
    if (payload.phase === 'start') {
      this.startEvents++;
      if (payload.id === this.id) {
        this.correctStarts++;
        if (this.firstHitMs === null) this.firstHitMs = Math.max(0, Math.round(at - this.startedAt));
      } else {
        this.falseStarts++;
      }
    } else if (payload.phase === 'end') {
      this.endEvents++;
    }
    if (this.eventLog.length < 200) {
      this.eventLog.push({ id: payload.id || null, phase: payload.phase || null, at: Math.round(at) });
    }
    return this;
  }

  summary() {
    return {
      id: this.id,
      name: this.name,
      totalFrames: this.totalFrames,
      handFrames: this.handFrames,
      targetFrames: this.targetFrames,
      handDetectionRate: ratio(this.handFrames, this.totalFrames),
      frameAccuracy: ratio(this.targetFrames, this.handFrames),
      startEvents: this.startEvents,
      correctStarts: this.correctStarts,
      falseStarts: this.falseStarts,
      endEvents: this.endEvents,
      eventAccuracy: ratio(this.correctStarts, this.startEvents),
      firstHitMs: this.firstHitMs,
      avgFps: avg(this.fpsSamples),
      verdict: this.correctStarts > 0 ? 'hit' : this.handFrames > 0 ? 'miss' : 'no-hand',
      eventLog: this.eventLog,
    };
  }
}

/** 跨手势汇总：分子分母分别相加，不对百分比取平均（避免小样本权重失真） */
export function summarizeResults(results) {
  const sum = key => results.reduce((s, r) => s + (r[key] || 0), 0);
  const totalFrames = sum('totalFrames');
  const handFrames = sum('handFrames');
  const targetFrames = sum('targetFrames');
  const startEvents = sum('startEvents');
  const correctStarts = sum('correctStarts');
  return {
    totalFrames,
    handFrames,
    targetFrames,
    handDetectionRate: ratio(handFrames, totalFrames),
    frameAccuracy: ratio(targetFrames, handFrames),
    startEvents,
    correctStarts,
    eventAccuracy: ratio(correctStarts, startEvents),
    gesturesHit: results.filter(r => r.correctStarts > 0).length,
    gesturesTested: results.length,
    avgFps: avg(results.map(r => r.avgFps).filter(v => v !== null)),
  };
}

const CSS = `
.ab-panel{position:fixed;inset:0;z-index:9999;display:none;align-items:center;justify-content:center;
  background:rgba(18,22,28,.82);backdrop-filter:blur(6px);font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#f4f1ea}
.ab-panel.is-open{display:flex}
.ab-card{width:min(560px,92vw);max-height:88vh;overflow:auto;background:#242a33;border:1px solid #3b434f;
  border-radius:18px;padding:26px 28px;box-shadow:0 24px 70px rgba(0,0,0,.45)}
.ab-card h2{margin:0 0 6px;font-size:22px;letter-spacing:.02em}
.ab-sub{margin:0 0 18px;font-size:13px;line-height:1.6;color:#a9b3c0}
.ab-phase{font-size:12px;letter-spacing:.14em;color:#ffb877;text-transform:uppercase;margin-bottom:8px}
.ab-gesture{font-size:34px;font-weight:700;margin:4px 0 6px;color:#ffd9a0}
.ab-hint{font-size:14px;color:#c2cad4;margin-bottom:18px}
.ab-bar{height:8px;border-radius:99px;background:#151a21;overflow:hidden;margin-bottom:6px}
.ab-bar>i{display:block;height:100%;width:0;background:linear-gradient(90deg,#ff9d5c,#ffcf87);transition:width .12s linear}
.ab-timer{font-size:12px;color:#8f9bab;text-align:right;margin-bottom:20px}
.ab-actions{display:flex;gap:10px;flex-wrap:wrap;margin-top:18px}
.ab-btn{border:1px solid #4a5462;background:#313947;color:#f4f1ea;border-radius:10px;padding:10px 16px;
  font-size:14px;cursor:pointer;transition:.15s}
.ab-btn:hover:not(:disabled){background:#3d4655;border-color:#667285}
.ab-btn:disabled{opacity:.45;cursor:not-allowed}
.ab-btn.primary{background:#ff9d5c;border-color:#ff9d5c;color:#221810;font-weight:700}
.ab-btn.primary:hover:not(:disabled){background:#ffb277}
.ab-live{margin-top:16px;font-size:12px;color:#94a0ae;line-height:1.7;
  background:#1b2129;border:1px solid #333c48;border-radius:10px;padding:10px 12px}
.ab-live b{color:#dce3ec;font-variant-numeric:tabular-nums}
table.ab-report{width:100%;border-collapse:collapse;margin-top:12px;font-size:12px}
table.ab-report th,table.ab-report td{border-bottom:1px solid #363f4b;padding:7px 6px;text-align:right;
  font-variant-numeric:tabular-nums}
table.ab-report th:first-child,table.ab-report td:first-child{text-align:left}
table.ab-report th{color:#9aa6b4;font-weight:500}
.ab-note{font-size:12px;line-height:1.65;color:#9aa6b4;margin-top:16px}
.ab-note strong{color:#ffcf87}
.ab-launcher{position:fixed;right:20px;bottom:20px;z-index:9998;border:1px solid rgba(255,255,255,.18);
  background:#413a32;color:#fff8ef;border-radius:100px;padding:10px 16px;font-size:12px;font-weight:600;
  cursor:pointer;box-shadow:0 10px 26px rgba(0,0,0,.22);letter-spacing:.02em}
.ab-launcher:hover{background:#57493c}
`;

export class RecognitionBenchmark {
  constructor(opts = {}) {
    this.opts = opts;
    this.running = false;
    this.token = 0;
    this.current = null;
    this.results = [];
    this.report = null;
    this.panel = null;
    this.fast = false;
  }

  /** 只在一页里挂一次 DOM；纯统计单测不会调用它 */
  mount() {
    if (this.panel || typeof document === 'undefined') return this;
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);

    const panel = document.createElement('div');
    panel.className = 'ab-panel';
    panel.innerHTML = `
      <div class="ab-card" role="dialog" aria-modal="true" aria-label="识别率实测">
        <h2>真机识别率实测</h2>
        <p class="ab-sub">依次做 8 个手势，每项准备 3 秒、采集 6 秒。工具只统计你真实做出的动作，不会生成手势或编造数字。</p>
        <div class="ab-phase" id="ab-phase">待开始</div>
        <div class="ab-gesture" id="ab-gesture">—</div>
        <div class="ab-hint" id="ab-hint">请先开启摄像头，再开始实测。</div>
        <div class="ab-bar"><i id="ab-bar"></i></div>
        <div class="ab-timer" id="ab-timer">—</div>
        <div class="ab-live" id="ab-live">实时：等待开始</div>
        <div id="ab-result"></div>
        <div class="ab-actions">
          <button class="ab-btn primary" id="ab-start">开始实测</button>
          <button class="ab-btn" id="ab-stop" disabled>中止</button>
          <button class="ab-btn" id="ab-download" disabled>下载 JSON 报告</button>
          <button class="ab-btn" id="ab-close">关闭</button>
        </div>
        <p class="ab-note">口径：帧级命中率 = 目标手势生效帧 ÷ 有手帧；事件级命中率 = 正确触发 ÷ 全部触发。分母为 0 显示「—」，不会记成 0%。本数据仅代表本次设备、光线与距离条件。</p>
      </div>`;
    document.body.appendChild(panel);
    this.panel = panel;

    const launcher = document.createElement('button');
    launcher.className = 'ab-launcher';
    launcher.textContent = '识别率实测';
    launcher.title = '打开真机识别率实测面板';
    launcher.addEventListener('click', () => this.show());
    document.body.appendChild(launcher);
    this.launcher = launcher;

    this.el = {
      phase: panel.querySelector('#ab-phase'),
      gesture: panel.querySelector('#ab-gesture'),
      hint: panel.querySelector('#ab-hint'),
      bar: panel.querySelector('#ab-bar'),
      timer: panel.querySelector('#ab-timer'),
      live: panel.querySelector('#ab-live'),
      result: panel.querySelector('#ab-result'),
      start: panel.querySelector('#ab-start'),
      stop: panel.querySelector('#ab-stop'),
      download: panel.querySelector('#ab-download'),
      close: panel.querySelector('#ab-close'),
    };
    this.el.start.addEventListener('click', () => this.start());
    this.el.stop.addEventListener('click', () => this.stop('用户中止'));
    this.el.close.addEventListener('click', () => this.hide());
    this.el.download.addEventListener('click', () => this.download());
    return this;
  }

  show() { this.mount(); this.panel?.classList.add('is-open'); return this; }
  hide() { this.panel?.classList.remove('is-open'); return this; }

  /** 逐帧数据入口：由 main.js 在 onGesture 回调里转发 */
  pushSample(sample) {
    if (this.running && this.current) this.current.pushSample(sample);
  }

  /** 手势事件入口：由 main.js 在 onGestureEvent 回调里转发 */
  pushEvent(payload) {
    if (this.running && this.current) this.current.pushEvent(payload);
  }

  async countdown(ms, token) {
    const t0 = performance.now();
    while (this.running && token === this.token) {
      const left = ms - (performance.now() - t0);
      if (left <= 0) break;
      if (this.el) {
        this.el.bar.style.width = `${Math.min(100, (1 - left / ms) * 100).toFixed(1)}%`;
        this.el.timer.textContent = `剩余 ${(left / 1000).toFixed(1)} 秒`;
      }
      await sleep(80);
    }
  }

  renderLive() {
    if (!this.el || !this.current) return;
    const a = this.current;
    const pct = v => (v === null ? '—' : `${(v * 100).toFixed(0)}%`);
    this.el.live.innerHTML = `实时　有手帧 <b>${a.handFrames}/${a.totalFrames}</b>（${pct(a.handDetectionRate)}）`
      + `　目标帧 <b>${a.targetFrames}</b>　真命中 <b>${a.correctStarts}</b>　误触发 <b>${a.falseStarts}</b>`;
  }

  async start() {
    this.mount();
    const state = this.opts.getState?.() || {};
    if (!state.camera || !state.running) {
      if (this.el) this.el.hint.textContent = '请先点击「开启摄像头」并允许权限，再开始实测。';
      return false;
    }
    this.fast = new URLSearchParams(location.search).has('benchfast');
    const prepMs = this.fast ? 300 : 3000;
    const collectMs = this.fast ? 1200 : 6000;

    this.token++;
    this.running = true;
    this.results = [];
    this.report = null;
    if (this.el) {
      this.el.start.disabled = true;
      this.el.stop.disabled = false;
      this.el.download.disabled = true;
      this.el.result.replaceChildren();
      if (this.fast) this.el.hint.textContent = '快速模式：仅用于验证流程，数据不可作为识别率结论。';
    }

    const token = this.token;
    for (const id of BENCHMARK_ORDER) {
      if (!this.running || token !== this.token) break;
      const def = GESTURE_LIBRARY[id];
      if (this.el) {
        this.el.phase.textContent = `准备 · ${BENCHMARK_ORDER.indexOf(id) + 1}/${BENCHMARK_ORDER.length}`;
        this.el.gesture.textContent = def.name;
        this.el.hint.textContent = def.hint;
        this.el.bar.style.width = '0%';
      }
      await this.countdown(prepMs, token);
      if (!this.running || token !== this.token) break;

      // 每个手势独立起测：清空状态机，避免上一项的残留手势影响统计
      this.opts.onReset?.();
      const acc = new BenchmarkAccumulator(id, performance.now());
      this.current = acc;

      if (this.el) {
        this.el.phase.textContent = `采集中 · ${BENCHMARK_ORDER.indexOf(id) + 1}/${BENCHMARK_ORDER.length}`;
        this.el.bar.style.width = '0%';
      }
      const collector = setInterval(() => this.renderLive(), 200);
      await this.countdown(collectMs, token);
      clearInterval(collector);
      if (!this.running || token !== this.token) break;

      this.results.push(acc.summary());
      this.current = null;
      this.opts.onReset?.();
    }

    if (this.running && token === this.token) this.finish();
    if (this.el) {
      this.el.start.disabled = false;
      this.el.stop.disabled = true;
    }
    return true;
  }

  stop(reason = '已中止') {
    this.token++;
    this.running = false;
    this.current = null;
    if (this.el) {
      this.el.phase.textContent = reason;
      this.el.timer.textContent = '未生成完整报告';
      this.el.hint.textContent = '本次采集中止，不输出识别率数据。';
      this.el.bar.style.width = '0%';
    }
    return this;
  }

  finish() {
    const st = this.opts.getState?.() || {};
    const video = this.opts.getVideo?.();
    const now = new Date();
    this.report = {
      schema: 'airpaw.recognition-benchmark/1',
      generatedAt: now.toISOString(),
      disclaimer: '本数据由本机真实摄像头采集，仅代表本次设备、浏览器、光线、距离与灵敏度条件；工具只统计，不生成手势、不编造数字。快速模式数据不可作为识别率结论。',
      environment: {
        userAgent: navigator.userAgent,
        origin: location.origin,
        secureContext: window.isSecureContext,
        viewport: [innerWidth, innerHeight],
        delegate: st.delegate || null,
        cameraSize: video ? [video.videoWidth, video.videoHeight] : null,
        sensitivity: this.opts.getSensitivity?.() ?? null,
        fastMode: this.fast,
      },
      protocol: {
        order: BENCHMARK_ORDER,
        prepMs: this.fast ? 300 : 3000,
        collectMsPerGesture: this.fast ? 1200 : 6000,
        frameAccuracy: 'targetFrames / handFrames',
        eventAccuracy: 'correctStarts / startEvents',
        handDetectionRate: 'handFrames / totalFrames',
        zeroDenominator: 'null (显示为 —，不计为 0%)',
      },
      results: this.results,
      overall: summarizeResults(this.results),
    };
    this.renderReport();
    if (this.el) this.el.download.disabled = false;
    return this.report;
  }

  renderReport() {
    if (!this.el || !this.report) return;
    const pct = v => (v === null ? '—' : `${(v * 100).toFixed(0)}%`);
    const rows = this.report.results.map(r => `
      <tr><td>${r.name}</td><td>${pct(r.frameAccuracy)}</td><td>${pct(r.eventAccuracy)}</td>
      <td>${r.correctStarts}/${r.startEvents}</td><td>${r.falseStarts}</td>
      <td>${r.firstHitMs === null ? '—' : r.firstHitMs + 'ms'}</td></tr>`).join('');
    const o = this.report.overall;
    this.el.result.innerHTML = `
      <table class="ab-report">
        <thead><tr><th>手势</th><th>帧命中</th><th>事件命中</th><th>真命中/触发</th><th>误触</th><th>首次命中</th></tr></thead>
        <tbody>${rows}</tbody>
        <tfoot><tr><td><b>总体</b></td><td><b>${pct(o.frameAccuracy)}</b></td><td><b>${pct(o.eventAccuracy)}</b></td>
        <td colspan="3">识别到 ${o.gesturesHit}/${o.gesturesTested} 种 · 检出率 ${pct(o.handDetectionRate)} · ${o.avgFps ?? '—'} fps</td></tr></tfoot>
      </table>`;
    this.el.phase.textContent = '实测完成';
    this.el.hint.textContent = `采集 ${o.handFrames} 个有手帧，点击「下载 JSON 报告」保存原始数据。`;
  }

  getReport() { return this.report; }

  download() {
    if (!this.report) return false;
    const blob = new Blob([JSON.stringify(this.report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `airpaw-recognition-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  }
}
