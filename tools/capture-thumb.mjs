// 用 CDP 抓取九宫格中已渲染的缩略图 dataURL，落盘为 PNG 供目视核对朝向/大小。
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
const CHROME='C:/Program Files/Google/Chrome/Application/chrome.exe', PORT=9337;
const chrome=spawn(CHROME,['--headless=new','--no-sandbox','--disable-gpu-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader',`--remote-debugging-port=${PORT}`,`--user-data-dir=C:/Users/XKY/AppData/Local/Temp/airpaw-thumb-${Date.now()}`,'about:blank'],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const getJSON=u=>new Promise((res,rej)=>http.get(u,r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{try{res(JSON.parse(d))}catch(e){rej(e)}})}).on('error',rej));
let ws,seq=0,pending=new Map();
async function connect(t){ws=new WebSocket(t.webSocketDebuggerUrl);await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j});ws.onmessage=ev=>{const m=JSON.parse(ev.data);if(m.id&&pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id)}}}
function send(method,params={}){const id=++seq;return new Promise(r=>{pending.set(id,r);ws.send(JSON.stringify({id,method,params}))})}
async function ev(expr){const r=await send('Runtime.evaluate',{expression:expr,returnByValue:true,awaitPromise:true});if(r.result?.exceptionDetails)return {__err:r.result.exceptionDetails.text};return r.result?.result?.value}
try{
  let ts=null;for(let i=0;i<40&&!ts;i++){await sleep(250);try{ts=(await getJSON(`http://127.0.0.1:${PORT}/json/list`)).filter(t=>t.type==='page')}catch{}}
  if(!ts?.length)throw new Error('no target');
  await connect(ts[0]);await send('Page.enable');await send('Runtime.enable');
  await send('Page.navigate',{url:'http://127.0.0.1:5173/?debug=1'});await sleep(7000);
  const n=await ev(`document.querySelectorAll('.model-button').length`);
  let saved=0;const names=[];
  for(let i=0;i<n;i++){
    await ev(`document.querySelectorAll('.model-button')[${i}]?.click()`);
    await sleep(1300);
    const item=JSON.parse(await ev(`JSON.stringify({img:document.querySelectorAll('.model-button')[${i}].style.getPropertyValue('--model-image'),name:document.querySelectorAll('.model-button')[${i}].title})`));
    names.push(item.name);
    const m=item.img.match(/url\("?(data:image\/png;base64,[^"')]+)"?\)/);
    if(!m){console.log('NOIMG',i,item.name);continue}
    fs.writeFileSync(`C:/Users/XKY/WorkBuddy/2026-11-13-13-38-32/air-paw/docs-thumb-${i}.png`,Buffer.from(m[1].split(',')[1],'base64'));
    saved++;
  }
  console.log('THUMBS',JSON.stringify({buttons:n,saved,names}));
}catch(e){console.error('FAIL',e.message)}finally{ws?.close();chrome.kill()}
