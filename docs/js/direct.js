// Direct mode: the page itself calls the printer with fetch(). No Python involved.
// What a browser cannot do, and this file therefore does not try:
//  - open raw TCP sockets (port 9100, port checks, telnet probe)
//  - set the Cookie header (the printer's own web UI sends Cookie: TOKEN=...)
// What it also depends on: the printer sending CORS headers, and (for an https page)
// the browser letting an https page call a plain http device (mixed content).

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

const FORBIDDEN=new Set(['cookie','cookie2','host','origin','referer','user-agent','content-length','connection','accept-encoding','date','expect','keep-alive','te','trailer','transfer-encoding','upgrade','via','dnt','access-control-request-headers','access-control-request-method']);
const TOKENS=new Map(); // host -> login token, in memory only

export const isLoopbackHost=h=>{h=String(h).toLowerCase();return h==='localhost'||h==='[::1]'||h==='::1'||/^127\./.test(h)||h.endsWith('.localhost')};
export function badTarget(host,port){
 if(!host)return 'Enter the printer IP address at the top first.';
 if(!/^[A-Za-z0-9._-]+$/.test(host)&&!/^\[[0-9a-fA-F:]+\]$/.test(host))return 'That printer address does not look valid. Use an IP address such as 192.168.1.50.';
 const p=Number(port);if(!Number.isInteger(p)||p<1||p>65535)return 'The web port must be a number from 1 to 65535.';
 return null}
export const printerUrl=(host,port,path)=>'http://'+host+':'+port+path;

/* One fetch with a timeout that also covers reading the body. Never throws. */
export async function run(url,init,ms,wantBody){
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
export const isFileOrigin=()=>location.protocol==='file:';
export const LAUNCH_SCRIPT='offline/launch-browser.sh';
const filePath=()=>{try{return decodeURIComponent(location.pathname)}catch(e){return location.pathname}};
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
 if(r.state==='answered'&&isFileOrigin())msg='The printer answered, but the browser would not let this local page (origin "null") send the request or read the reply. For a file opened from disk there is no mixed-content problem; the only blocker is CORS: the printer sends no Access-Control-Allow-Origin header (or does not answer the OPTIONS preflight). '+OFFLINE_REMEDY;
 else if(r.state==='answered')msg='The printer answered, but the browser would not let this page send the request or read the reply. Most likely the printer sends no CORS headers (Access-Control-Allow-Origin, and for JSON or XSRF-TOKEN requests the preflight answer). A web page cannot fix that. Run "Test printer" on the Connection page for details, or switch to bridge mode.';
 else if(r.state==='timeout')msg='Nothing answered within 4 seconds. Check the IP address, that the printer is on, and that this computer is on the same network.';
 else msg='The connection failed immediately. Either nothing is listening at '+host+':'+port+' (wrong address or port), or the browser blocked the call.'+(isFileOrigin()?' This page is a local file, so mixed content is not the cause. Chrome may have blocked it because the "local network" permission was denied for this page.':mixedLikely(host)?' This page is https and the printer is plain http, so the browser most likely blocked it as mixed content: allow "Insecure content" for this site (padlock icon, Site settings), or open the page from http://localhost, or use bridge mode.':' Chrome may also have blocked it because the "local network" permission was denied for this site.');
 diagCache.set(k,{t:Date.now(),msg});return msg}

/* Request objects are the ones the views already build for the bridge. Result has the bridge's shape. */
export async function directHttp(d){
 const method=(d.method||'GET').toUpperCase();let path=d.path||'/';if(!path.startsWith('/'))path='/'+path;
 const msg=needsConfirm(method,path);if(msg&&!d.confirmed)return {needs_confirm:msg};
 const bad=badTarget(d.host,d.port);if(bad)return {error:bad,direct:true,kind:'input'};
 const headers={},notes=[];
 for(const [k,v] of Object.entries(d.headers||{})){
  if(FORBIDDEN.has(k.toLowerCase())||/^(sec-|proxy-)/i.test(k))notes.push('Header "'+k+'" was not sent: browsers do not allow a page to set it.');
  else headers[k]=String(v)}
 if(d.use_session){const tok=TOKENS.get(d.host);if(tok)headers['XSRF-TOKEN']=tok}
 let body=d.body||undefined;
 if(body&&(method==='GET'||method==='HEAD')){body=undefined;notes.push('The body was not sent: browsers do not allow a body on '+method+'.')}
 const secs=Number(d.timeout)||15;
 const r=await run(printerUrl(d.host,d.port,path),{method,headers,body},secs*1000,true);
 if(!r.ok){
  if(r.kind==='timeout')return {error:'No answer within '+secs+' seconds.',direct:true,kind:'timeout',ms:r.ms};
  return {error:await explainFailure(d.host,d.port),direct:true,kind:'network',ms:r.ms}}
 const raw=r.text.slice(0,2000000);
 return {status:r.resp.status,reason:r.resp.statusText||'',headers:[...r.resp.headers.entries()],body:raw,size:new TextEncoder().encode(raw).length,ms:r.ms,notes,direct:true}}

const b64=s=>{let x='';new TextEncoder().encode(s).forEach(c=>x+=String.fromCharCode(c));return btoa(x)};
/* Login request only; returns the token without remembering it (the probe uses this directly). */
export async function loginRequest(d){
 const bad=badTarget(d.host,d.port);if(bad)return {error:bad,direct:true};
 // The printer's web UI sends Base64(UTF-8(password)); empty stays empty.
 const body=JSON.stringify({params:[{opcode:'0x2000',param:{account:{user:d.user||'admin',password:b64(d.password||'')}}}],timestamp:Date.now()});
 const r=await run(printerUrl(d.host,d.port,'/cgi-bin/api.cgi?opcode=0x2000'),{method:'POST',headers:{'Content-Type':'application/json'},body},15000,true);
 if(!r.ok)return {error:r.kind==='timeout'?'No answer within 15 seconds.':await explainFailure(d.host,d.port),direct:true,kind:r.kind,ms:r.ms};
 let token='',errcode=null;
 try{const j=JSON.parse(r.text);errcode=j.errcode;token=j.data[0].result.account.token||''}catch(e){}
 return {ok:!!token,token,errcode,ms:r.ms,status:r.resp.status,direct:true}}
export async function directLogin(d){
 const r=await loginRequest(d);if(r.error)return r;
 if(r.token)TOKENS.set(d.host,r.token);else TOKENS.delete(d.host);
 return {ok:r.ok,errcode:r.errcode,ms:r.ms,token_preview:r.token?r.token.slice(0,4)+'...':'',direct:true}}
export const directLogout=d=>{TOKENS.delete(d.host);return {ok:true}};
export const forgetTokens=()=>TOKENS.clear();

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
