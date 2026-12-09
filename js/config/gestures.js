/**
 * ====================【手势定义区】====================
 * 严格对应 hand-gestures.md 中的 8 种手势，不增不减。
 * 想调整手感（更容易/更难触发），只改这里的 hold / release / cooldown 与下方阈值即可。
 *
 * hold      : 条件需要连续保持多久才算触发（毫秒）
 * release   : 条件消失后，延迟多久判定释放（毫秒，防抖）
 * cooldown  : 释放后多久内不再重复触发（毫秒）
 * action    : 对应 assets.js 中 ACTION_LIBRARY 的动作键
 * expression: 对应 assets.js 中的表情键
 * sound     : 对应 AudioManager 中的音效键（null 表示不出声）
 * affection : 手势保持期间每秒累积的亲密值。亲密值是累计型数值，只增不减，
 *             100 为硬上限；速率按“连续撸 2–3 分钟到满值”标定。
 */
export const GESTURE_LIBRARY = {
  press: {
    name: '张开掌缓慢下压', short: '下压', hold: 420, release: 300, cooldown: 900,
    action: 'press', expression: 'bliss', sound: 'purr', affection: 0.6,
    hint: '手掌张开，慢慢向下压',
  },
  circle: {
    name: '张开掌空中画圈', short: '画圈', hold: 120, release: 420, cooldown: 1100,
    action: 'nuzzle', expression: 'love', sound: 'pet', affection: 0.8,
    hint: '手掌张开，小范围画两圈',
  },
  pinch: {
    name: '捏合静止（捏脸）', short: '捏脸', hold: 460, release: 260, cooldown: 600,
    action: 'pinch', expression: 'pinch', sound: 'pinch', affection: 1.6,
    hint: '拇指和食指轻轻捏住',
  },
  wave: {
    name: '连续招手', short: '招手', hold: 120, release: 420, cooldown: 1100,
    action: 'approach', expression: 'happy', sound: 'pet', affection: 0.7,
    hint: '手掌半张，手指来回屈伸',
  },
  palmStill: {
    name: '掌心朝前静止', short: '停手', hold: 620, release: 320, cooldown: 700,
    action: 'sitWatch', expression: 'neutral', sound: null, affection: 0.3,
    hint: '掌心朝向镜头，保持不动',
  },
  fist: {
    name: '握拳静止', short: '握拳', hold: 560, release: 300, cooldown: 800,
    action: 'sniff', expression: 'sleepy', sound: null, affection: 0.4,
    hint: '握起拳头，保持一下',
  },
  indexTap: {
    name: '竖食指上下轻点', short: '点指', hold: 120, release: 400, cooldown: 1000,
    action: 'pawPlay', expression: 'happy', sound: 'pet', affection: 0.7,
    hint: '只竖起食指，上下点两下',
  },
  retreat: {
    name: '张开掌缓慢后退', short: '后退', hold: 520, release: 350, cooldown: 1000,
    action: 'farewell', expression: 'bliss', sound: null, affection: 0.5,
    hint: '手掌张开，慢慢往后移',
  },
};

/** 亲密值上限：累计型，只增不减，到顶后不再累加 */
export const AFFECTION_MAX = 100;

/**
 * 优先级：同一帧多个手势同时满足时，只让最靠前的一个生效。
 * 捏合、握拳、竖食指最容易与其他手势混淆，因此放在最前面。
 */
export const GESTURE_PRIORITY = ['pinch', 'fist', 'indexTap', 'wave', 'circle', 'press', 'retreat', 'palmStill'];

/** 基础判定阈值；灵敏度滑杆会在此基础上做缩放。 */
export const GESTURE_THRESHOLDS = {
  extendStraight: 0.84,   // 手指伸直度阈值（0~1，越大越要求笔直）
  curlStraight: 0.66,     // 判定为弯曲的伸直度上限
  pinchClose: 0.42,       // 拇指-食指尖距 / 掌长，小于此值视为捏合
  pinchOpen: 0.62,        // 大于此值视为捏合解除（迟滞）
  palmFacing: 0.78,       // 掌宽 / 掌长，越大越接近“掌心朝镜头”
  stillMotion: 0.024,     // 静止判定基准：手掌移动速度上限（由灵敏度曲线换算后使用）
  pressDelta: 0.032,      // 下压基准：约 0.45 秒内的向下位移（由灵敏度曲线换算后使用）
  retreatRatio: 0.93,     // 后退：约 0.55 秒内掌长缩小到原来的比例
  waveStrokes: 3,         // 招手：方向反转次数（约等于 2 次屈伸）
  tapStrokes: 3,          // 点指：方向反转次数
};
