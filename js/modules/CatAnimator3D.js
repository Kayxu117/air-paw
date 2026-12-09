import * as THREE from 'three';
import { ACTION_LIBRARY } from '../config/assets.js';
import { ACTION_POSES } from './ActionPoses.js';

/** 片段名归一化：'Armature|Armature|Idle Alert' → 'idlealert'，避免导出前缀不一致 */
const normalize = name => String(name || '').toLowerCase().replace(/^.*\|/, '').replace(/[^a-z0-9]/g, '');

const FADE = .26;          // 片段交叉淡化时长（秒）
const IDLE_CLIP = 'Sit And Watch';

/**
 * ====================【动画加载模块】====================
 * 只负责“动作”：把逻辑动作名映射到 GLB 动画片段，做交叉淡化，
 * 再叠加 ActionPoses 里的轻微程序化姿态。
 *
 * 与模型的关系是弱绑定：片段按名字查找，找不到就回退到 idle，
 * 因此换猫（换 GLB）不需要改这里的任何代码。
 */
export class CatAnimator3D {
  constructor(model) {
    this.model = model;
    this.pivot = model.pivot;
    this.mixer = null;
    this.actions = new Map();
    this.active = null;
    this.activeClip = null;

    this.current = 'idle';
    this.previous = 'idle';
    this.time = 0;
    this.actionStarted = 0;
    // 体型：只影响横向体积（X/Z），高度与落地位置保持不变
    this.fat = 1;
    this.useMorphFat = false;
    this.pose = { ...ACTION_POSES.idle };
    this.onActionChange = null;
  }

  /** 模型加载完成后调用：按当前模型的片段重建 Action 表 */
  bind() {
    this.mixer = this.model.mixer;
    this.actions.clear();
    this.active = null;
    this.activeClip = null;
    if (!this.mixer) return;

    this.model.clips.forEach(clip => {
      const action = this.mixer.clipAction(clip);
      // 待机片段循环播放；其余片段表示“一个动作”，播完停在末帧保持姿势，
      // 由手势释放事件决定何时淡出，而不是被定时器强制打断。
      const looping = normalize(clip.name) === normalize(IDLE_CLIP);
      action.loop = looping ? THREE.LoopRepeat : THREE.LoopOnce;
      action.clampWhenFinished = !looping;
      this.actions.set(normalize(clip.name), action);
    });

    this.current = 'idle';
    this.playClip(ACTION_LIBRARY.idle?.clip);
  }

  setAction(id, force = false) {
    const def = ACTION_LIBRARY[id];
    const preset = def?.preset || 'idle';
    if (!force && preset === this.current) return;
    // 受惊是突发的一次性反应，短时间内不被其它动作打断
    if (!force && this.current === 'startled' && this.time - this.actionStarted < .6) return;

    this.previous = this.current;
    this.current = preset;
    this.actionStarted = this.time;
    this.playClip(def?.clip);
    this.onActionChange?.(preset, def?.name || preset);
  }

  /** 切换到某个片段；clip 为空表示该动作没有片段，淡回待机 */
  playClip(clipName) {
    if (!this.mixer) return;
    const key = normalize(clipName);
    const next = clipName ? this.actions.get(key) : null;

    if (!next) {
      const idle = this.actions.get(normalize(IDLE_CLIP));
      if (idle && this.active !== idle) this.crossFade(this.active, idle, .3);
      return;
    }
    if (next === this.active) {
      if (next.loop === THREE.LoopOnce) next.reset().play();
      return;
    }
    this.crossFade(this.active, next, FADE);
  }

  crossFade(from, to, duration) {
    to.reset();
    to.enabled = true;
    to.setEffectiveTimeScale(1);
    to.setEffectiveWeight(1);
    to.play();
    if (from && from !== to) from.crossFadeTo(to, duration, false);
    else to.fadeIn(duration);
    this.active = to;
    this.activeClip = to.getClip()?.name || null;
  }

  /**
   * 体型（胖瘦）：percent 100 = 原样，75 = 瘦，130 = 胖。
   * 只有 X / Z 参与缩放，Y（高度）恒为基准，所以猫不会整体变大变小，
   * 脚底贴地也不受影响（alignToGround 只依赖 Y）。
   */
  setBody(percent) {
    this.fat = Math.min(1.35, Math.max(.7, percent / 100));
    // 模型自带 Fat blend shape 时优先用网格膨胀：骨骼与高度都不动，胖得更自然；
    // 没有该 morph 时返回 false，退回上面的横向缩放。
    const influence = Math.min(1, Math.max(0, (this.fat - .75) / .55));
    this.useMorphFat = !!this.model.setMorph?.('Fat', influence);
  }

  update(dt) {
    const step = Math.min(dt, .05);
    this.time += step;
    this.mixer?.update(step);

    const elapsed = this.time - this.actionStarted;
    if (this.current === 'startled' && elapsed > .9) this.setAction('idle', true);

    // 姿态平滑过渡
    const target = ACTION_POSES[this.current] || ACTION_POSES.idle;
    const blend = 1 - Math.exp(-step * (this.current === 'startled' ? 18 : 10));
    Object.keys(target).forEach(key => { this.pose[key] += (target[key] - this.pose[key]) * blend; });

    const t = this.time;
    let x = this.pose.x, y = this.pose.y, rotation = this.pose.rotation;
    let sx = this.pose.scaleX, sy = this.pose.scaleY;

    // 在骨骼动画之上的细微叠加：呼吸、摇摆、抖动
    if (this.current === 'idle') { sy += Math.sin(t * 2.1) * .008; y += Math.sin(t * 1.7) * .012; }
    if (this.current === 'relax') { rotation += Math.sin(t * 1.8) * .014; sy += Math.sin(t * 2.4) * .01; }
    if (this.current === 'enjoy') { rotation += Math.sin(t * 3.2) * .03; x += Math.sin(t * 2.2) * .04; }
    if (this.current === 'excited') { rotation += Math.sin(t * 9) * .06; y += Math.abs(Math.sin(t * 6)) * .07; }
    if (this.current === 'startled') { x += Math.sin(t * 42) * .03 * Math.max(0, 1 - elapsed); }
    if (this.current === 'pinch') { sx += Math.sin(elapsed * 15) * .02 * Math.max(0, 1 - elapsed); }
    if (this.current === 'press') { y += Math.sin(t * 3.2) * .01; sy += Math.sin(t * 6) * .006; }
    if (this.current === 'nuzzle') { x += Math.sin(t * 2.4) * .04; rotation += Math.sin(t * 2) * .016; }
    if (this.current === 'approach') { y += Math.abs(Math.sin(t * 3)) * .022; rotation += Math.sin(t * 2.6) * .018; }
    if (this.current === 'sitWatch') { sy += Math.sin(t * 2.2) * .005; }
    if (this.current === 'sniff') { y += Math.sin(t * 4.2) * .014; rotation += Math.sin(t * 3.4) * .012; }
    if (this.current === 'pawPlay') { y += Math.abs(Math.sin(t * 7)) * .04; x += Math.sin(t * 5.5) * .03; }
    if (this.current === 'farewell') { y += Math.sin(t * 1.6) * .009; }

    const fat = this.useMorphFat ? 1 : this.fat;
    this.pivot.position.set(x, y, 0);
    this.pivot.rotation.set(0, 0, rotation);
    // Y 只由姿态决定：体型滑杆不改变高度像素，也不影响落地
    this.pivot.scale.set(sx * fat, sy, fat);
  }
}
