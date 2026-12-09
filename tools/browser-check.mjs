// 通过 Chrome DevTools Protocol 验证页面运行时状态（不依赖 playwright/puppeteer）。
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9333;
const URL = 'http://127.0.0.1:5173/?demo=1';
const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--disable-gpu-sandbox',
  '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  `--remote-debugging-port=${PORT}`, '--user-data-dir=C:/Users/XKY/AppData/Local/Temp/airpaw-cdp',
  'about:blank',
], { stdio: 'ignore' });

const sleep = ms => new Promise(r => setTimeout(r, ms));
const getJSON = url => new Promise((resolve, reject) => {
  http.get(url, res => { let d=''; res.on('data',c=>d+=c); res.on('end',()=>{try{resolve(JSON.parse(d))}catch(e){reject(e)}}); }).on('error',reject);
});

let ws, seq = 0, pending = new Map();
async function connect(target) {
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = ev => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  };
}
function send(method, params = {}) {
  const id = ++seq;
  return new Promise(resolve => { pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params })); });
}
async function evaluate(expression) {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) return { error: r.result.exceptionDetails.text };
  return r.result?.result?.value;
}

try {
  let targets = null;
  for (let i = 0; i < 40 && !targets; i++) {
    await sleep(250);
    try { targets = (await getJSON(`http://127.0.0.1:${PORT}/json/list`)).filter(t => t.type === 'page'); } catch {}
  }
  if (!targets?.length) throw new Error('no page target');
  await connect(targets[0]);
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: URL });
  await sleep(6000); // 等 Three.js 初始化 + 首个模型加载

  const initial = await evaluate(`JSON.stringify({
    title: document.title,
    buttons: document.querySelectorAll('.model-button').length,
    pending: document.querySelectorAll('.model-button.is-pending').length,
    catName: document.getElementById('cat-name')?.textContent,
    state: window.AirPaw?.state,
  })`);
  console.log('INITIAL', initial);

  // 逐个切换 15 个模型，读回真实加载结果（含动画片段数）
  const ids = await evaluate(`window.AirPaw.libraries.models.map(m => m.id)`);
  for (const id of ids) {
    await evaluate(`(async () => {
      const m = window.AirPaw.libraries.models.find(x => x.id === '${id}');
      await window.AirPaw.__testSelectModel?.(m);
    })()`).catch(()=>{});
  }
  // 通过 UI 点击切换每个按钮，验证真实交互路径
  const results = [];
  for (let i = 0; i < ids.length; i++) {
    const r = await evaluate(`(async () => {
      const btn = document.querySelectorAll('.model-button')[${i}];
      btn?.click();
      await new Promise(r => setTimeout(r, 650));
      const s = window.AirPaw.state;
      return { i: ${i}, name: s.model.name, loaded: s.model.loaded, clips: s.model.clips.length, action: s.model.currentAction, clip: s.model.currentClip };
    })()`);
    results.push(r);
  }
  console.log('MODELS', JSON.stringify(results));
  fs.writeFileSync('C:/Users/XKY/WorkBuddy/2026-11-13-13-38-32/air-paw/docs-browser-check.json',
    JSON.stringify({ initial: JSON.parse(initial), models: results }, null, 2));
} catch (e) {
  console.error('CHECK FAILED', e.message);
  process.exitCode = 1;
} finally {
  ws?.close();
  chrome.kill();
}
