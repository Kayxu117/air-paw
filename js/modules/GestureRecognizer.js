/**
 * 手势识别模块（Google MediaPipe Tasks Vision · HandLandmarker · VIDEO 模式）
 *
 * 职责：
 *   1. 打开摄像头（PC / 移动端前置）
 *   2. 初始化 HandLandmarker（本地 wasm + 本地模型，无需联网）
 *   3. 每一帧真实视频帧调用 detectForVideo，输出 21 个手部关键点
 *   4. 把关键点交给 GestureClassifier 做手势分类
 *   5. 向下游抛出手势事件（start / end）与逐帧采样
 *
 * 不再使用旧版 window.Hands（UMD）方案：旧方案没有可观测的推理状态，
 * 也无法保证视频帧真的进入模型。
 */
import { HandLandmarker, FilesetResolver } from '../../vendor/tasks-vision/vision_bundle.mjs';
import { GestureClassifier } from './GestureClassifier.js';
import { GESTURE_LIBRARY } from '../config/gestures.js';

const MODEL_PATH = './vendor/tasks-vision/hand_landmarker.task';
const WASM_PATH = './vendor/tasks-vision/wasm';

export class GestureRecognizer {
  constructor(video, callbacks = {}) {
    this.video = video;
    this.callbacks = callbacks;

    this.sensitivity = 0.65;
    this.running = false;
    this.busy = false;
    this.stream = null;
    this.landmarker = null;
    this.delegate = '—';
    this.classifier = new GestureClassifier();
    this.classifier.setSensitivity(65);

    this.frames = 0;
    this.fps = 0;
    this.fpsStarted = performance.now();
    this.lastTimestamp = 0;
    this.lastVideoTime = -1;
    this.inferenceMs = 0;
    this.consecutiveErrors = 0;

    this.missingFrames = 0;
    this.presentFrames = 0;
    this.handCount = 0;
    this.primary = null;
    this.pinch = false;

    this.isMobile = matchMedia('(pointer: coarse)').matches || /Android|iPhone|iPad/i.test(navigator.userAgent);
  }

  setSensitivity(percent) {
    this.sensitivity = percent / 100;
    this.classifier.setSensitivity(percent);
  }

  /** 初始化 HandLandmarker：优先 GPU，失败自动退回 CPU */
  async initLandmarker() {
    if (this.landmarker) return this.landmarker;
    this.callbacks.onStatus?.('loading', '正在加载手势模型…');

    const fileset = await FilesetResolver.forVisionTasks(WASM_PATH);
    const options = {
      baseOptions: { modelAssetPath: MODEL_PATH, delegate: 'GPU' },
      runningMode: 'VIDEO',
      numHands: 2,
      minHandDetectionConfidence: 0.5,
      minHandPresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    };

    try {
      this.landmarker = await HandLandmarker.createFromOptions(fileset, options);
      this.delegate = 'GPU';
    } catch (error) {
      console.warn('[GestureRecognizer] GPU 初始化失败，改用 CPU：', error);
      options.baseOptions.delegate = 'CPU';
      this.landmarker = await HandLandmarker.createFromOptions(fileset, options);
      this.delegate = 'CPU';
    }

    this.callbacks.onStatus?.('ready', `手势模型已就绪（${this.delegate}）`);
    return this.landmarker;
  }

  async start() {
    if (this.running) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('当前浏览器不支持摄像头，请使用新版 Chrome、Edge 或 Safari。');
    }

    this.callbacks.onStatus?.('loading', '正在打开摄像头…');
    this.stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: 'user',
        // 640×480 足够手部关键点使用，且能显著降低移动端推理延迟
        width: { ideal: 640 },
        height: { ideal: 480 },
        frameRate: { ideal: 30, max: 30 },
      },
      audio: false,
    });

    this.video.srcObject = this.stream;
    this.video.muted = true;
    this.video.playsInline = true;
    await this.video.play();

    await this.initLandmarker();

    this.running = true;
    this.classifier.reset(performance.now());
    this.callbacks.onStatus?.('active', `手势已连接（${this.delegate}）`);
    this.scheduleFrame();

    // 页面切到后台时主动重置手势状态，避免回来时卡在旧手势里。
    this.onVisibility = () => {
      if (!document.hidden) return;
      this.classifier.reset(performance.now());
      this.callbacks.onGesture?.({ present: false, speed: 0, pinch: false, at: performance.now(), source: 'camera' });
    };
    document.addEventListener('visibilitychange', this.onVisibility);
  }

  scheduleFrame() {
    if (!this.running) return;
    // 统一用 requestAnimationFrame 驱动，再用 video.currentTime 去重，
    // 保证“每个新视频帧只推理一次”。不把 requestVideoFrameCallback 当唯一驱动：
    // 部分无头浏览器 / 虚拟摄像头环境下它不会触发，会导致识别循环静默停摆。
    this.rafId = requestAnimationFrame(() => this.pump());
  }

  /** 取一帧真正的新视频帧送入模型（避免重复推理同一帧） */
  pump() {
    if (!this.running) return;
    if (this.busy || this.video.readyState < 2 || !this.landmarker) {
      this.scheduleFrame();
      return;
    }
    if (this.video.currentTime === this.lastVideoTime) {
      this.scheduleFrame();
      return;
    }
    this.lastVideoTime = this.video.currentTime;
    this.busy = true;

    const now = performance.now();
    const timestamp = Math.max(this.lastTimestamp + 1, Math.round(now));
    this.lastTimestamp = timestamp;

    try {
      const result = this.landmarker.detectForVideo(this.video, timestamp);
      this.consecutiveErrors = 0;
      this.consume(result, now);
    } catch (error) {
      this.consecutiveErrors++;
      console.warn('[GestureRecognizer] 推理失败：', error);
      this.callbacks.onError?.(error);
      if (this.consecutiveErrors === 5) this.callbacks.onStatus?.('error', '手势识别异常，正在重试');
    } finally {
      this.busy = false;
      this.scheduleFrame();
    }
  }

  consume(result, now) {
    const started = performance.now();
    this.frames++;
    if (now - this.fpsStarted > 600) {
      this.fps = Math.round(this.frames * 1000 / (now - this.fpsStarted));
      this.frames = 0;
      this.fpsStarted = now;
    }

    const rawHands = result?.landmarks || [];
    this.handCount = rawHands.length;

    if (!rawHands.length) {
      this.missingFrames++;
      this.presentFrames = 0;
      // 连续 4 帧无手才认定离开，单帧漏检不会打断手势
      if (this.missingFrames >= 4) {
        if (this.primary) this.classifier.reset(now);
        this.primary = null;
        this.pinch = false;
        this.callbacks.onGesture?.({ present: false, speed: 0, pinch: false, fps: this.fps, at: now, source: 'camera' });
      }
      // 没检测到手也要持续上报，否则调试面板会停在“未初始化”状态上
      this.emitDebug(now, null);
      return;
    }

    this.missingFrames = 0;
    this.presentFrames++;

    // 多手时取掌幅最大的一只作为主手
    let bestIndex = 0, bestSpan = -1;
    rawHands.forEach((hand, index) => {
      const span = Math.hypot(hand[0].x - hand[9].x, hand[0].y - hand[9].y);
      if (span > bestSpan) { bestSpan = span; bestIndex = index; }
    });

    // 镜像到屏幕坐标，保证“手往右移 = 光标往右移”
    const landmarks = rawHands[bestIndex].map(point => ({ x: 1 - point.x, y: point.y, z: point.z }));
    const handedness = result?.handednesses?.[bestIndex]?.[0]?.categoryName
      || result?.handedness?.[bestIndex]?.[0]?.categoryName || '—';

    // 关键点全部落在画面附近才算有效，避免半只手导致的错误姿态
    const valid = landmarks.every(p => p.x > -0.25 && p.x < 1.25 && p.y > -0.25 && p.y < 1.25);

    const classification = this.classifier.update(landmarks, now);
    const features = classification.features;

    this.pinch = classification.active === 'pinch' || features.pinch < 0.46;

    this.primary = {
      landmarks,
      handedness,
      palm: classification.palm,
      valid,
      gesture: classification.active,
    };

    // 1) 手势开始 / 结束事件 → 交给游戏交互层
    classification.events.forEach(event => {
      this.callbacks.onGestureEvent?.({
        id: event.id,
        name: GESTURE_LIBRARY[event.id]?.name || event.id,
        phase: event.phase,
        def: event.def,
        at: now,
      });
    });

    // 2) 逐帧采样（兼容原有按部位 / 速度的互动逻辑）
    this.callbacks.onGesture?.({
      present: true,
      x: classification.palm.x,
      y: classification.palm.y,
      speed: features.speed,
      pinch: this.pinch,
      gesture: classification.active,
      landmarks,
      fps: this.fps,
      at: now,
      source: 'camera',
    });

    this.inferenceMs = this.inferenceMs * 0.85 + (performance.now() - started) * 0.15;
    this.emitDebug(now, classification);
  }

  emitDebug(now, classification) {
    if (!this.callbacks.onDebug) return;
    this.callbacks.onDebug({
      camera: !!this.stream,
      landmarker: !!this.landmarker,
      delegate: this.delegate,
      running: this.running,
      hands: this.handCount,
      present: !!this.primary,
      valid: this.primary?.valid ?? false,
      handedness: this.primary?.handedness || '—',
      fps: this.fps,
      inferenceMs: +this.inferenceMs.toFixed(1),
      landmarks: this.primary?.landmarks || null,
      gesture: classification?.active || null,
      started: classification?.started?.id || null,
      ended: classification?.ended?.id || null,
      features: classification?.features || null,
      details: classification?.details || {},
      at: now,
    });
  }

  stop() {
    this.running = false;
    if (this.onVisibility) document.removeEventListener('visibilitychange', this.onVisibility);
    this.stream?.getTracks().forEach(track => track.stop());
    this.video.srcObject = null;
    try { this.landmarker?.close(); } catch (error) { /* 释放失败不影响页面 */ }
    this.landmarker = null;
    this.stream = null;
    this.primary = null;
    this.classifier.reset(performance.now());
    this.callbacks.onStatus?.('idle', '试玩模式');
  }
}
