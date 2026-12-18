// "Session window": the one way a browser-only page can use the printer's Cookie + XSRF-TOKEN login.
//
// The printer's own web page logs in with a cookie (Set-Cookie: TOKEN=..., no SameSite) and then sends the Cookie plus an
// XSRF-TOKEN header. A page cannot do that cross-origin: the preflight for the header is refused (501) and Chrome neither
// stores nor sends a cross-site cookie. But a window that is itself at the printer's address is same-origin and first-party,
// so inside it a plain fetch() carries the cookie and may set XSRF-TOKEN, exactly like the printer's own page.
//
// Reaching into that window from this page needs the browser to run with web security off (offline/launch-browser.sh).
// The page that opens the window must not be a file:// page (Chrome never grants file pages that access), so the launcher
// opens the app from a blob: URL (a data: bootstrap decompresses the page and navigates to it). A user click is needed to open a pop-up window, and a click on a button in THIS page cannot
// be handed to a sandboxed frame, so the button lives in a small sandboxed frame (opaque origin, scripts and popups only) that
// owns the window and answers fetch requests over postMessage. Everything here is measured on mocks; see the README.

export const SESSION={state:'off',origin:'',msg:'Not started.'};
const subs=[];
export const onSession=f=>subs.push(f);
const emit=()=>subs.forEach(f=>{try{f(SESSION)}catch(e){}});
const set=(state,msg)=>{SESSION.state=state;SESSION.msg=msg||'';emit()};

/* The script that runs in the sandboxed frame. Kept free of backticks, dollar-brace, backslashes and a closing script tag:
   tools/build-offline.mjs hashes exactly this text for the Content-Security-Policy. */
/*HELPER-START*/
export const HELPER_JS=`let target='',w=null,last='';
const post=m=>parent.postMessage(m,'*');
const say=t=>{document.getElementById('st').textContent=t};
const check=()=>{if(!w||w.closed)return 'closed';try{void w.document.readyState;return 'ready'}catch(e){return 'denied'}};
const report=()=>{const s=check();if(s!==last){last=s;post({t:'status',state:s});say(s==='ready'?'Session window open':s==='denied'?'Browser blocks access (web security is on)':s==='closed'?'Session window closed':s)}};
document.getElementById('open').onclick=()=>{
 if(!target){say('Enter the printer address first');return}
 try{if(w&&!w.closed)w.close()}catch(e){}
 w=window.open(target,'ppsession','popup,width=460,height=340');
 if(!w){say('Pop-up blocked');post({t:'status',state:'blocked'});return}
 last='';setTimeout(report,1200);setTimeout(report,3000)};
setInterval(report,1500);
addEventListener('message',async e=>{if(e.source!==parent)return;const m=e.data||{};
 if(m.t==='target'){target=m.url;return}
 if(m.t==='fetch'){const r={t:'fetched',id:m.id};
  try{if(check()!=='ready')throw new Error('The session window is not usable ('+check()+')');
   const resp=await w.fetch(m.url,m.init);r.text=await resp.text();r.ok=true;r.status=resp.status;r.statusText=resp.statusText;r.headers=[...resp.headers.entries()]}
  catch(err){r.ok=false;r.err=String(err&&err.message||err)}
  post(r)}});
post({t:'hello'});`;
/*HELPER-END*/

const srcdoc=()=>'<!doctype html><meta charset="utf-8"><body style="margin:0;font:13px system-ui,sans-serif;color:#222;background:#fff">'+
 '<button id="open" style="position:absolute;left:8px;top:7px;height:30px;padding:0 12px;cursor:pointer">Open session window</button>'+
 '<span id="st" style="position:absolute;left:176px;top:14px;right:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Waiting for the printer address</span>'+
 '<script>'+HELPER_JS+'</script>';

let frame=null,dock=null,target='',nextId=1;const pending=new Map();

function onMessage(e){
 if(!frame||e.source!==frame.contentWindow)return;const m=e.data||{};
 if(m.t==='hello'){sendTarget();set('idle','Click "Open session window" in the bar at the bottom left.');return}
 if(m.t==='status'){
  if(m.state==='ready')set('ready','Session window open at '+SESSION.origin+'.');
  else if(m.state==='denied')set('denied','The browser does not let this page use the session window. Either web security is on (start the browser with offline/launch-browser.sh), or this is a file:// page, which Chrome never allows (the launcher opens a blob: page unless you pass --file).');
  else if(m.state==='blocked')set('idle','The pop-up was blocked. Allow pop-ups for this page and click the button again.');
  else if(m.state==='closed')set('idle','The session window was closed. Click "Open session window" to open it again.');
  return}
 if(m.t==='fetched'&&pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id)}}
window.addEventListener('message',onMessage);

function sendTarget(){if(frame&&frame.contentWindow&&target)frame.contentWindow.postMessage({t:'target',url:target+'/cgi-bin/api.cgi?opcode=0x100b'},'*')}
/* Tell the frame which printer the window should open. */
export function setSessionTarget(host,port){
 const o=host?'http://'+host+':'+port:'';if(o===target)return;
 target=o;SESSION.origin=o;if(SESSION.state==='ready'){set('idle','The printer address changed. Open the session window again.')}
 sendTarget()}

/* Show the bar (a small fixed panel with the sandboxed frame). Safe to call twice. */
export function mountSession(){
 if(frame)return;
 dock=document.createElement('div');dock.id='sessionDock';
 dock.style.cssText='position:fixed;left:10px;bottom:10px;z-index:50;box-shadow:0 2px 10px rgba(0,0,0,.25);border:1px solid #888;border-radius:6px;overflow:hidden;background:#fff';
 frame=document.createElement('iframe');frame.title='Session window control';
 frame.setAttribute('sandbox','allow-scripts allow-popups allow-popups-to-escape-sandbox');
 frame.style.cssText='width:480px;max-width:calc(100vw - 24px);height:44px;border:0;display:block';
 frame.srcdoc=srcdoc();dock.appendChild(frame);document.body.appendChild(dock);
 set('starting','Starting the session bar...');
 setTimeout(()=>{if(SESSION.state==='starting')set('missing','The session bar could not start (the page security policy blocks it).')},2500)}

export const sessionReady=(host,port)=>SESSION.state==='ready'&&SESSION.origin==='http://'+host+':'+port;

/* One fetch() made INSIDE the session window (same origin as the printer, cookies and custom headers allowed). Never throws. */
export function sessionFetch(url,init,ms){
 return new Promise(res=>{
  if(!frame||!frame.contentWindow)return res({ok:false,err:'The session bar is not running.'});
  const id=nextId++;const t=setTimeout(()=>{pending.delete(id);res({ok:false,err:'timeout'})},ms||15000);
  pending.set(id,m=>{clearTimeout(t);res(m)});
  try{frame.contentWindow.postMessage({t:'fetch',id,url,init},'*')}catch(e){clearTimeout(t);pending.delete(id);res({ok:false,err:String(e.message||e)})}})}
