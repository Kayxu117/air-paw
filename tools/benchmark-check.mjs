// 端到端验证识别率实测工具：虚拟摄像头 + 快速模式跑完 8 手势流程，
// 断言报告结构与「分母为 0 → null」的防虚构规则。
// 注意：虚拟摄像头是静态测试图案，检测不到手；本验证只证明流程与统计口径正确，
// 不产出、也不宣称任何识别率数字。
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9336;
const OUT = 'C:/Users/XKY/WorkBuddy/2026-11-13-13-38-32/air-paw/docs-benchmark-check.json';
const chrome = spawn(CHROME, [
  '--headless=new','--no-sandbox','--disable-gpu-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader',
  '--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream',
  `--remote-debugging-port=${PORT}`,'--user-data-dir=C:/Users/XKY/AppData/Local/Temp/airpaw-bench-cdp','about:blank',
],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const getJSON=u=>new Promise((res,rej)=>http.get(u,r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{try{res(JSON.parse(d))}catch(e){rej(e)}})}).on('error',rej));
let ws,seq=0,pending=new Map(),logs=[];
async function connect(t){
  ws=new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j});
  ws.onmessage=ev=>{const m=JSON.parse(ev.data);if(m.id&&pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id)}else if(m.method==='Runtime.consoleAPICalled')logs.push(m.params.args?.map(a=>a.value||a.description).join(' '));else if(m.method==='Runtime.exceptionThrown')logs.push('EXCEPTION '+JSON.stringify(m.params.exceptionDetails).slice(0,240))};
}
function send(method,params={}){const id=++seq;return new Promise(r=>{pending.set(id,r);ws.send(JSON.stringify({id,method,params}))})}
async function ev(expr){const r=await send('Runtime.evaluate',{expression:expr,returnByValue:true,awaitPromise:true});if(r.result?.exceptionDetails)return {__error:r.result.exceptionDetails.text};return r.result?.result?.value}

try{
  let ts=null;for(let i=0;i<40&&!ts;i++){await sleep(250);try{ts=(await getJSON(`http://127.0.0.1:${PORT}/json/list`)).filter(t=>t.type==='page')}catch{}}
  if(!ts?.length)throw new Error('no page target');
  await connect(ts[0]);await send('Page.enable');await send('Runtime.enable');
  await send('Page.navigate',{url:'http://127.0.0.1:5173/?debug=1&benchfast=1'});await sleep(5000);

  // 与已验证的 camera-check 相同：保持一个 getUserMedia 流活跃以激活媒体栈
  await ev(`(async()=>{try{const s=await navigator.mediaDevices.getUserMedia({video:true,audio:false});window.__prewarm=s}catch(e){}})()`);
  await ev(`document.getElementById('camera-start')?.click()`);
  let cam=null;
  for(let i=0;i<20;i++){await sleep(1000);const cs=await ev(`JSON.stringify(window.AirPaw.state)`);try{cam=JSON.parse(cs)}catch{};if(cam?.camera&&cam?.running)break}
  console.log('CAMERA', JSON.stringify({camera:cam?.camera,landmarker:cam?.landmarker,running:cam?.running,delegate:cam?.delegate}));

  const ui=await ev(`JSON.stringify({launcher:!!document.querySelector('.ab-launcher'),panel:!!document.querySelector('.ab-panel'),state:!!window.AirPaw.benchmark})`);
  console.log('UI',ui);

  await ev(`document.querySelector('.ab-launcher')?.click()`);
  const opened=await ev(`document.querySelector('.ab-panel')?.classList.contains('is-open')`);
  console.log('OPENED',opened);

  await ev(`window.AirPaw.benchmark.start()`);
  let report=null;
  for(let i=0;i<45;i++){await sleep(1000);report=await ev(`window.AirPaw.benchmark.report ? JSON.stringify(window.AirPaw.benchmark.report) : null`);if(report)break}
  if(!report){console.error('NO REPORT');process.exitCode=1}
  else{
    const r=JSON.parse(report);
    const uiReport=await ev(`JSON.stringify({rows:document.querySelectorAll('table.ab-report tbody tr').length,downloadEnabled:!document.getElementById('ab-download')?.disabled,phase:document.getElementById('ab-phase')?.textContent})`);
    const u=JSON.parse(uiReport);
    const noHand=r.results.every(x=>x.handFrames===0);
    const nullAccuracy=r.results.every(x=>x.frameAccuracy===null&&x.eventAccuracy===null);
    const verdict=r.results.every(x=>x.verdict==='no-hand');
    const passed=!!(r.schema==='airpaw.recognition-benchmark/1'&&r.results.length===8&&r.environment.fastMode===true&&u.rows===8&&u.downloadEnabled&&noHand&&nullAccuracy&&verdict);
    console.log('REPORT',JSON.stringify({schema:r.schema,results:r.results.length,fastMode:r.environment.fastMode,overall:r.overall,uiReport,noHand,nullAccuracy,verdict,passed}));
    fs.writeFileSync(OUT,JSON.stringify({passed,report:r,uiReport:u,assertions:{noHand,nullAccuracy,verdict},logs:logs.slice(-20)},null,2));
    if(!passed)process.exitCode=1;
  }
}catch(e){console.error('FAIL',e.message);process.exitCode=1}
finally{ws?.close();chrome.kill()}
