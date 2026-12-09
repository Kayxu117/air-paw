/**
 * 程序化姿态层（与 GLB 动画片段叠加使用）。
 *
 * 独立动作库现在是 GLB 里的骨骼动画片段，但“呼吸、挤压、受惊抖动”这类
 * 细微反应更适合用数值插值实时生成：
 *   - 换任何模型都能复用，不需要额外烘焙动画；
 *   - 缺少对应片段时仍能给出可见反馈；
 *   - 幅度很小，不会覆盖骨骼动画本身。
 *
 * 单位说明：x / y 为世界单位偏移（舞台纵向可视高度约 10），
 * rotation 为弧度，scaleX / scaleY 为整体缩放倍率。
 */
export const ACTION_POSES = {
  idle:     { rotation: 0, scaleX: 1, scaleY: 1, x: 0, y: 0 },
  relax:    { rotation: -.045, scaleX: 1.035, scaleY: .975, x: 0, y: -.1 },
  enjoy:    { rotation: .035, scaleX: .99, scaleY: 1.015, x: 0, y: .03 },
  excited:  { rotation: 0, scaleX: 1.025, scaleY: .985, x: 0, y: .05 },
  startled: { rotation: -.08, scaleX: .94, scaleY: 1.07, x: 0, y: .4 },
  pinch:    { rotation: 0, scaleX: 1.1, scaleY: .9, x: 0, y: -.12 },

  // ===== 以下为 hand-gestures.md 中 8 种手势对应的姿态 =====
  // 手势按住期间保持，释放后回到 idle；周期性抖动在 CatAnimator3D 中叠加。
  press:    { rotation: 0, scaleX: 1.045, scaleY: .955, x: 0, y: .06 },   // 下压：身体轻晃
  nuzzle:   { rotation: .05, scaleX: 1.015, scaleY: .985, x: .1, y: -.02 }, // 画圈：歪头靠近
  approach: { rotation: 0, scaleX: 1.06, scaleY: 1.03, x: 0, y: .02 },    // 招手：主动靠近
  sitWatch: { rotation: 0, scaleX: .985, scaleY: 1.015, x: 0, y: .06 },   // 掌心静止：坐下看向手
  sniff:    { rotation: -.045, scaleX: 1.02, scaleY: .98, x: -.03, y: -.05 }, // 握拳：歪头嗅
  pawPlay:  { rotation: .03, scaleX: 1.03, scaleY: 1.005, x: 0, y: -.08 }, // 竖食指：伸爪扑握
  farewell: { rotation: 0, scaleX: .975, scaleY: 1, x: 0, y: .1 },        // 后退：坐下目送
};
