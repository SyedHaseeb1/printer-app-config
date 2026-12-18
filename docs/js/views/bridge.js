// The Connection page: mode switch (Direct / Bridge), the "Test printer" panel for direct mode,
// the bridge address and setup help for bridge mode, and the first-run card.
import {$,esc,S} from '../state.js';
import {B,DEFAULT_BASE,bridgeBase,setBridgeBase,checkBridge,pageOrigin} from '../bridge.js';
import {head} from '../ui.js';
import {isDirect} from '../mode.js';
import {runProbe} from '../probe.js';
import {isFileOrigin,launchCommands} from '../direct.js';
import {SESSION,onSession,mountSession,setSessionTarget} from '../session.js';

const CMD='python3 printer_postman.py';
const cmdBox=(id,t)=>`<div class="cmd"><pre id="${id}">${esc(t)}</pre><button class="btn" data-copy="${id}">Copy</button></div>`;
const LV={ok:'OK',warn:'Warning',bad:'Problem',skip:'Skipped',info:'Note'};
const FS={yes:['yes','Works'],partial:['med','Partly'],maybe:['unk','Not known'],no:['no','Not possible']};

const modeSwitch=()=>{const d=isDirect();return `<div class="seg" role="group" aria-label="Mode">
 <button class="${d?'on':''}" data-mode="direct" aria-pressed="${d}"><b>Direct</b><small>This page calls the printer itself. No Python.</small></button>
 <button class="${d?'':'on'}" data-mode="bridge" aria-pressed="${!d}"><b>Bridge</b><small>A Python program on this computer calls the printer.</small></button></div>`};

export const firstRunLines=()=>isFileOrigin()?`<ul>
 <li><b>You opened this page from a file (offline).</b> The page calls the printer's IP address straight from your browser. No server, no Python, no internet.</li>
 <li><b>Works without login:</b> model and device type. Direct mode sends only simple requests (GET/POST, Content-Type text/plain, no custom headers), because this printer answers the CORS preflight with 501.</li>
 <li><b>Needs login, and may not work:</b> versions, network, Wi-Fi, print settings, cutter, Bluetooth, print log. The printer's own page authenticates with a Cookie header, which a web page cannot set. The Test printer page tries the token in the URL and JSON body (unverified guesses) and tells you the result. Otherwise use bridge mode.</li>
 <li><b>The one thing that can block it is CORS.</b> A file page has the origin "null". If the printer sends no CORS headers, the browser lets the request go out but hides the reply. There is no mixed-content problem for a local file.</li>
 <li><b>Remedy:</b> open this file with the offline launcher (<code>offline/launch-browser.sh</code>), a separate browser profile with web security off, used only for this tool. The Connection page shows the exact command.</li>
 <li><b>Cannot work in a browser:</b> raw port 9100 (live status, ESC/POS bytes, ticket printing), the port check, and login if the printer insists on the Cookie header.</li>
 <li><b>Not sure?</b> Run the test: it measures each of these against your printer and tells you what to change.</li></ul>`:`<ul>
 <li><b>Works without login:</b> model and device type. Direct mode sends only simple requests (GET/POST, Content-Type text/plain, no custom headers), because this printer answers the CORS preflight with 501.</li>
 <li><b>Needs login, and may not work:</b> versions, network, Wi-Fi, print settings, cutter, Bluetooth, print log. The printer's own page authenticates with a Cookie header, which a web page cannot set. The Test printer page tries the token in the URL and JSON body (unverified guesses) and tells you the result. Otherwise use bridge mode.</li>
 <li><b>Needs the printer's help:</b> the printer must send Access-Control-Allow-Origin on its replies, otherwise the browser hides every reply from this page.</li>
 <li><b>On https (GitHub Pages):</b> the browser blocks calls to a plain http printer unless you allow "Insecure content" for this site, or open the page from http://localhost.</li>
 <li><b>Cannot work in a browser:</b> raw port 9100 (live status, ESC/POS bytes, ticket printing), the port check, and login if the printer insists on the Cookie header.</li>
 <li><b>Not sure?</b> Run the test: it checks each of these against your printer and tells you what to change.</li></ul>`;

const offlineCard=()=>{if(!isFileOrigin())return '';const c=launchCommands();return `<div class="card"><h3>Offline: if the printer sends no CORS headers</h3>
 <p class="sub">This page is a local file, so the browser treats it as origin "null". If "Test printer" says the printer answered but the page may not read the reply, start your browser with the launcher. It opens only this file in a <b>separate, throwaway profile with web security turned off</b>.</p>
 ${cmdBox('cmdLaunch',c.script)}
 <p class="sub">Or by hand (Chrome, Chromium, Brave; Chrome needs the separate profile directory for the flag to work):</p>
 ${cmdBox('cmdManual',c.manual)}
 <div class="callout warn"><b>Use that browser window only for this tool.</b> With web security off, any page you open in it could read other sites. Do not sign in anywhere or browse the web in it, and close it when you are done.</div></div>`};
const SESS_LV={ready:'ok',denied:'bad',missing:'warn',idle:'info',starting:'info',off:'info'};
const sessionHtml=()=>`<div class="callout ${SESS_LV[SESSION.state]||'info'}"><b>${({ready:'Session window ready',denied:'Blocked by the browser',missing:'Could not start',idle:'Not open yet',starting:'Starting',off:'Not started'})[SESSION.state]||''}</b><br>${esc(SESSION.msg)}</div>`;
onSession(()=>{const el=$('#sessState');if(el)el.innerHTML=sessionHtml()});
const sessionCard=()=>`<div class="card"><h3>Reads that need login: the session window (launcher browser only)</h3>
 <p class="sub">This printer logs in with a cookie plus an XSRF-TOKEN header, which no ordinary web page can send. A window at the printer's own address can, like the printer's own web page does. With the browser started by <code>offline/launch-browser.sh</code> (web security off), this page can reach into that window: click <b>Open session window</b> in the bar at the bottom left, then log in again (Test login) or run the test with a login. In a normal browser the window opens but this page is not allowed to use it.</p>
 <div id="sessState">${sessionHtml()}</div>
 <div class="row" style="margin-top:8px"><button class="btn" id="sessShow">Show session bar</button></div></div>`;
const wireCopy=el=>el.querySelectorAll('[data-copy]').forEach(b=>b.onclick=()=>{navigator.clipboard.writeText($('#'+b.dataset.copy).textContent);b.textContent='Copied';setTimeout(()=>b.textContent='Copy',1200)});

export function vFirstRun(V){
 V.innerHTML='<div class="wrap">'+head('Welcome',isFileOrigin()?'Printer Postman, offline: this file talks to your printer by its IP address straight from the browser. No server, no Python.':'Printer Postman, direct mode: this page talks to your printer straight from the browser, with no Python.')+
 `<div class="card"><h3>Before you start</h3>${firstRunLines()}
  <div class="row" style="margin-top:14px"><button class="btn primary" id="frTest">Test printer</button><span class="sub" style="margin:0">Enter the printer's IP address in the box at the top first.</span></div><p class="sub" id="frMsg" style="color:var(--bad)"></p></div></div>`;
 $('#frTest').onclick=()=>{if(!$('#host').value.trim()){$('#frMsg').textContent='Type the printer IP address in the box at the top first.';$('#host').focus();return}location.hash='#bridge?test'}}

function stepHtml(s){return `<div class="pstep ${s.level}"><span class="bdg ${({ok:'yes',warn:'unk',bad:'high',skip:'no',info:'no'})[s.level]}">${LV[s.level]}</span><div><b>${esc(s.id.charAt(0))}) ${esc(s.title)}</b><p>${esc(s.text)}</p></div></div>`}
function verdictHtml(v){
 return `<h2>What this means</h2><div class="callout ${v.level}"><b>${esc(v.title)}</b><br>${esc(v.summary)}</div>
 <div class="card"><table class="t"><tr><th>Feature</th><th>In direct mode</th><th>Why</th></tr>${v.features.map(f=>`<tr><td>${esc(f.name)}</td><td><span class="bdg ${FS[f.state][0]}">${FS[f.state][1]}</span></td><td>${esc(f.why)}</td></tr>`).join('')}</table></div>
 <h2>What to try</h2><div class="card"><ul class="rem">${v.remedies.map(r=>`<li>${esc(r)}</li>`).join('')}</ul></div>`}

function directPanel(el,qs){
 const o=pageOrigin();
 el.innerHTML=`<div class="callout info">${esc('Direct mode: every printer call is made by your browser with fetch(). The page is '+(o==='null'?'a local file (origin "null")':o)+'.')}</div>
 <div class="card"><h3>What to expect</h3>${firstRunLines()}</div>${offlineCard()}${sessionCard()}
 <div class="card"><h3>Test printer</h3>
  <p class="sub">Checks, step by step, what this page can really do with the printer typed in the box at the top. It sends only read-only requests (the model name, and with a login test also the versions). Nothing is changed or printed.</p>
  <div class="two"><label class="f">Web user<input id="ptUser" value="${esc($('#user').value)}" spellcheck="false"></label><label class="f">Web password (optional, never stored)<input id="ptPass" type="password" autocomplete="off" placeholder="(empty)"></label></div>
  <label><input type="checkbox" id="ptLogin" style="padding:0"> Include a login test</label>
  <div class="row" style="margin-top:12px"><button class="btn primary" id="ptRun">Test printer</button><span class="sub" id="ptTarget" style="margin:0"></span></div>
  <div id="ptOut"></div></div>`;
 wireCopy(el);
 $('#sessShow').onclick=()=>{setSessionTarget($('#host').value.trim(),+$('#hport').value||80);mountSession()};
 $('#ptPass').oninput=()=>{if($('#ptPass').value)$('#ptLogin').checked=true};
 const target=()=>({host:$('#host').value.trim(),port:+$('#hport').value||80});
 const showT=()=>{const t=target();$('#ptTarget').textContent=t.host?'Target: http://'+t.host+':'+t.port:'No printer address yet. Enter it at the top.'};showT();
 let running=false;
 const go=async()=>{if(running)return;const t=target();if(!t.host){showT();$('#host').focus();return}
  running=true;$('#ptRun').disabled=true;showT();const out=$('#ptOut');delete out.dataset.verdict;
  const draw=(steps,busy)=>{out.innerHTML='<h2>Steps</h2><div class="card steps">'+steps.map(stepHtml).join('')+(busy?'<p class="sub">Testing...</p>':'')+'</div>'};
  draw([],true);
  const res=await runProbe({...t,user:$('#ptUser').value,password:$('#ptPass').value,login:$('#ptLogin').checked},(s,all)=>draw(all,true));
  draw(res.steps,false);out.insertAdjacentHTML('beforeend',verdictHtml(res.verdict));
  out.dataset.verdict=res.verdict.level;$('#ptPass').value='';
  running=false;$('#ptRun').disabled=false};
 $('#ptRun').onclick=go;
 if(qs==='test'&&target().host)go();
}

function bridgePanel(el){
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
 el.innerHTML=`<div class="callout info">Bridge mode: a small Python program on your computer (the bridge) talks to the printer. It can do the two things a browser cannot: raw TCP on port 9100 (live status, ESC/POS, ticket printing, port check) and the Cookie header. It is optional. <button class="btn" id="brRetry">Check again</button></div>`+
  (o==='null'?'<div class="callout warn"><b>This page is a local file.</b> Its origin is "null", which the bridge always refuses, so bridge mode cannot work from a file. Serve the <code>docs</code> folder over http (for example <code>python3 -m http.server 8000 --directory docs</code>) and allow that address, or stay in Direct mode.</div>':'')+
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
   <li>In bridge mode this page cannot reach a printer without the bridge. A page served over https also cannot call a plain http bridge on another machine.</li>
   <li>The PDF report is built by the bridge using Chromium or Chrome on its computer. Without one, you get a printable page instead.</li></ul></div></details>`;
 const recheck=async()=>{await checkBridge();S.render()};
 $('#brRetry').onclick=recheck;
 $('#brSave').onclick=async()=>{try{setBridgeBase($('#brUrl').value)}catch(e){$('#brErr').textContent=e.message;return}await recheck()};
 $('#brReset').onclick=async()=>{setBridgeBase(DEFAULT_BASE);await recheck()};
 wireCopy(el);
}

export function vConnection(V,qs){
 V.innerHTML='<div class="wrap">'+head('Connection','Choose how this page talks to the printer. The choice is remembered in this browser.')+modeSwitch()+'<div id="modeBody"></div></div>';
 const el=$('#modeBody');isDirect()?directPanel(el,qs):bridgePanel(el)}
