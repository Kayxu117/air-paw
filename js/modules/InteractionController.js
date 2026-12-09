/**
 * 交互逻辑模块：手势事件优先，位置/速度为兜底。
 *
 * 优先级：
 *   1. 手势识别结果（8 种定义手势）——按住期间独占，释放后回到兜底逻辑
 *   2. 手掌位置分区 + 移动速度（原有玩法，鼠标/触摸试玩也走这条）
 *
 * 这样新增手势不会破坏原有“慢慢摸/快速摸/捏合”的交互手感。
 */
import { GESTURE_LIBRARY, AFFECTION_MAX } from '../config/gestures.js';

export const ZONES = {
  head: { label: '头部', hint: '摸摸脑袋，呼噜呼噜' },
  chin: { label: '下巴', hint: '下巴最舒服啦' },
  back: { label: '背部', hint: '顺着毛毛轻轻摸' },
  tail: { label: '尾巴', hint: '尾巴轻轻碰就好' },
  paws: { label: '猫爪', hint: '爪爪也要贴贴' },
  outside: { label: '—', hint: '把手移到猫咪身上' },
};

export class InteractionController {
  constructor(animator, callbacks = {}) {
    this.animator = animator;
    this.callbacks = callbacks;
    this.gesture = { present: false, speed: 0 };
    this.zone = 'outside';
    this.zoneCandidate = 'outside';
    this.zoneSince = 0;
    this.action = 'idle';
    this.actionSince = 0;
    this.affection = 0;
    this.lastPetSound = 0;
    this.enabled = true;

    // 手势状态：同一时间只允许一个手势生效（优先级由分类模块保证）
    this.activeGesture = null;
    this.gestureDef = null;
  }

  getZone(x, y) {
    // 舞台归一化坐标；各区域略有重叠，优先头部、下巴与猫爪。
    if (x < .23 || x > .77 || y < .16 || y > .9) return 'outside';
    if (y < .44 && x > .35 && x < .65) return 'head';
    if (y < .55 && x > .38 && x < .62) return 'chin';
    if (y > .72 && x > .36 && x < .64) return 'paws';
    if (x < .37 && y > .42) return 'tail';
    if (y >= .44 && y <= .78) return 'back';
    return 'outside';
  }

  /** 手势开始 / 释放事件（来自 GestureClassifier 的状态机） */
  onGestureEvent(payload) {
    if (!this.enabled) return;
    const def = payload.def || GESTURE_LIBRARY[payload.id];
    if (!def) return;

    if (payload.phase === 'start') {
      this.activeGesture = payload.id;
      this.gestureDef = def;
      this.setAction(def.action, true);
      this.animator.model.setExpression(def.expression, true);
      // setAction 内部已经处理了 pinch / startled，这里只补呼噜与抚摸音
      if (def.sound && !['pinch', 'startled'].includes(def.action)) this.callbacks.onSound?.(def.sound);
      this.callbacks.onGestureState?.(def, true, payload.id);
      return;
    }

    if (this.activeGesture === payload.id) this.releaseGesture();
  }

  releaseGesture() {
    const def = this.gestureDef;
    const id = this.activeGesture;
    this.activeGesture = null;
    this.gestureDef = null;
    this.actionSince = 0;
    this.setAction('idle', true);
    this.animator.model.setExpression('neutral');
    this.callbacks.onGestureState?.(def, false, id);
  }

  onGesture(sample) {
    if (!this.enabled) return;
    this.gesture = sample;

    if (!sample.present) {
      this.zone = 'outside';
      if (this.activeGesture) this.releaseGesture();
      this.setAction('idle');
      this.callbacks.onGestureUI?.(sample, this.zone);
      return;
    }

    const nextZone = this.getZone(sample.x, sample.y);
    const now = sample.at || performance.now();
    if (nextZone !== this.zoneCandidate) { this.zoneCandidate = nextZone; this.zoneSince = now; }
    // 部位切换需要稳定 110ms，防止边界抖动。
    if (nextZone !== this.zone && now - this.zoneSince > 110) {
      this.zone = nextZone;
      this.callbacks.onZone?.(this.zone);
    }

    // 手势按住期间：动作与表情由手势决定，位置/速度不再覆盖
    if (this.activeGesture) {
      this.callbacks.onGestureUI?.(sample, this.zone);
      return;
    }

    let next = 'idle';
    let expression = 'neutral';
    const pointerPinch = sample.pinch && sample.source === 'pointer';
    if (this.zone !== 'outside') {
      if (pointerPinch && ['head', 'chin'].includes(this.zone)) {
        next = 'pinch'; expression = 'pinch';
      } else if (sample.speed > 3.7) {
        next = 'startled'; expression = 'surprised';
      } else if (sample.speed > 1.45) {
        next = 'excited'; expression = this.zone === 'tail' ? 'angry' : 'happy';
      } else if (sample.speed > .075) {
        if (this.zone === 'chin') { next = 'enjoy'; expression = 'love'; }
        else if (this.zone === 'head' || this.zone === 'back') { next = 'relax'; expression = 'bliss'; }
        else if (this.zone === 'tail') { next = 'excited'; expression = 'surprised'; }
        else { next = 'enjoy'; expression = 'happy'; }
      }
    }
    // 普通动作至少保持 260ms；捏脸和受惊可立即响应。
    if (next !== this.action && (['pinch', 'startled'].includes(next) || now - this.actionSince > 260)) {
      this.setAction(next);
      this.actionSince = now;
    }
    this.animator.model.setExpression(expression);
    this.callbacks.onGestureUI?.(sample, this.zone);
  }

  setAction(action, force = false) {
    if (!force && this.action === action) return;
    this.action = action;
    this.animator.setAction(action, force);
    const now = performance.now();
    if (action === 'pinch') this.callbacks.onSound?.('pinch');
    if (action === 'startled') this.callbacks.onSound?.('startled');
    if (['relax', 'enjoy', 'excited'].includes(action) && now - this.lastPetSound > 300) {
      this.callbacks.onSound?.('pet'); this.lastPetSound = now;
    }
    this.callbacks.onAction?.(action);
  }

  update(dt) {
    // 亲密值是累计型数值：只增不减，100% 为硬上限。
    // 静置、受惊都不再倒扣，避免“摸了半天反而退回 0”的挫败感。
    if (this.affection < AFFECTION_MAX) {
      let gain = 0;
      if (this.gestureDef) {
        // 手势生效期间按手势定义的速率累积，不再判断速度。
        gain = this.gestureDef.affection;
      } else {
        const petting = this.gesture.present && this.zone !== 'outside' && this.gesture.speed > .075;
        if (this.action === 'pinch') gain = 1.8;
        else if (petting) gain = Math.min(2.4, .35 + this.gesture.speed * .5);
      }
      if (gain > 0) this.affection = Math.min(AFFECTION_MAX, this.affection + gain * dt);
    }
    this.callbacks.onAffection?.(this.affection);
  }

  /** 回填已保存的亲密值（启动时读取 localStorage），并夹到合法区间 */
  setAffection(value) {
    const next = Number(value);
    this.affection = Number.isFinite(next) ? Math.min(AFFECTION_MAX, Math.max(0, next)) : 0;
    this.callbacks.onAffection?.(this.affection);
    return this.affection;
  }
}
