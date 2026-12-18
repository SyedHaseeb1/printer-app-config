import {$,esc,S} from '../state.js';
import {B,DEFAULT_BASE,bridgeBase,setBridgeBase,checkBridge,pageOrigin} from '../bridge.js';
import {head} from '../ui.js';

const CMD='python3 printer_postman.py';
const cmdBox=(id,t)=>`<div class="cmd"><pre id="${id}">${esc(t)}</pre><button class="btn" data-copy="${id}">Copy</button></div>`;

export function vBridge(V){
 const o=pageOrigin(),ok=B.status==='ok',origin=o==='null'?'https://YOUR-NAME.github.io':o;
 const state={
  ok:['ok','<b>Connected.</b> The bridge at '+esc(bridgeBase())+' answered.'],
  checking:['info','Checking the bridge...'],
  unknown:['info','Not checked yet.'],
  down:['bad','<b>The bridge is not reachable.</b><br>'+esc(B.msg)],
  cors:['warn','<b>A server answered, but this page may not use it.</b><br>'+esc(B.msg)],
  mixed:['warn','<b>The browser blocks this address.</b><br>'+esc(B.msg)],
  wrong:['warn','<b>That is not the bridge.</b><br>'+esc(B.msg)]
 }[B.status]||['info',''];
 V.innerHTML='<div class="wrap">'+head('Bridge','This page runs in your browser. A browser cannot open raw TCP sockets or set the Cookie header, and this printer needs both, so a small Python program on your computer (the bridge) talks to the printer for it. Nothing in this page contacts a printer directly.',
   '<button class="btn primary" id="brRetry">Check again</button>')+
  `<div class="callout ${state[0]}" id="brState">${state[1]}</div>`+
  (ok?'':`<div class="card"><h3>1. Start the bridge on this computer</h3>
   <p class="sub">Download <code>printer_postman.py</code> from the project (Python 3, nothing to install) and run it in a terminal:</p>
   ${cmdBox('cmdBase',CMD)}
   <p class="sub">That serves the all-in-one original page at ${esc(DEFAULT_BASE)}. To use <b>this</b> page with it, the bridge must be told to accept this site. Run it like this instead:</p>
   ${cmdBox('cmdAllow',CMD+' --allow-origin '+origin)}
   <p class="sub">Then press <b>Check again</b>. Keep the terminal open while you test.</p></div>`)+
  `<div class="card"><h3>${ok?'':'2. '}Bridge address</h3>
   <div class="row"><input id="brUrl" class="grow" value="${esc(bridgeBase())}" spellcheck="false" aria-label="Bridge address"><button class="btn primary" id="brSave">Save and check</button><button class="btn" id="brReset">Use default</button></div>
   <p class="sub" id="brErr" style="color:var(--bad)"></p>
   <p class="sub">Saved in this browser only. Default ${esc(DEFAULT_BASE)}. This page's own address, which the bridge must allow, is <code>${esc(o)}</code>.</p></div>`+
  `<details class="more"><summary>What to expect, and what is not possible</summary><div class="in"><ul>
   <li>Chrome and Edge may ask to allow this site to "access devices on your local network" the first time. Choose Allow, otherwise the bridge cannot be reached.</li>
   <li>The bridge refuses every website that is not on its allowed list, and only ever talks to private LAN addresses. While it runs, a listed website can send requests to printers on your LAN through it, so list only sites you trust and stop the bridge when you are done.</li>
   <li>This page cannot reach a printer without the bridge. A page served over https also cannot call a plain http printer or bridge on another machine.</li>
   <li>The PDF report is built by the bridge using Chromium or Chrome on its computer. Without one, you get a printable page instead.</li></ul></div></details></div>`;
 const recheck=async()=>{await checkBridge();S.render()};
 $('#brRetry').onclick=recheck;
 $('#brSave').onclick=async()=>{try{setBridgeBase($('#brUrl').value)}catch(e){$('#brErr').textContent=e.message;return}await recheck()};
 $('#brReset').onclick=async()=>{setBridgeBase(DEFAULT_BASE);await recheck()};
 V.querySelectorAll('[data-copy]').forEach(b=>b.onclick=()=>{navigator.clipboard.writeText($('#'+b.dataset.copy).textContent);b.textContent='Copied';setTimeout(()=>b.textContent='Copy',1200)});
}
