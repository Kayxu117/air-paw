# 掌心喵 · 隔空撸猫（3D 版）

MediaPipe HandLandmarker 手势识别 + Three.js 3D 猫咪。手在摄像头前做手势，猫咪会给出对应的动作反馈；鼠标 / 触摸可试玩。

> 当前模型库：**14 只猫**（见第三节），全部为带蒙皮骨骼与 8 段动画的 GLB。
> 真实摄像头接入已跑通（本地 wasm + task，GPU 优先自动回退 CPU）；验证证据见第八节。

## 一、运行

```bash
cd air-paw
python -m http.server 5173
```

浏览器打开 `http://localhost:5173`（本机用 http 即可，摄像头允许；**不要用 https**）。
调试模式：`http://localhost:5173/?debug=1`，或按 `Ctrl + Shift + D`。
纯试玩（不开摄像头）：`http://localhost:5173/?demo=1`。

手机 / 平板需要 HTTPS 才能调用摄像头，需先部署到 GitHub Pages 等静态托管。

## 二、目录结构

```
air-paw/
├─ index.html              页面结构（未改动原有布局）
├─ styles.css              视觉样式（仅在末尾追加 3D 相关状态）
├─ assets/models/          14 只猫的 GLB（cat-legacy.glb + skins/，模型与动画独立）
├─ js/
│  ├─ main.js              页面接线、模型网格、参数面板、调试面板
│  ├─ config/
│  │  ├─ assets.js         【模型素材加载区】【表情素材加载区】【动画素材加载区】
│  │  └─ gestures.js       【手势定义区】8 种手势的持续时间、阈值、动作映射
│  └─ modules/
│     ├─ CatModel3D.js     =模型加载模块=（GLB 加载、尺寸归一化、落地对齐、缩略图）
│     ├─ CatAnimator3D.js  =动画加载模块=（片段交叉淡化、程序化姿态叠加）
│     ├─ ActionPoses.js    程序化姿态数值（呼吸、挤压、抖动）
│     ├─ SceneManager.js   相机 / 灯光 / 渲染循环
│     ├─ GestureRecognizer.js  摄像头 + HandLandmarker 实时推理
│     ├─ GestureClassifier.js  8 种手势分类与状态机
│     ├─ InteractionController.js  手势/位置 → 猫咪动作
│     ├─ AudioManager.js   合成音效
│     └─ DebugPanel.js     调试浮层（默认隐藏）
├─ vendor/                 Three.js、GLTFLoader、Tasks Vision（全部本地）
└─ tests/gesture-selftest.mjs  手势分类离线自测
```

## 三、换猫 / 加猫

### 3.1 当前 14 只猫

来自 `cat_glb_all_14.zip` 的 13 只 skins 加原 cat-legacy.glb（现名「橘子猫」）。
新版 cat.glb 已按要求移除，模型库只保留一只橘子猫。
名字依据内嵌贴图的主色与五官特征描述，**不是品种鉴定**，可在 `assets.js` 自由改。

| 显示名 | 文件 | 显示名 | 文件 |
|---|---|---|---|
| 橘子猫 | cat-legacy.glb | 奶油猫 | skins/cat_JYCmaoL_7_0_L.glb |
| 橘白猫 | skins/cat_JYCmaoL_1_0_L.glb | 灰虎斑 | skins/cat_JYCmaoL_9_0_L.glb |
| 金虎斑 | skins/cat_JYCmaoL_2_0_L.glb | 三花猫 | skins/cat_MFSaojiaomao_1_0_L.glb |
| 炭灰猫 | skins/cat_JYCmaoL_3_0_L.glb | 奶黄猫 | skins/cat_MFSaojiaomao_2_0_L.glb |
| 灰白猫 | skins/cat_JYCmaoL_4_0_L.glb | 墨灰猫 | skins/cat_Npc_Cat_1.glb |
| 蜜橘猫 | skins/cat_JYCmaoL_5_0_L.glb | 白帽猫 | skins/cat_Xialulu_1_0_L.glb |
| 奶牛猫 | skins/cat_JYCmaoL_6_0_L.glb | | |

**共同的真实规格**（由 `tools/inspect-glb.mjs` 解析 GLB 二进制得出，非目测）：
- 每只 1 个蒙皮网格、34–55 根骨骼、8 段动画；
- 动画名虽有 `Lie_Down` / `SitAndWatch` 等写法差异，但 `CatAnimator3D.normalize()` 会去掉非字母数字，与 `assets.js` 里的 `Lie Down` / `Sit And Watch` 正确匹配，**无需改配置**；
- `height` 统一 5.0、`rotationY` 统一 0：skins 系列原始 bbox 极小（0.004–0.019 单位）但长宽高比例与原 cat.glb 一致，加载时按高度归一化，朝向不需修正。

### 3.2 模型与动画是分开的

1. 把 `.glb` 放进 `assets/models/`；
2. 打开 `js/config/assets.js`，在【模型素材加载区】追加一条：

```js
{ id: 'cat-2', name: '布偶猫', src: './assets/models/ragdoll.glb', height: 5.0, offsetY: 0, rotationY: 0 }
```

| 字段 | 作用 |
|---|---|
| `height` | 归一化后的世界高度，抹平不同模型的原始尺寸差异（当前猫约 5.0） |
| `offsetY` | 落地后的上下微调，负值下移 |
| `rotationY` | 朝向修正，模型背对镜头时填 `Math.PI` |
| `pending` | 占位槽位，删除该字段才会启用 |

导入后无需改任何交互代码：手势、动作、音效会直接复用。右侧九宫格的缩略图由运行时离屏渲染自动生成。

也可以直接在页面上用「导入自己的猫咪模型」按钮临时加载一个 `.glb`（不写入文件，刷新即失效）。

## 四、换动画 / 加动作

在 `js/config/assets.js` 的【动画素材加载区】改 `clip`：

```js
idle: { name: '待机呼吸', preset: 'idle', clip: 'Sit And Watch' },
```

- `clip` 写 GLB 内的片段名，匹配时**忽略大小写和 `Armature|` 前缀**，所以 `'Idle Alert'` 也能对上 `'Armature|Armature|Idle Alert'`。
- 找不到对应片段不会报错，只播放程序化姿态（呼吸、挤压、抖动），因此换模型不会白屏。
- `clip: null` 表示纯程序化动作（当前「受惊」就是这样做的）。

当前模型片段与手势的对应关系：

| 手势 | 动作 | 片段 |
|---|---|---|
| 张开掌缓慢下压 | 眯眼轻晃 | Lie Down |
| 张开掌空中画圈 | 歪头蹭手 | HeadTiltRub |
| 捏合静止 | 捏脸翻滚 | Roll Over |
| 连续招手 | 靠近竖尾 | Approach |
| 掌心朝前静止 | 坐下看手 | Sit And Watch |
| 握拳静止 | 嗅嗅拳头 | HeadTiltSniff |
| 竖食指上下点 | 伸爪扑握 | PawSwat |
| 张开掌缓慢后退 | 坐下目送 | Idle Alert |
| 待机 | 待机呼吸 | Sit And Watch |

待机选 `Sit And Watch` 是因为这个片段正面朝向镜头、面部可见，最适合作为撸猫的基准姿态；片段本身的循环与切换由 `CatAnimator3D` 处理。

## 五、表情的现状（重要限制）

当前 `cat.glb` **没有面部 morph target，也没有独立的眼部/嘴部骨骼或表情贴图槽**（单材质、单网格）。因此表情目前通过三种方式表达：

1. 切换不同的动作片段（歪头、嗅、扑、翻滚）；
2. 顶部情绪徽标与文案（😌 😸 😽 😻 😴 🙀 😾 😳）；
3. 程序化姿态叠加（挤压、抖动、呼吸）。

要做出真正的面部表情，需要在建模阶段补上 morph target 或可切换的贴图槽；届时只需在 `CatModel3D.setExpression()` 里按 `expression` 写入对应 morph 权重，其它模块不用改。

## 六、镜头与尺寸

`js/config/assets.js` 的 `SCENE_3D`：

| 字段 | 说明 |
|---|---|
| `fov` | 视场角，20 为略长焦，透视弱、比例稳 |
| `viewHeight` / `viewHeightMobile` | 舞台纵向可视高度（世界单位），决定构图 |
| `groundY` | 猫脚落地高度 |
| `ambient` / `keyLight` / `rimLight` / `exposure` | 灯光与曝光 |

模型按 `height` 归一化后，再用**当前动画姿势**（而非绑定姿势）把脚底对齐到 `groundY`，所以坐着、走动都不会被舞台底边裁掉。

## 六点五、本轮界面调整（2026-12-09）

- 删除左下角「手势提示」悬浮窗；右上角 ? 改为可拖动帮助悬浮窗：
  「⤢/⤡」放大/缩小（标准 560px → 放大 820px，移动端自适应视口），
  「−/+」折叠为胶囊，「×」关闭，位置与状态写入 localStorage。
- 模型库删去新版橘子猫（cat.glb），只保留旧版 cat-legacy.glb 并改名「橘子猫」，共 14 只。
- 九宫格封面改为**动画绑定前拍摄**（正面朝镜头），相机距离缩短到 0.85 倍放大画面；
  不再把待机片段的歪头姿势拍进封面。14 张封面均为正面、无裁切，见 `docs-ui-check.json`。

## 七、手势调试

见 `TEST-CHECKLIST.md`（8 种手势逐项实测步骤）与 `hand-gestures.md`（手势定义原文）。
`?debug=1` 可查看：摄像头状态、模型/推理初始化、检测手数、21 点有效性、手势候选与稳定帧数、事件日志、帧率。
离线自测：`node tests/gesture-selftest.mjs`。

**真机识别率实测**：开启摄像头后，点页面右下角「识别率实测」，按提示依次做 8 个手势，
工具自动统计并导出 JSON。统计口径与操作步骤见 `TEST-CHECKLIST.md` 第七节。
注意：识别率数字只能由你本人对着摄像头实测产生，本仓库不预置任何识别率结论。

## 八、验证证据（本轮实测）

### 8.1 模型加载
`docs-browser-check.json`：无头 Chrome 通过 CDP 逐个点击 14 个模型按钮，
`loaded=true` 14/14，每只 `clips=8`，待机片段 `SitAndWatch` 正确播放，占位卡 0 个。

### 8.2 摄像头链路
`docs-camera-check.json`：Chrome 虚拟摄像头（`--use-fake-device-for-media-stream`
+ `--use-fake-ui-for-media-stream`）走真实用户路径点击「开启摄像头」，实测：
`camera=true`、`landmarker=true`、`delegate=GPU`、`running=true`、`fps=4`、
视频 640×480、遮罩关闭、摄像头小窗显示、无错误文案、手势模拟反馈正常。

**边界（必读）**：虚拟摄像头输出的是静态测试图案，检测不到手（`hands=0`），
因此这份证据**只证明链路跑通，不证明识别率**。真实识别率必须按
`TEST-CHECKLIST.md` 在你自己的设备与光线条件下实测，未实测前不对外宣称准确率。

### 8.3 识别率实测工具
`docs-benchmark-check.json`：端到端验证工具本身——虚拟摄像头 + 快速模式跑完 8 手势流程，
报告 8 项、表格 8 行、分母为 0 的字段全部为 `null`（不伪装成 0%）、`passed=true`。
`node tests/benchmark-selftest.mjs` 用已知序列验证统计口径，27/27 通过。
**这两份只证明工具算得对、流程跑得通，不产生任何识别率数字。**

### 8.4 复现命令
```bash
cd air-paw
python -m http.server 5173 &        # 另开终端保持运行
node tests/gesture-selftest.mjs            # 手势离线自测（13/13）
node tests/benchmark-selftest.mjs          # 统计口径自测（27/27）
node tools/inspect-glb.mjs assets/models   # 解析 GLB 骨架/动画/尺寸
node tools/browser-check.mjs               # 14 只猫逐个加载验证
node tools/camera-check.mjs                # 摄像头链路验证（虚拟摄像头）
node tools/benchmark-check.mjs             # 实测工具端到端验证（虚拟摄像头）
```
后三条依赖本机 Chrome，脚本内路径为 Windows 绝对路径，换机器需改 `CHROME` 常量。

### 8.5 表情限制（更新口径）
原有 `cat.glb` 无 morph target；本轮新增的 13 只 skins 模型同样未在 GLB 中
声明 morph target（`tools/inspect-glb.mjs` 可复核）。因此表情机制不变：动作片段
+ 情绪徽标 + 程序化姿态。若某只模型后续补了 `Blink`/`Smile`/`Fat` morph，
`CatModel3D.setMorph()` 已预留写入接口，无需改交互代码。
