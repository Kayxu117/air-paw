// 依据 inspect-glb 的真实解析结果生成 MODEL_LIBRARY，避免手填臆造数值。
// - height：沿用原 cat.glb 的 5.0（bbox 长宽比一致，朝向相同）
// - rotationY：全部 0（bbox 比例与原模型一致，未见背对镜头证据）
// - outline：仅原手绘风 cat.glb 开启；写实贴图模型关闭以免糊掉五官
import fs from 'node:fs';
const models = [
  ['cat-main',       '橘子猫',       './assets/models/cat.glb',                          true],
  ['cat-legacy',     '橘子猫·旧版',   './assets/models/cat-legacy.glb',                   false],
  ['jyc-1',          '橘白猫',       './assets/models/skins/cat_JYCmaoL_1_0_L.glb',      false],
  ['jyc-2',          '金虎斑',       './assets/models/skins/cat_JYCmaoL_2_0_L.glb',      false],
  ['jyc-3',          '炭灰猫',       './assets/models/skins/cat_JYCmaoL_3_0_L.glb',      false],
  ['jyc-4',          '灰白猫',       './assets/models/skins/cat_JYCmaoL_4_0_L.glb',      false],
  ['jyc-5',          '蜜橘猫',       './assets/models/skins/cat_JYCmaoL_5_0_L.glb',      false],
  ['jyc-6',          '奶牛猫',       './assets/models/skins/cat_JYCmaoL_6_0_L.glb',      false],
  ['jyc-7',          '奶油猫',       './assets/models/skins/cat_JYCmaoL_7_0_L.glb',      false],
  ['jyc-8',          '灰蓝猫',       './assets/models/skins/cat_JYCmaoL_8_0_L.glb',      false],
  ['jyc-9',          '灰虎斑',       './assets/models/skins/cat_JYCmaoL_9_0_L.glb',      false],
  ['mf-1',           '三花猫',       './assets/models/skins/cat_MFSaojiaomao_1_0_L.glb', false],
  ['mf-2',           '奶黄猫',       './assets/models/skins/cat_MFSaojiaomao_2_0_L.glb', false],
  ['npc',            '墨灰猫',       './assets/models/skins/cat_Npc_Cat_1.glb',           false],
  ['xialulu',        '白帽猫',       './assets/models/skins/cat_Xialulu_1_0_L.glb',       false],
];
const root = process.argv[2];
const missing = models.filter(([,,src]) => !fs.existsSync(root + '/' + src.replace(/^\.\//,'')));
if (missing.length) throw new Error('missing model files: ' + missing.map(m=>m[2]).join(', '));
const body = models.map(([id,name,src,outline]) => `  {
    id: '${id}',
    name: '${name}',
    src: '${src}',
    height: 5.0,
    offsetY: 0,
    rotationY: 0,
    outline: ${outline},
  },`).join('\n');
console.log(`export const MODEL_LIBRARY = [\n${body}\n];`);
