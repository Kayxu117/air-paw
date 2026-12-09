// 端到端验证四项改动：旧悬浮窗移除、帮助悬浮窗可折叠/放大、模型库 14 只单橘子猫、封面正面。
import { spawn } from 'node:child_process';import http from 'node:http';import fs from 'node:fs';
const CHROME='C:/Program Files/Google/Chrome/Application/chrome.exe',PORT=9340;
const chrome=spawn(CHROME,['--headless=new','--no-sandbox','--disable-gpu-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-cache','--disk-cache-size=1',`--remote-debugging-port=${PORT}`,`--user-data-dir=C:/Users/XKY/AppData/Local/Temp/airpaw-ui-${Date.now()}`,'about:blank'],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));const getJSON=u=>new Promise((res,rej)=>http.get(u,r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{try{res(JSON.parse(d))}catch(e){rej(e)}})}).on('error',rej));
let ws,seq=0,pending=new Map();async function connect(t){ws=new WebSocket(t.webSocketDebuggerUrl);await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j});ws.onmessage=ev=>{const m=JSON.parse(ev.data);if(m.id&&pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id)}}}function send(method,params={}){const id=++seq;return new Promise(r=>{pending.set(id,r);ws.send(JSON.stringify({id,method,params}))})}async function ev(e){const r=await send('Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true});if(r.result?.exceptionDetails)return {__err:r.result.exceptionDetails.text};return r.result?.result?.value}
const OUT='C:/Users/XKY/WorkBuddy/2026-11-13-13-38-32/air-paw/docs-ui-check.json';
try{
  let ts=null;for(let i=0;i<40&&!ts;i++){await sleep(250);try{ts=(await getJSON(`http://127.0.0.1:${PORT}/json/list`)).filter(t=>t.type==='page')}catch{}}
  await connect(ts[0]);await send('Page.enable');await send('Runtime.enable');
  await send('Page.navigate',{url:'http://127.0.0.1:5173/?debug=1&cb='+Date.now()});await sleep(7000);
  for(let i=0;i<14;i++){await ev(`document.querySelectorAll('.model-button')[${i}]?.click()`);await sleep(450)}
  const base=JSON.parse(await ev(`JSON.stringify({
    oldFloat:!!document.getElementById('gesture-float'),
    helpFloat:!!document.getElementById('help-float'),
    helpModal:!!document.getElementById('help-modal'),
    helpVisible:document.getElementById('help-float')?.classList.contains('is-visible'),
    buttons:document.querySelectorAll('.model-button').length,
    names:[...document.querySelectorAll('.model-button')].map(b=>b.title),
    thumbs:[...document.querySelectorAll('.model-button')].filter(b=>b.style.getPropertyValue('--model-image').includes('data:')).length
  })`));
  // 打开帮助 → 放大 → 折叠
  console.log('MODULE',await ev(`import('/js/modules/HelpFloat.js').then(m=>JSON.stringify({proto:Object.getOwnPropertyNames(m.HelpFloat.prototype)}))`));
  console.log('PRE_CLICK',await ev(`JSON.stringify({btn:!!document.getElementById('help-open'),overlay:document.getElementById('start-overlay')?.className,state:window.AirPaw?.state?.model?.loaded})`));
  console.log('TOGGLE_RESULT',await ev(`JSON.stringify({before:document.getElementById('help-float')?.className,ret:(()=>{try{return window.AirPaw.__helpToggle?.()}catch(e){return 'ERR:'+e.message+'|'+e.stack?.slice(0,200)}})(),after:document.getElementById('help-float')?.className})`));await sleep(400);
  const viaApi=await ev(`document.getElementById('help-float')?.classList.contains('is-visible')`);
  await ev(`document.getElementById('help-open')?.click()`);await sleep(400);
  const opened=await ev(`document.getElementById('help-float')?.classList.contains('is-visible')`);
  await ev(`document.getElementById('help-float-size')?.click()`);await sleep(400);
  const large=await ev(`document.getElementById('help-float')?.classList.contains('is-large')`);
  const largeW=await ev(`getComputedStyle(document.getElementById('help-float')).width`);
  await ev(`document.getElementById('help-float-toggle')?.click()`);await sleep(400);
  const collapsed=await ev(`document.getElementById('help-float')?.classList.contains('is-collapsed')`);
  await ev(`document.getElementById('help-float-close')?.click()`);await sleep(400);
  const closed=await ev(`!document.getElementById('help-float')?.classList.contains('is-visible')`);
  const passed=!base.oldFloat&&base.helpFloat&&!base.helpModal&&!base.helpVisible&&base.buttons===14&&base.thumbs===14&&base.names[0]==='橘子猫'&&!base.names.includes('橘子猫·旧版')&&opened&&large&&collapsed&&closed;
  const result={passed,base,ui:{viaApi,opened,large,largeW,collapsed,closed}};
  console.log('UI_CHECK',JSON.stringify(result));
  fs.writeFileSync(OUT,JSON.stringify(result,null,2));
  if(!passed)process.exitCode=1;
}catch(e){console.error('FAIL',e.message);process.exitCode=1}finally{ws?.close();chrome.kill()}
