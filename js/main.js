import { MODEL_LIBRARY, EXPRESSION_LIBRARY, ACTION_LIBRARY, DEFAULT_SETTINGS } from './config/assets.js';
import { GESTURE_LIBRARY } from './config/gestures.js';
import { SceneManager } from './modules/SceneManager.js';
import { GestureRecognizer } from './modules/GestureRecognizer.js';
import { InteractionController, ZONES } from './modules/InteractionController.js';
import { AudioManager } from './modules/AudioManager.js';
import { DebugPanel } from './modules/DebugPanel.js';
import { HelpFloat } from './modules/HelpFloat.js';
import { RecognitionBenchmark } from './modules/RecognitionBenchmark.js';

const $ = id => document.getElementById(id);
const ui = {
  stage: $('cat-stage'), overlay: $('start-overlay'), start: $('camera-start'), demo: $('demo-start'),
  video: $('camera-video'), cameraCard: $('camera-card'), error: $('camera-error'), cursor: $('hand-cursor'),
  zoneHint: $('zone-hint'), connection: $('connection-pill'), connectionText: $('connection-text'),
  modelGrid: $('model-grid'), catName: $('cat-name'), mood: $('mood-label'), expressionThumb: $('expression-thumb'),
  body: $('cat-body'), sensitivity: $('sensitivity'), sensitivityLevel: $('sensitivity-level'),
  sound: $('sound-toggle'), toast: $('toast'),
  tagline: $('tagline'), affectionValue: $('affection-value'), affectionBar: $('affection-bar'),
  affectionTrack: $('affection-track'), affectionBadge: $('affection-badge'), affectionReset: $('affection-reset'),
};

// localStorage 只在页面层读写：交互核心保持纯计算，离线自测不依赖浏览器环境。
const STORAGE = { affection: 'airpaw.affection', tagline: 'airpaw.tagline' };
const DEFAULT_TAGLINE = ui.tagline?.textContent.trim() || '今天，也要好好撸猫。';
const TAGLINE_MAX = 24;
const settings = { ...DEFAULT_SETTINGS };
const audio = new AudioManager();
let scene, interaction, recognizer, debugPanel, helpFloat, benchmark;
// 默认选中第一个真实模型（占位槽位不可选）
let currentModel = MODEL_LIBRARY.find(model => !model.pending) || MODEL_LIBRARY[0];
let modelLoadToken = 0, toastTimer, lastUIUpdate = 0, lastAffection = -1;
let pointerActive = false, pointerPrevious = null, pointerSpeed = 0, pointerPinchUntil = 0;
let currentGesture = null;

const moodNames = { neutral: '等待贴贴', happy: '开心摇摆', love: '喜欢你摸下巴', bliss: '舒服得眯起眼', sleepy: '困困的', surprised: '哎呀，吓到啦', angry: '尾巴要轻一点', pinch: '脸蛋软乎乎' };
const actionNames = Object.fromEntries(Object.entries(ACTION_LIBRARY).map(([id, item]) => [id, item.name]));

function showToast(message) {
  ui.toast.textContent = message;
  ui.toast.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ui.toast.classList.remove('is-visible'), 1900);
}

/* ===== 亲密值：启动回填 + 变化时写回，只增不减由 InteractionController 保证 ===== */
let affectionSaveTimer = 0;
function loadAffection() {
  try {
    const value = Number(localStorage.getItem(STORAGE.affection));
    return Number.isFinite(value) ? value : 0;
  } catch (error) { return 0; }
}
function saveAffection(value, immediate = false) {
  const write = () => {
    try { localStorage.setItem(STORAGE.affection, String(Math.round(value * 10) / 10)); } catch (error) { /* 隐私模式忽略 */ }
  };
  clearTimeout(affectionSaveTimer);
  if (immediate) write();
  else affectionSaveTimer = setTimeout(write, 600);
}

/** 灵敏度实时档位：滑杆旁给一句人话，避免只有数字看不出差别 */
const SENSITIVITY_LEVELS = [
  { max: 35, label: '迟钝' },
  { max: 65, label: '标准' },
  { max: 85, label: '灵敏' },
  { max: 100, label: '极灵敏' },
];
const sensitivityLabel = value => SENSITIVITY_LEVELS.find(level => value <= level.max)?.label || '极灵敏';

/** 首句文案：双击编辑，回车 / 失焦保存，Esc 取消，空值回退默认 */
function bindTagline() {
  const el = ui.tagline;
  if (!el) return;
  let draft = el.textContent.trim();
  // plaintext-only 能挡掉富文本粘贴，不支持时退回普通 contenteditable
  const plain = (() => {
    const probe = document.createElement('div');
    probe.contentEditable = 'plaintext-only';
    return probe.contentEditable === 'plaintext-only';
  })();

  const apply = text => {
    const value = String(text || '').replace(/\s+/g, ' ').trim().slice(0, TAGLINE_MAX);
    el.textContent = value || DEFAULT_TAGLINE;
    try { localStorage.setItem(STORAGE.tagline, value); } catch (error) { /* 忽略 */ }
    return el.textContent;
  };

  try {
    const saved = localStorage.getItem(STORAGE.tagline);
    if (saved !== null) apply(saved);
  } catch (error) { /* 忽略 */ }

  const editing = () => el.classList.contains('is-editing');
  const startEdit = () => {
    if (editing()) return;
    draft = el.textContent.trim();
    el.contentEditable = plain ? 'plaintext-only' : 'true';
    el.classList.add('is-editing');
    el.focus();
    const selection = document.getSelection();
    selection?.selectAllChildren(el);
    selection?.collapseToEnd();
  };
  const stopEdit = save => {
    if (!editing()) return;
    el.contentEditable = 'false';
    el.classList.remove('is-editing');
    if (save) apply(el.textContent);
    else el.textContent = draft;
  };

  el.addEventListener('dblclick', event => { event.preventDefault(); startEdit(); });
  el.addEventListener('keydown', event => {
    if (!editing()) return;
    if (event.key === 'Enter') { event.preventDefault(); stopEdit(true); }
    else if (event.key === 'Escape') { event.preventDefault(); stopEdit(false); }
  });
  el.addEventListener('blur', () => stopEdit(true));
  el.addEventListener('input', () => {
    const text = el.textContent || '';
    if (text.length <= TAGLINE_MAX) return;
    el.textContent = text.slice(0, TAGLINE_MAX);
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  });

  // 对外接口：以后接资料库时可直接替换首句
  setTagline = text => apply(text);
  apply(el.textContent);
}
let setTagline = text => String(text || '').trim().slice(0, TAGLINE_MAX) || DEFAULT_TAGLINE;

function setConnection(status, text) {
  ui.connection.classList.toggle('is-live', status === 'active');
  ui.connectionText.textContent = text || ({ active: '手势已连接', loading: '正在连接…', idle: '试玩模式' }[status]);
}

/** 表情徽标：3D 模型暂无面部 morph，用情绪符号 + 文案表达 */
function updateExpressionThumb(name) {
  const expression = EXPRESSION_LIBRARY[name] || EXPRESSION_LIBRARY.neutral;
  ui.expressionThumb.textContent = expression.emoji || '';
  ui.mood.textContent = moodNames[name] || expression.name;
}

function renderModelGrid() {
  ui.modelGrid.replaceChildren();
  MODEL_LIBRARY.forEach(model => {
    const button = document.createElement('button');
    const classes = ['model-button'];
    if (model.pending) classes.push('is-pending');
    else if (model.thumb || /\.(png|jpe?g|webp)$/i.test(model.src)) classes.push('thumb-image');
    if (model.id === currentModel.id) classes.push('is-active');
    button.className = classes.join(' ');
    button.title = model.pending ? '待导入 3D 模型' : model.name;
    button.setAttribute('aria-label', model.pending ? '待导入模型' : `切换到${model.name}`);
    button.disabled = !!model.pending;

    if (model.pending) button.textContent = '待导入';
    else if (model.thumb) button.style.setProperty('--model-image', `url("${model.thumb}")`);
    else if (/\.(png|jpe?g|webp)$/i.test(model.src)) button.style.setProperty('--model-image', `url("${model.src}")`);
    else button.textContent = model.name;

    button.addEventListener('click', () => selectModel(model));
    ui.modelGrid.appendChild(button);
  });
}

async function selectModel(model) {
  if (model.pending) { showToast('这个位置还没有模型，可导入自己的 .glb'); return; }
  const token = ++modelLoadToken;
  currentModel = model;
  ui.catName.textContent = model.name;
  renderModelGrid();
  try {
    await scene.model.setModel(model);
    // 封面在动画绑定前拍摄：此时模型处于绑定姿势（正面朝镜头），
    // 不会把待机片段的歪头姿势拍进九宫格。
    model.thumb = scene.model.thumbnail();
    scene.animator.bind();
    scene.animator.setBody(settings.bodySize);
    scene.model.alignToGround();
    if (token === modelLoadToken) { renderModelGrid(); showToast(`${model.name}来啦，手势动作已自动绑定`); }
  } catch (error) {
    console.error(error);
    showToast('模型加载失败，请检查 .glb 文件是否完整');
  }
}

function updateGestureUI(sample, zone) {
  const now = performance.now();
  if (now - lastUIUpdate < 70) return;
  lastUIUpdate = now;
  ui.cursor.classList.toggle('is-visible', sample.present);
  ui.cursor.classList.toggle('is-pinching', !!sample.pinch);
  ui.zoneHint.classList.toggle('is-visible', sample.present && zone !== 'outside');
  if (sample.present) {
    ui.cursor.style.left = `${sample.x * 100}%`;
    ui.cursor.style.top = `${sample.y * 100}%`;
    ui.zoneHint.style.left = `${sample.x * 100}%`;
    ui.zoneHint.style.top = `${sample.y * 100}%`;
    const gestureDef = currentGesture ? GESTURE_LIBRARY[currentGesture] : null;
    ui.zoneHint.textContent = gestureDef ? gestureDef.hint : sample.pinch ? '捏捏脸蛋' : ZONES[zone].hint;
  }
  $('stat-zone').textContent = ZONES[zone]?.label || '—';
  $('stat-speed').textContent = (sample.speed || 0).toFixed(1);
  $('stat-fps').textContent = sample.fps ? `${sample.fps} fps` : sample.source === 'pointer' ? '触摸' : '—';
  const gestureEl = $('stat-gesture');
  if (gestureEl) gestureEl.textContent = currentGesture ? GESTURE_LIBRARY[currentGesture].short : '—';
}

/** 手势开始 / 释放时更新界面状态（不改动页面结构） */
function onGestureState(def, active, id) {
  currentGesture = active ? id : null;
  const gestureEl = $('stat-gesture');
  if (gestureEl) gestureEl.textContent = currentGesture ? GESTURE_LIBRARY[currentGesture].short : '—';
  if (active && def) showToast(`识别到：${def.name}`);
}

function bindPointerControls() {
  const sampleFromEvent = event => {
    const rect = ui.stage.getBoundingClientRect();
    const now = performance.now();
    const point = { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height };
    if (pointerPrevious) {
      const dt = Math.max(.012, (now - pointerPrevious.at) / 1000);
      const speed = Math.hypot(point.x - pointerPrevious.x, point.y - pointerPrevious.y) / dt;
      pointerSpeed += (speed - pointerSpeed) * .35;
    }
    pointerPrevious = { ...point, at: now };
    return { present: true, ...point, speed: pointerSpeed, pinch: event.shiftKey || now < pointerPinchUntil, source: 'pointer', at: now };
  };
  ui.stage.addEventListener('pointerdown', event => {
    if (!ui.overlay.classList.contains('is-hidden') || event.target.closest('button,label')) return;
    pointerActive = true; pointerPrevious = null; pointerSpeed = 0;
    ui.stage.setPointerCapture(event.pointerId);
    audio.unlock();
    interaction.onGesture(sampleFromEvent(event));
  });
  ui.stage.addEventListener('pointermove', event => { if (pointerActive) interaction.onGesture(sampleFromEvent(event)); });
  const endPointer = () => { pointerActive = false; pointerPrevious = null; pointerSpeed = 0; interaction.onGesture({ present: false, speed: 0, source: 'pointer', at: performance.now() }); };
  ui.stage.addEventListener('pointerup', endPointer);
  ui.stage.addEventListener('pointercancel', endPointer);
  ui.stage.addEventListener('dblclick', () => { pointerPinchUntil = performance.now() + 650; showToast('双击 / 按住 Shift：模拟捏脸'); });
}

/** 亲密值显示：满值转为金色，并出现「满值」徽标 */
function renderAffection(rounded) {
  const value = Math.min(100, Math.max(0, rounded));
  const full = value >= 100;
  ui.affectionValue.textContent = `${value}%`;
  ui.affectionBar.style.width = `${value}%`;
  ui.affectionTrack.classList.toggle('is-full', full);
  ui.affectionBadge.hidden = !full;
  ui.affectionValue.closest('.affection-label')?.classList.toggle('is-full', full);
}

/** 亲密值重置：点两次才生效，避免误清空长期累计 */
function bindAffectionReset() {
  let confirmUntil = 0;
  let resetTimer = 0;
  ui.affectionReset.addEventListener('click', () => {
    const now = performance.now();
    if (now < confirmUntil) {
      confirmUntil = 0;
      clearTimeout(resetTimer);
      ui.affectionReset.classList.remove('is-confirming');
      ui.affectionReset.textContent = '重置';
      lastAffection = -1;
      interaction?.setAffection(0);
      saveAffection(0, true);
      showToast('亲密值已清零');
      return;
    }
    confirmUntil = now + 3200;
    ui.affectionReset.classList.add('is-confirming');
    ui.affectionReset.textContent = '再点一次';
    resetTimer = setTimeout(() => {
      if (performance.now() < confirmUntil) return;
      ui.affectionReset.classList.remove('is-confirming');
      ui.affectionReset.textContent = '重置';
    }, 3300);
  });
}

function bindSettings() {
  const updateRange = input => {
    const progress = (input.value - input.min) / (input.max - input.min) * 100;
    input.style.setProperty('--range-progress', `${progress}%`);
    $(`${input.id}-value`).textContent = `${input.value}%`;
  };
  ui.body.addEventListener('input', () => { settings.bodySize = +ui.body.value; scene?.animator?.setBody(settings.bodySize); updateRange(ui.body); });
  ui.sensitivity.addEventListener('input', () => {
    settings.sensitivity = +ui.sensitivity.value;
    recognizer?.setSensitivity(settings.sensitivity);
    ui.sensitivityLevel.textContent = sensitivityLabel(settings.sensitivity);
    updateRange(ui.sensitivity);
  });
  [ui.body, ui.sensitivity].forEach(updateRange);
  ui.sensitivityLevel.textContent = sensitivityLabel(settings.sensitivity);
  $('reset-settings').addEventListener('click', () => {
    ui.body.value = DEFAULT_SETTINGS.bodySize; ui.sensitivity.value = DEFAULT_SETTINGS.sensitivity;
    ui.body.dispatchEvent(new Event('input')); ui.sensitivity.dispatchEvent(new Event('input'));
    showToast('参数已恢复默认值');
  });
  ui.sound.addEventListener('click', async () => {
    settings.sound = !settings.sound;
    await audio.unlock(); audio.setEnabled(settings.sound);
    ui.sound.classList.toggle('is-muted', !settings.sound);
    ui.sound.setAttribute('aria-label', settings.sound ? '关闭音效' : '开启音效');
    showToast(settings.sound ? '音效已开启' : '音效已关闭');
  });
  const mobileQuery = matchMedia('(max-width:760px)');
  $('panel-toggle').addEventListener('click', () => {
    if (!mobileQuery.matches) return;
    const collapsed = $('control-panel').classList.toggle('is-collapsed');
    $('panel-toggle').setAttribute('aria-expanded', String(!collapsed));
  });
  if (mobileQuery.matches) { $('control-panel').classList.add('is-collapsed'); $('panel-toggle').setAttribute('aria-expanded', 'false'); }
  // 窗口缩到移动端宽度时自动收起控制台，避免遮住猫咪
  mobileQuery.addEventListener?.('change', event => {
    if (!event.matches) return;
    $('control-panel').classList.add('is-collapsed');
    $('panel-toggle').setAttribute('aria-expanded', 'false');
  });
}

async function startCamera() {
  ui.error.textContent = '';
  ui.start.disabled = true;
  ui.start.textContent = '正在唤醒猫咪…';
  try {
    await audio.unlock();
    if (!recognizer) recognizer = new GestureRecognizer(ui.video, {
      onGesture: sample => { interaction.onGesture(sample); benchmark?.pushSample(sample); },
      onGestureEvent: payload => {
        interaction.onGestureEvent(payload);
        debugPanel?.pushEvent(payload);
        benchmark?.pushEvent(payload);
      },
      onDebug: state => debugPanel?.update(state),
      onStatus: (status, text) => setConnection(status === 'active' ? 'active' : status === 'loading' ? 'loading' : 'idle', text),
      onError: error => { console.warn(error); setConnection('idle', '识别暂停'); },
    });
    recognizer.setSensitivity(settings.sensitivity);
    await recognizer.start();
    ui.overlay.classList.add('is-hidden');
    ui.cameraCard.classList.remove('is-hidden');
    setConnection('active', '手势已连接');
    showToast('把手掌放进左下角画面，开始撸猫吧');
  } catch (error) {
    console.error(error);
    recognizer?.stop();
    const message = error.name === 'NotAllowedError' ? '摄像头权限未开启。请在浏览器地址栏允许访问，或先使用鼠标试玩。'
      : error.name === 'NotFoundError' ? '没有找到摄像头，可以先使用鼠标或触摸试玩。'
      : error.message || '摄像头启动失败，请检查浏览器权限与网络。';
    ui.error.textContent = message;
    setConnection('idle', '试玩模式');
  } finally {
    ui.start.disabled = false;
    ui.start.innerHTML = '<svg><use href="#i-camera" /></svg>开启摄像头';
  }
}

function bindHelp() {
  // 右上角 ? 打开 / 关闭帮助悬浮窗（不再是模态弹窗）
  $('help-open').addEventListener('click', () => helpFloat?.toggle());
}

async function init() {
  ui.catName.textContent = currentModel.name;
  renderModelGrid();
  updateExpressionThumb('neutral');
  bindHelp(); bindSettings(); bindAffectionReset(); bindTagline();
  helpFloat = new HelpFloat($('help-float'));
  try {
    scene = new SceneManager($('three-container'), dt => interaction?.update(dt));
    interaction = new InteractionController(scene.animator, {
      onGestureUI: updateGestureUI,
      onGestureState,
      onSound: name => audio.play(name),
      onAction: action => { $('stat-action').textContent = actionNames[action] || action; },
      onAffection: value => {
        const rounded = Math.round(value);
        if (rounded === lastAffection) return;
        lastAffection = rounded;
        renderAffection(rounded);
        saveAffection(value);
      },
    });
    // 表情变化同步更新表情素材贴纸；五官层由模型模块绘制。
    const originalSetExpression = scene.model.setExpression.bind(scene.model);
    scene.model.setExpression = (name, force) => { originalSetExpression(name, force); updateExpressionThumb(scene.model.expression); };
    await scene.model.setModel(currentModel);
    // 封面在动画绑定前拍摄：绑定姿势正面朝镜头，避免拍到待机的歪头动作
    currentModel.thumb = scene.model.thumbnail();
    scene.animator.bind();
    scene.animator.setBody(settings.bodySize);
    scene.model.alignToGround();
    // 回填上次的亲密值（只增不减，刷新不清零）
    interaction.setAffection(loadAffection());
    renderModelGrid();
    bindPointerControls();
  } catch (error) {
    console.error(error);
    ui.error.textContent = '3D 渲染组件加载失败，请确认网络可访问 CDN 后刷新。';
    ui.start.disabled = true;
  }
  ui.start.addEventListener('click', startCamera);
  ui.demo.addEventListener('click', () => {
    ui.overlay.classList.add('is-hidden');
    setConnection('idle', '鼠标 / 触摸试玩');
    audio.unlock().catch(() => {}); // 音频初始化不阻塞进入试玩。
    showToast('按住并移动来抚摸，Shift 或双击模拟捏脸');
  });
  $('model-upload').addEventListener('change', event => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!/\.glb$/i.test(file.name)) { showToast('请选择 .glb 格式的猫咪模型'); return; }
    if (file.size > 40 * 1024 * 1024) { showToast('模型请控制在 40MB 以内'); return; }
    const model = {
      id: `custom-${Date.now()}`,
      name: file.name.replace(/\.[^.]+$/, '').slice(0, 10),
      src: URL.createObjectURL(file),
      height: 5.4,
    };
    // 插到第一个占位槽位前，保证真实模型排在前面
    const slot = MODEL_LIBRARY.findIndex(item => item.pending);
    if (slot >= 0) MODEL_LIBRARY.splice(slot, 0, model);
    else MODEL_LIBRARY.push(model);
    selectModel(model);
    event.target.value = '';
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      interaction?.onGesture({ present: false, speed: 0, at: performance.now() });
      currentGesture = null;
    }
  });

  // ===== 开发者调试面板：默认隐藏，?debug=1 或 Ctrl+Shift+D 打开 =====
  debugPanel = new DebugPanel().mount(ui.video);
  benchmark = new RecognitionBenchmark({
    getState: () => window.AirPaw.state,
    getVideo: () => ui.video,
    getSensitivity: () => settings.sensitivity,
    // 每个手势独立起测，清空状态机避免上一项残留影响统计
    onReset: () => recognizer?.classifier?.reset(performance.now()),
  }).mount();
  const wantDebug = new URLSearchParams(location.search).has('debug');
  if (wantDebug) debugPanel.toggle(true);
  document.addEventListener('keydown', event => {
    if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 'd') {
      event.preventDefault();
      debugPanel.toggle();
      showToast(debugPanel.enabled ? '调试面板已打开' : '调试面板已关闭');
    }
  });

  // 预览与自动化验收可使用 ?demo=1 直接进入鼠标 / 触摸试玩。
  if (new URLSearchParams(location.search).has('demo')) ui.demo.click();
}

// 预留素材导入接口：控制台也可注册素材，无需改动交互核心。
window.AirPaw = {
  registerModel(model) { MODEL_LIBRARY.push(model); renderModelGrid(); return model.id; },
  registerExpression(id, config) { EXPRESSION_LIBRARY[id] = config; },
  registerAction(id, config) { ACTION_LIBRARY[id] = config; },
  get libraries() { return { models: MODEL_LIBRARY, expressions: EXPRESSION_LIBRARY, actions: ACTION_LIBRARY }; },
  /** 没有摄像头时验证“手势 → 猫咪反馈”是否接通（控制台调试用） */
  simulateGesture(id, phase = 'start') {
    const def = GESTURE_LIBRARY[id];
    if (!def || !interaction) return false;
    interaction.onGestureEvent({ id, phase, def, name: def.name, at: performance.now() });
    return true;
  },
  /** 真机识别率实测：面板入口与自动化控制接口 */
  benchmark: {
    open() { return benchmark?.show(); },
    start() { return benchmark?.start(); },
    stop(reason) { return benchmark?.stop(reason); },
    get report() { return benchmark?.getReport(); },
  },
  /** 首句文案：控制台可直接改，后续接资料库时也走这里 */
  setTagline(text) { return setTagline(text); },
  getTagline() { return ui.tagline?.textContent.trim() || DEFAULT_TAGLINE; },
  /** 亲密值：只读，写入请用 setAffection 以保持持久化一致 */
  get affection() { return interaction?.affection || 0; },
  setAffection(value) {
    lastAffection = -1;
    const next = interaction?.setAffection(value) ?? 0;
    saveAffection(next, true);
    return next;
  },
  // 调试/自动化读取：识别链路是否真的在跑
  get state() {
    const r = recognizer;
    return {
      camera: !!r?.stream,
      landmarker: !!r?.landmarker,
      delegate: r?.delegate || null,
      running: !!r?.running,
      fps: r?.fps || 0,
      hands: r?.handCount || 0,
      present: !!r?.primary,
      gesture: currentGesture,
      details: r?.classifier?.details || {},
      features: r?.classifier?.features || null,
      model: {
        loaded: !!scene?.model?.loaded,
        name: scene?.model?.entry?.name || null,
        clips: scene?.model?.clips?.map(clip => clip.name) || [],
        currentAction: scene?.animator?.current || null,
        currentClip: scene?.animator?.activeClip || null,
      },
    };
  },
};

init();
