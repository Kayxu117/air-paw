/**
 * 素材清单：模型（GLB）、表情、动作片段三者完全解耦。
 * 替换素材时通常只改本文件，不需要改动手势识别与交互核心代码。
 */

// ====================【模型素材加载区】====================
// 每只猫一条配置，右侧九宫格按顺序渲染。
//   src        : .glb / .gltf 文件路径（建议单文件 .glb，贴图内嵌）
//   height     : 归一化后的世界高度，越大越占屏；用于抹平不同模型的原始尺寸差异
//   offsetY    : 落地后的上下微调（负值下移），用于对齐脚底与地面
//   rotationY  : 朝向修正（弧度）。0 = 面向镜头；模型背对镜头时填 Math.PI
//   pending    : 占位卡，尚未导入模型，点击无反应，仅提示“待导入”
//
// 新增一只猫：把 .glb 放进 assets/models/，在下面追加一条即可，
// 动画与手势逻辑会自动复用，无需重新配置动作。
export const MODEL_LIBRARY = [
  {
    id: 'cat-legacy',
    name: '橘子猫',
    src: './assets/models/cat-legacy.glb',
    height: 5.0,
    offsetY: 0,
    rotationY: 0,
    outline: false,
    // 旧版模型绑定姿势是短腿坐姿，直接拍封面只剩一个头；先用站立片段拍封面
    thumbClip: 'SitAndWatch',
  },
  {
    id: 'jyc-1',
    name: '橘白猫',
    src: './assets/models/skins/cat_JYCmaoL_1_0_L.glb',
    height: 5.0,
    offsetY: 0,
    rotationY: 0,
    outline: false,
  },
  {
    id: 'jyc-2',
    name: '金虎斑',
    src: './assets/models/skins/cat_JYCmaoL_2_0_L.glb',
    height: 5.0,
    offsetY: 0,
    rotationY: 0,
    outline: false,
  },
  {
    id: 'jyc-3',
    name: '炭灰猫',
    src: './assets/models/skins/cat_JYCmaoL_3_0_L.glb',
    height: 5.0,
    offsetY: 0,
    rotationY: 0,
    outline: false,
  },
  {
    id: 'jyc-4',
    name: '灰白猫',
    src: './assets/models/skins/cat_JYCmaoL_4_0_L.glb',
    height: 5.0,
    offsetY: 0,
    rotationY: 0,
    outline: false,
  },
  {
    id: 'jyc-5',
    name: '蜜橘猫',
    src: './assets/models/skins/cat_JYCmaoL_5_0_L.glb',
    height: 5.0,
    offsetY: 0,
    rotationY: 0,
    outline: false,
  },
  {
    id: 'jyc-6',
    name: '奶牛猫',
    src: './assets/models/skins/cat_JYCmaoL_6_0_L.glb',
    height: 5.0,
    offsetY: 0,
    rotationY: 0,
    outline: false,
  },
  {
    id: 'jyc-7',
    name: '奶油猫',
    src: './assets/models/skins/cat_JYCmaoL_7_0_L.glb',
    height: 5.0,
    offsetY: 0,
    rotationY: 0,
    outline: false,
  },
  {
    id: 'jyc-8',
    name: '灰蓝猫',
    src: './assets/models/skins/cat_JYCmaoL_8_0_L.glb',
    height: 5.0,
    offsetY: 0,
    rotationY: 0,
    outline: false,
  },
  {
    id: 'jyc-9',
    name: '灰虎斑',
    src: './assets/models/skins/cat_JYCmaoL_9_0_L.glb',
    height: 5.0,
    offsetY: 0,
    rotationY: 0,
    outline: false,
  },
  {
    id: 'mf-1',
    name: '三花猫',
    src: './assets/models/skins/cat_MFSaojiaomao_1_0_L.glb',
    height: 5.0,
    offsetY: 0,
    rotationY: 0,
    outline: false,
  },
  {
    id: 'mf-2',
    name: '奶黄猫',
    src: './assets/models/skins/cat_MFSaojiaomao_2_0_L.glb',
    height: 5.0,
    offsetY: 0,
    rotationY: 0,
    outline: false,
  },
  {
    id: 'npc',
    name: '墨灰猫',
    src: './assets/models/skins/cat_Npc_Cat_1.glb',
    height: 5.0,
    offsetY: 0,
    rotationY: 0,
    outline: false,
  },
  {
    id: 'xialulu',
    name: '白帽猫',
    src: './assets/models/skins/cat_Xialulu_1_0_L.glb',
    height: 5.0,
    offsetY: 0,
    rotationY: 0,
    outline: false,
  },
];

// ====================【表情素材加载区】====================
// 当前 GLB 没有面部 morph target（单材质、无表情通道），因此表情用于驱动：
// 情绪文案、顶部圆形徽标、以及不同动作片段的选取。
// 若后续模型带有 morph target 或表情贴图槽，只需在此补 faceMorph 映射，
// 由 CatModel3D.setExpression() 写入即可，不影响其它模块。
export const EXPRESSION_LIBRARY = {
  neutral:   { name: '平静', emoji: '😌' },
  happy:     { name: '开心', emoji: '😸' },
  love:      { name: '喜欢', emoji: '😽' },
  bliss:     { name: '享受', emoji: '😻' },
  sleepy:    { name: '困倦', emoji: '😴' },
  surprised: { name: '受惊', emoji: '🙀' },
  angry:     { name: '嫌弃', emoji: '😾' },
  pinch:     { name: '捏脸', emoji: '😳' },
};

// ====================【动画素材加载区】====================
// clip 为 GLB 内部的动画片段名，匹配时忽略大小写和 "Armature|" 前缀，
// 因此 clip 写 'Idle Alert' 即可对上 'Armature|Armature|Idle Alert'。
// clip: null 表示该动作没有对应片段，只使用程序化姿态（呼吸、抖动、挤压），
// 这样换模型时即使缺少某个片段也不会报错或卡住。
export const ACTION_LIBRARY = {
  // 原有玩法（位置 + 速度）
  // 待机用“坐着看人”的片段：正面、面部可见，最适合作为撸猫的基准姿态
  idle:     { name: '待机呼吸', preset: 'idle', clip: 'Sit And Watch' },
  relax:    { name: '舒服伸展', preset: 'relax', clip: 'Lie Down' },
  enjoy:    { name: '呼噜蹭手', preset: 'enjoy', clip: 'HeadTiltRub' },
  excited:  { name: '开心摇摆', preset: 'excited', clip: 'PawSwat' },
  startled: { name: '受惊后仰', preset: 'startled', clip: null },
  pinch:    { name: '捏脸翻滚', preset: 'pinch', clip: 'Roll Over' },

  // ===== 8 种手势对应的动作（hand-gestures.md）=====
  press:    { name: '眯眼轻晃', preset: 'press', clip: 'Lie Down' },
  nuzzle:   { name: '歪头蹭手', preset: 'nuzzle', clip: 'HeadTiltRub' },
  approach: { name: '靠近竖尾', preset: 'approach', clip: 'Approach' },
  sitWatch: { name: '坐下看手', preset: 'sitWatch', clip: 'Sit And Watch' },
  sniff:    { name: '嗅嗅拳头', preset: 'sniff', clip: 'HeadTiltSniff' },
  pawPlay:  { name: '伸爪扑握', preset: 'pawPlay', clip: 'PawSwat' },
  farewell: { name: '坐下目送', preset: 'farewell', clip: 'Idle Alert' },
};

// ====================【场景与镜头】====================
// 正交改为轻微透视：保持原有构图比例的同时让 3D 模型有体积感。
// viewHeight 对应舞台纵向可视高度（世界单位），与原 2D 布局数值保持一致。
export const SCENE_3D = {
  fov: 20,            // 略长焦：保留体积感，同时避免近处头部被透视放大过多
  viewHeight: 10,
  viewHeightMobile: 11.8,
  groundY: -3.35,      // 猫脚落地高度
  ambient: 1.9,        // 环境光强度
  keyLight: 2.4,       // 主光强度
  rimLight: 0.9,       // 轮廓光强度
  exposure: 1.05,
};

// bodySize 是体型（胖瘦）百分比：100 = 原样，75 = 瘦，130 = 胖。
// 只改变横向体积，高度与落地位置不变。
export const DEFAULT_SETTINGS = { bodySize: 100, sensitivity: 65, sound: true };
