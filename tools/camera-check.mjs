// 细粒度探针：分层验证 DOM 按钮 / getUserMedia / 模块加载，定位链路断点。
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9335;
const chrome = spawn(CHROME, [
  '--headless=new','--no-sandbox','--disable-gpu-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader',
  '--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream',
  `--remote-debugging-port=${PORT}`,'--user-data-dir=C:/Users/XKY/AppData/Local/Temp/airpaw-probe-cdp','about:blank',
],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const getJSON=u=>new Promise((res,rej)=>http.get(u,r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{try{res(JSON.parse(d))}catch(e){rej(e)}})}).on('error',rej));
let ws,seq=0,pending=new Map(),logs=[];
async function connect(t){ws=new WebSocket(t.webSocketDebuggerUrl);await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j});ws.onmessage=ev=>{const m=JSON.parse(ev.data);if(m.id&&pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id)}else if(m.method==='Runtime.consoleAPICalled')logs.push('CONSOLE '+m.params.args?.map(a=>a.value||a.description).join(' '));else if(m.method==='Runtime.exceptionThrown')logs.push('EXCEPTION '+JSON.stringify(m.params.exceptionDetails).slice(0,300))};}
function send(method,params={}){const id=++seq;return new Promise(r=>{pending.set(id,r);ws.send(JSON.stringify({id,method,params}))})}
async function ev(expr){const r=await send('Runtime.evaluate',{expression:expr,returnByValue:true,awaitPromise:true});if(r.result?.exceptionDetails)return {ERR:r.result.exceptionDetails.text};return r.result?.result?.value}
try{
  let ts=null;for(let i=0;i<40&&!ts;i++){await sleep(250);try{ts=(await getJSON(`http://127.0.0.1:${PORT}/json/list`)).filter(t=>t.type==='page')}catch{}}
  if(!ts?.length)throw new Error('no target');
  await connect(ts[0]);await send('Page.enable');await send('Runtime.enable');
  await send('Page.navigate',{url:'http://127.0.0.1:5173/?debug=1'});await sleep(5000);
  console.log('DOM',await ev(`JSON.stringify({
    btn: !!document.getElementById('camera-start'),
    btnDisabled: document.getElementById('camera-start')?.disabled,
    btnText: document.getElementById('camera-start')?.textContent?.trim(),
    overlayClass: document.getElementById('start-overlay')?.className,
    mediaDevices: !!navigator.mediaDevices?.getUserMedia,
    secureContext: window.isSecureContext,
    origin: location.origin,
  })`));
  console.log('DIRECT_GUM',await ev(`(async()=>{try{const s=await navigator.mediaDevices.getUserMedia({video:true,audio:false});const v=document.createElement('video');v.srcObject=s;await v.play();return JSON.stringify({ok:true,w:v.videoWidth,h:v.videoHeight,tracks:s.getTracks().map(t=>t.kind)}) }catch(e){return JSON.stringify({ok:false,name:e.name,msg:e.message})}})()`));
  console.log('CLICK',await ev(`(()=>{const b=document.getElementById('camera-start');b?.click();return JSON.stringify({disabled:b?.disabled,text:b?.textContent?.trim()})})()`));
  const samples=[];
  for(let i=0;i<12;i++){await sleep(1000);const o=JSON.parse(await ev(`JSON.stringify(window.AirPaw.state)`));samples.push({t:i+1,camera:o.camera,landmarker:o.landmarker,delegate:o.delegate,running:o.running,fps:o.fps,hands:o.hands});if(o.running&&o.fps>0)break;}
  console.log('SAMPLES',JSON.stringify(samples));
  const after=await ev(`JSON.stringify({state:window.AirPaw.state,error:document.getElementById('camera-error')?.textContent,conn:document.getElementById('connection-text')?.textContent,overlayHidden:document.getElementById('start-overlay')?.classList.contains('is-hidden'),cameraCardVisible:!document.getElementById('camera-card')?.classList.contains('is-hidden'),videoSize:(()=>{const v=document.getElementById('camera-video');return v?[v.videoWidth,v.videoHeight]:null})()})`);
  console.log('AFTER_CLICK',after);
  const sim=await ev(`JSON.stringify({pinch:window.AirPaw.simulateGesture('pinch','start'),approach:window.AirPaw.simulateGesture('approach','start'),released:window.AirPaw.simulateGesture('pinch','end'),state:window.AirPaw.state.model})`);
  console.log('GESTURE_SIM',sim);
  console.log('LOGS',logs.slice(-25).join(' || '));
  const A=JSON.parse(after);
  const passed=!!(A.state.camera&&A.state.landmarker&&A.state.running&&A.state.fps>0&&!A.error&&A.overlayHidden&&A.cameraCardVisible);
  console.log('VERDICT',passed?'PASS':'FAIL');
  fs.writeFileSync('C:/Users/XKY/WorkBuddy/2026-11-13-13-38-32/air-paw/docs-camera-check.json',JSON.stringify({passed,dom:JSON.parse(await ev(`JSON.stringify({mediaDevices:!!navigator.mediaDevices?.getUserMedia,secureContext:window.isSecureContext,origin:location.origin})`)),samples,after:A,gestureSim:JSON.parse(sim),logs:logs.slice(-25)},null,2));
}catch(e){console.error('FAIL',e.message)}finally{ws?.close();chrome.kill()}
