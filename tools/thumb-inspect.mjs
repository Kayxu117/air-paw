// 取证：截取当前页面与九宫格缩略图，确认封面朝向/尺寸实际表现。
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
const CHROME='C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT=9337;
const OUT='C:/Users/XKY/WorkBuddy/2026-11-13-13-38-32/air-paw/docs-inspect';
fs.mkdirSync(OUT,{recursive:true});
const chrome=spawn(CHROME,['--headless=new','--no-sandbox','--disable-gpu-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader',`--remote-debugging-port=${PORT}`,'--user-data-dir=C:/Users/XKY/AppData/Local/Temp/airpaw-thumb-cdp','about:blank'],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const getJSON=u=>new Promise((res,rej)=>http.get(u,r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{try{res(JSON.parse(d))}catch(e){rej(e)}})}).on('error',rej));
let ws,seq=0,pending=new Map();
async function connect(t){ws=new WebSocket(t.webSocketDebuggerUrl);await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j});ws.onmessage=ev=>{const m=JSON.parse(ev.data);if(m.id&&pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id)}}}
function send(method,params={}){const id=++seq;return new Promise(r=>{pending.set(id,r);ws.send(JSON.stringify({id,method,params}))})}
async function ev(expr){const r=await send('Runtime.evaluate',{expression:expr,returnByValue:true,awaitPromise:true});return r.result?.result?.value}
try{
  let ts=null;for(let i=0;i<40&&!ts;i++){await sleep(250);try{ts=(await getJSON(`http://127.0.0.1:${PORT}/json/list`)).filter(t=>t.type==='page')}catch{}}
  if(!ts?.length)throw new Error('no target');
  await connect(ts[0]);await send('Page.enable');await send('Runtime.enable');
  await send('Page.navigate',{url:'http://127.0.0.1:5173/?demo=1'});
  await sleep(8000);
  const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
  fs.writeFileSync(`${OUT}/page-before.png`,Buffer.from(shot.result.data,'base64'));
  const thumbs=JSON.parse(await ev(`JSON.stringify(window.AirPaw.libraries.models.slice(0,6).map(m=>({name:m.name,thumb:m.thumb})))`));
  for(const [i,t] of thumbs.entries()){
    if(!t.thumb)continue;
    fs.writeFileSync(`${OUT}/thumb-${i}-${t.name}.png`,Buffer.from(t.thumb.split(',')[1],'base64'));
  }
  console.log('SAVED',thumbs.map(t=>t.name).join(', '));
}catch(e){console.error('FAIL',e.message);process.exitCode=1}finally{ws?.close();chrome.kill()}
