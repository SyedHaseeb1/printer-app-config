// Direct mode: the page itself calls the printer with fetch(). No Python involved.
// This class of printer answers the CORS preflight (OPTIONS) with 501 Not Implemented and sends
// Access-Control-Allow-Origin: * on GET and POST replies. So direct mode only ever sends CORS "simple requests":
// GET/POST, no custom headers, Content-Type text/plain (the body is still the same JSON), credentials omitted.
// What a browser cannot do, and this file therefore does not try:
//  - open raw TCP sockets (port 9100, port checks, telnet probe)
//  - set the Cookie header (the printer's own web UI sends Cookie: TOKEN=...)
// What it also depends on: the printer sending CORS headers, and (for an https page)
// the browser letting an https page call a plain http device (mixed content).

import {sessionReady,sessionFetch,SESSION} from './session.js';

/* Copied from printer_postman.py: opcodes known to be read-only getters (plus login). */
export const READ_OPCODES=new Set(['0x1002','0x1004','0x1006','0x1008','0x100b','0x100c','0x100d','0x1016','0x101c','0x101e','0x1023','0x1027','0x2000']);

/* Same rules as needs_confirm_http() in printer_postman.py. Returns a message or null. */
export function needsConfirm(method,path){
 let u;try{u=new URL(path,'http://x')}catch(e){return method+' '+path+' could not be read. Send anyway?'}
 if(u.pathname==='/cgi-bin/api.cgi'){
  const op=u.searchParams.get('opcode')||'';
  if(!READ_OPCODES.has(op))return 'Opcode '+(op||'(none)')+' is not on the read-only list. It may CHANGE printer settings (network, password, print config). Send anyway?';
  return null}
 if(!['GET','HEAD'].includes(method.toUpperCase()))return method+' '+u.pathname+' is not a plain read. Send anyway?';
 return null}

export const WHY_TCP='This needs a raw TCP connection (port 9100), which a web page is not allowed to open.';
export const WHY_PORTS='Checking open ports needs raw TCP connections, which a web page is not allowed to open.';
export const WHY_PDF='A PDF file saved by the bridge needs the Python bridge. In direct mode the report opens as a printable page: choose Print, then Save as PDF.';

/* CORS-safelisted request headers. Anything else makes the browser send a preflight, which this printer refuses. */
const SIMPLE_HEADERS=new Set(['accept','accept-language','content-language','content-type']);
const SIMPLE_CT=/^\s*(text\/plain|application\/x-www-form-urlencoded|multipart\/form-data)\s*(;.*)?$/i;
const FORBIDDEN=new Set(['cookie','cookie2','host','origin','referer','user-agent','content-length','connection','accept-encoding','date','expect','keep-alive','te','trailer','transfer-encoding','upgrade','via','dnt','access-control-request-headers','access-control-request-method']);
const TOKENS=new Map(); // host -> login token, in memory only
const AUTH=new Map();   // host -> result of the authenticated-read attempt {state:'ok'|'none', strategy, attempts}
export const authInfo=host=>AUTH.get(host)||null;

/* Ways a page can present the login token WITHOUT a preflight (the first four) or with one (the last).
   The printer's own web UI sends Cookie: TOKEN=<tok> plus an XSRF-TOKEN header; a page can do neither in a normal browser.
   These are GUESSES: nothing documents that the printer accepts any of them. They are tried once after login, with a read-only opcode. */
export const STRATEGIES=[
 {id:'query-token',label:'token in the URL (&token=...)'},
 {id:'query-xsrf',label:'XSRF-TOKEN in the URL (&XSRF-TOKEN=...)'},
 {id:'body-token',label:'"token" in the JSON body, next to params'},
 {id:'body-xsrf',label:'"XSRF-TOKEN" in the JSON body, next to params'},
 {id:'header',label:'XSRF-TOKEN request header (needs a preflight; only a browser started without web security gets past it)'}];
const SESSION_STRATEGY={id:'session',label:'session window: login cookie plus XSRF-TOKEN header, sent from inside a window at the printer address (what the printer\'s own web page does)'};
const addQuery=(path,k,v)=>path+(path.includes('?')?'&':'?')+encodeURIComponent(k)+'='+encodeURIComponent(v);
const addBody=(body,k,v)=>{try{const o=JSON.parse(body);if(o&&typeof o==='object'&&!Array.isArray(o)){o[k]=v;return JSON.stringify(o)}}catch(e){}return body};
/* Returns the request with the token presented the given way. */
export function withToken(strategy,tok,{path,body,headers}){
 headers={...headers};
 switch(strategy){
  case 'query-token':path=addQuery(path,'token',tok);break;
  case 'query-xsrf':path=addQuery(path,'XSRF-TOKEN',tok);break;
  case 'body-token':body=addBody(body,'token',tok);break;
  case 'body-xsrf':body=addBody(body,'XSRF-TOKEN',tok);break;
  case 'header':case 'session':headers['XSRF-TOKEN']=tok;break;}
 return {path,body,headers}}

export const AUTH_NONE_MSG='The login worked, but the printer refuses the token in every way a web page can present it: in the URL, in the JSON body, and as an XSRF-TOKEN header (these are unverified guesses, see the Connection page). Its own web UI uses the Cookie header, which no web page may set, and a cookie set by the printer\'s reply is not sent back from a page, even in the launcher profile (measured). So pages that need login (versions, network, Wi-Fi, print settings, cutter, Bluetooth, print log) cannot be read from here. Fix without Python: start the browser with offline/launch-browser.sh and open the session window (bar at the bottom left), then log in again; that sends the Cookie from a window at the printer address. Or use bridge mode (Python). Without login, model and device type still work.';

export const isLoopbackHost=h=>{h=String(h).toLowerCase();return h==='localhost'||h==='[::1]'||h==='::1'||/^127\./.test(h)||h.endsWith('.localhost')};
export function badTarget(host,port){
 if(!host)return 'Enter the printer IP address at the top first.';
 if(!/^[A-Za-z0-9._-]+$/.test(host)&&!/^\[[0-9a-fA-F:]+\]$/.test(host))return 'That printer address does not look valid. Use an IP address such as 192.168.1.50.';
 const p=Number(port);if(!Number.isInteger(p)||p<1||p>65535)return 'The web port must be a number from 1 to 65535.';
 return null}
export const printerUrl=(host,port,path)=>'http://'+host+':'+port+path;

/* One fetch with a timeout that also covers reading the body. Never throws. */
export async function run(url,init,ms,wantBody,via){
 if(via==='session'){ // inside the session window: same origin as the printer, so cookies and custom headers are allowed
  const t0=performance.now();const r=await sessionFetch(url,{cache:'no-store',...init},ms);
  if(!r.ok)return {ok:false,kind:r.err==='timeout'?'timeout':'network',err:new Error(r.err),ms:Math.round(performance.now()-t0)};
  return {ok:true,resp:{status:r.status,statusText:r.statusText||'',headers:new Headers(r.headers||[]),type:'basic'},text:r.text||'',ms:Math.round(performance.now()-t0)}}
 const ctl=new AbortController();const t0=performance.now();const timer=setTimeout(()=>ctl.abort(),ms);
 try{
  const resp=await fetch(url,{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',...init,signal:ctl.signal});
  let text='';if(wantBody&&resp.type!=='opaque')text=await resp.text();
  clearTimeout(timer);return {ok:true,resp,text,ms:Math.round(performance.now()-t0)};
 }catch(e){
  clearTimeout(timer);
  return {ok:false,kind:(e&&e.name==='AbortError')?'timeout':'network',err:e,ms:Math.round(performance.now()-t0)};
 }}

/* Does anything answer at host:port? A no-cors request resolves for ANY answering server,
   whatever its status or CORS headers, and rejects when nothing answers or the browser blocks it. */
export async function reach(host,port,ms=4000){
 const r=await run(printerUrl(host,port,'/'),{method:'GET',mode:'no-cors'},ms,false);
 return r.ok?{state:'answered',ms:r.ms}:{state:r.kind==='timeout'?'timeout':'failed',ms:r.ms}}

/* Offline use: the page was opened straight from disk (offline/printer-postman.html), origin "null".
   There is no mixed-content problem there; CORS is the only thing that can stop a call. */
export const isFileOrigin=()=>location.protocol==='file:'||location.protocol==='data:';
export const LAUNCH_SCRIPT='offline/launch-browser.sh';
const filePath=()=>{if(location.protocol!=='file:')return '/path/to/printer-postman/index.html';try{return decodeURIComponent(location.pathname)}catch(e){return location.pathname}};
/* The exact commands for this very file (shown in messages, so the user can copy them). */
export const launchCommands=()=>{const f=filePath();
 return {script:'./'+LAUNCH_SCRIPT,
  manual:'chromium --user-data-dir=/tmp/printer-postman-profile --disable-web-security --disable-site-isolation-trials "file://'+f+'"'}};
export const OFFLINE_REMEDY='Open this page with the offline launcher instead (a separate, throwaway browser profile with web security off, used only for this tool): '+'./'+LAUNCH_SCRIPT+'  -  or by hand: chromium --user-data-dir=/tmp/printer-postman-profile --disable-web-security --disable-site-isolation-trials <this file>. Never browse other websites in that window.';
const mixedLikely=host=>location.protocol==='https:'&&!isLoopbackHost(host);
const diagCache=new Map();
/* Turn "TypeError: Failed to fetch" into something a person can act on. */
export async function explainFailure(host,port){
 const k=host+':'+port,c=diagCache.get(k);if(c&&Date.now()-c.t<5000)return c.msg;
 const r=await reach(host,port,4000);let msg;
 if(r.state==='answered'&&isFileOrigin())msg='The printer answered, but the browser would not let this local page (origin "null") read the reply. For a file opened from disk there is no mixed-content problem; the only blocker is CORS: the printer sends no Access-Control-Allow-Origin header (or does not answer the OPTIONS preflight). '+OFFLINE_REMEDY;
 else if(r.state==='answered')msg='The printer answered, but the browser would not let this page read the reply. Direct mode only sends simple requests (no custom headers, text/plain), so the most likely cause is that the printer sends no Access-Control-Allow-Origin header. A web page cannot fix that. Run "Test printer" on the Connection page for details, or switch to bridge mode.';
 else if(r.state==='timeout')msg='Nothing answered within 4 seconds. Check the IP address, that the printer is on, and that this computer is on the same network.';
 else msg='The connection failed immediately. Either nothing is listening at '+host+':'+port+' (wrong address or port), or the browser blocked the call.'+(isFileOrigin()?' This page is a local file, so mixed content is not the cause. Chrome may have blocked it because the "local network" permission was denied for this page.':mixedLikely(host)?' This page is https and the printer is plain http, so the browser most likely blocked it as mixed content: allow "Insecure content" for this site (padlock icon, Site settings), or open the page from http://localhost, or use bridge mode.':' Chrome may also have blocked it because the "local network" permission was denied for this site.');
 diagCache.set(k,{t:Date.now(),msg});return msg}

/* Request objects are the ones the views already build for the bridge. Result has the bridge's shape. */
export async function directHttp(d){
 const method=(d.method||'GET').toUpperCase();let path=d.path||'/';if(!path.startsWith('/'))path='/'+path;
 const msg=needsConfirm(method,path);if(msg&&!d.confirmed)return {needs_confirm:msg};
 const bad=badTarget(d.host,d.port);if(bad)return {error:bad,direct:true,kind:'input'};
 if(method!=='GET'&&method!=='POST'&&method!=='HEAD')return {error:'Direct mode only sends GET and POST (CORS simple requests). '+method+' would need a preflight, which this printer refuses (501).',direct:true,kind:'input'};
 const headers={},notes=[];let via;
 for(const [k,v] of Object.entries(d.headers||{})){
  const lk=k.toLowerCase();
  if(lk==='content-type'){if(SIMPLE_CT.test(String(v)))headers[k]=String(v);else notes.push('Content-Type "'+v+'" was sent as text/plain: it would force a CORS preflight, which this printer answers with 501. The body is unchanged.');continue}
  if(SIMPLE_HEADERS.has(lk)){headers[k]=String(v);continue}
  if(FORBIDDEN.has(lk)||/^(sec-|proxy-)/i.test(k))notes.push('Header "'+k+'" was not sent: browsers do not allow a page to set it.');
  else notes.push('Header "'+k+'" was not sent: a custom header forces a CORS preflight (OPTIONS), which this printer answers with 501, so the browser would block the whole request.')}
 let body=d.body||undefined;
 if(body&&(method==='GET'||method==='HEAD')){body=undefined;notes.push('The body was not sent: browsers do not allow a body on '+method+'.')}
 if(body&&!Object.keys(headers).some(k=>k.toLowerCase()==='content-type'))headers['Content-Type']='text/plain';
 if(d.use_session){
  const tok=TOKENS.get(d.host),a=AUTH.get(d.host);
  if(tok&&a&&a.state==='ok'){const w=withToken(a.strategy,tok,{path,body,headers});path=w.path;body=w.body;Object.assign(headers,w.headers);
   if(a.strategy==='session'){via='session';notes.push('Sent from the session window (same origin as the printer): login cookie plus XSRF-TOKEN header, like the printer\'s own web page.')}
   else notes.push('The login token was added as: '+(STRATEGIES.find(x=>x.id===a.strategy)||{}).label+' (an unverified guess that this printer answered).')}
  else if(tok)notes.push('No way of presenting the login token was found, so this request carries none.')}
 const secs=Number(d.timeout)||15;
 const r=await run(printerUrl(d.host,d.port,path),{method,headers,body},secs*1000,true,via);
 if(!r.ok){
  if(r.kind==='timeout')return {error:'No answer within '+secs+' seconds.',direct:true,kind:'timeout',ms:r.ms};
  return {error:await explainFailure(d.host,d.port),direct:true,kind:'network',ms:r.ms}}
 const raw=r.text.slice(0,2000000);
 return {status:r.resp.status,reason:r.resp.statusText||'',headers:[...r.resp.headers.entries()],body:raw,size:new TextEncoder().encode(raw).length,ms:r.ms,notes,direct:true}}

const b64=s=>{let x='';new TextEncoder().encode(s).forEach(c=>x+=String.fromCharCode(c));return btoa(x)};
/* Login request only; returns the token without remembering it (the probe uses this directly).
   Sent as a simple request: POST, Content-Type text/plain, the same JSON body as the Python tool. */
export async function loginRequest(d){
 const bad=badTarget(d.host,d.port);if(bad)return {error:bad,direct:true};
 // The printer's web UI sends Base64(UTF-8(password)); empty stays empty.
 const body=JSON.stringify({params:[{opcode:'0x2000',param:{account:{user:d.user||'admin',password:b64(d.password||'')}}}],timestamp:Date.now()});
 const r=await run(printerUrl(d.host,d.port,'/cgi-bin/api.cgi?opcode=0x2000'),{method:'POST',headers:{'Content-Type':'text/plain'},body},15000,true,sessionReady(d.host,d.port)?'session':undefined);
 if(!r.ok)return {error:r.kind==='timeout'?'No answer within 15 seconds.':await explainFailure(d.host,d.port),direct:true,kind:r.kind,ms:r.ms};
 let token='',errcode=null;
 try{const j=JSON.parse(r.text);errcode=j.errcode;token=j.data[0].result.account.token||''}catch(e){}
 return {ok:!!token,token,errcode,ms:r.ms,status:r.resp.status,direct:true}}

/* After a login: ask the read-only opcode 0x1006 once per token-presenting guess and note which one the printer
   answered without "not authenticated" (-1003 / -1002). Stops at the first that works. Sends no write opcode. */
export async function authProbe(host,port,token,opcode='0x1006'){
 const attempts=[];let strategy=null;
 const list=sessionReady(host,port)?[SESSION_STRATEGY,...STRATEGIES]:STRATEGIES;
 for(const st of list){
  const w=withToken(st.id,token,{path:'/cgi-bin/api.cgi?opcode='+opcode,body:JSON.stringify({params:[{opcode,param:{}}],timestamp:Date.now()}),headers:{'Content-Type':'text/plain'}});
  const r=await run(printerUrl(host,port,w.path),{method:'POST',headers:w.headers,body:w.body},8000,true,st.id==='session'?'session':undefined);
  let a;
  if(!r.ok)a={id:st.id,label:st.label,state:'blocked',text:r.kind==='timeout'?'no answer in time':(st.id==='header'?'blocked by the browser (the preflight is refused)':'failed')};
  else{let j=null;try{j=JSON.parse(r.text)}catch(e){}
   const code=j&&j.errcode;
   if(!j)a={id:st.id,label:st.label,state:'odd',text:'HTTP '+r.resp.status+', reply was not JSON'};
   else if(code===-1003||code===-1002||r.resp.status===401||r.resp.status===403)a={id:st.id,label:st.label,state:'refused',text:'refused (errcode '+code+', "not authenticated")'};
   else a={id:st.id,label:st.label,state:'accepted',text:'answered without a login error (errcode '+(code===undefined?'none':code)+')'}}
  attempts.push(a);if(a.state==='accepted'){strategy=st.id;break}}
 return {state:strategy?'ok':'none',strategy,attempts}}

export async function directLogin(d){
 const r=await loginRequest(d);if(r.error)return r;
 if(r.token){TOKENS.set(d.host,r.token);AUTH.set(d.host,await authProbe(d.host,d.port,r.token))}else{TOKENS.delete(d.host);AUTH.delete(d.host)}
 return {ok:r.ok,errcode:r.errcode,ms:r.ms,token_preview:r.token?r.token.slice(0,4)+'...':'',direct:true,auth:AUTH.get(d.host)||null}}
export const directLogout=d=>{TOKENS.delete(d.host);AUTH.delete(d.host);return {ok:true}};
export const forgetTokens=()=>{TOKENS.clear();AUTH.clear()};

/* Same entry points as the bridge's JSON API, so the views do not care which mode is on. */
export async function directPost(u,o){
 switch(u){
  case '/api/http':return directHttp(o);
  case '/api/login':return directLogin(o);
  case '/api/logout':return directLogout(o);
  case '/api/tcp':return {error:WHY_TCP+' Use bridge mode.',direct:true,unavailable:true};
  case '/api/ports':return {error:WHY_PORTS+' Use bridge mode.',direct:true,unavailable:true};
  case '/api/pdf':return {error:WHY_PDF,direct:true,unavailable:true};
  default:return {error:'Unknown call '+u,direct:true}}}
