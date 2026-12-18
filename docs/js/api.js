// Calls to the Python bridge, plus the printer-session handling of the original UI.
import {$,S} from './state.js';
import {bridgeBase,markBridgeDown} from './bridge.js';
export const NOHOST='Enter the printer IP address at the top first.';
/* POST JSON to the bridge. Never throws: failures come back as {error, bridgeDown?}. */
export async function post(u,o){
 let r;
 try{r=await fetch(bridgeBase()+u,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(o)})}
 catch(e){markBridgeDown();return {error:'Cannot reach the bridge at '+bridgeBase()+' ('+(e&&e.message||e)+'). Is it running? Open the Bridge settings at the top.',bridgeDown:true}}
 try{return await r.json()}
 catch(e){return {error:'The bridge refused the request (HTTP '+r.status+'). Its allowed-origin list may not include this page.',bridgeDown:true}}}
export const cfg=()=>({host:$('#host').value.trim(),port:+$('#hport').value||80});
export const tport=()=>+$('#tport').value||9100;
export function pill(k,t){const p=$('#pill');p.className='pill '+k;p.textContent=t}
export async function doLogin(){pill('wait','Logging in...');const r=await post('/api/login',{...cfg(),user:$('#user').value,password:$('#pass').value});
 if(r.error){S.loggedFor='';pill('bad',r.bridgeDown?'Bridge unreachable':'Printer unreachable');return {ok:false,error:r.error,bridgeDown:r.bridgeDown}}
 if(r.ok){S.loggedFor=cfg().host;pill('ok','Connected')}else{S.loggedFor='';pill('bad','Login failed')}return r}
export const ensure=async()=>!cfg().host?{ok:false,error:NOHOST}:S.loggedFor===cfg().host?{ok:true}:doLogin();
export const parse=t=>{try{return JSON.parse(t)}catch(e){return null}};
const mkReq=op=>({...cfg(),method:'POST',path:'/cgi-bin/api.cgi?opcode='+op,headers:{'Content-Type':'application/json'},body:JSON.stringify({params:[{opcode:op,param:{}}],timestamp:Date.now()}),use_session:true,timeout:15});
export async function callOp(op,needLogin){
 if(!cfg().host)return {fail:NOHOST};
 if(needLogin){const e=await ensure();if(!e.ok)return {fail:e.bridgeDown?e.error:e.error?'Cannot reach the printer ('+e.error+'). Check the IP address and network.':'The printer rejected the web user or password. Open Connection settings and check them.'}}
 const req=mkReq(op);let r=await post('/api/http',req);
 if(r.error)return {fail:r.bridgeDown?r.error:'Cannot reach the printer ('+r.error+'). Check the IP address and network.',req};
 let j=parse(r.body);
 if(needLogin&&j&&j.errcode===-1003){S.loggedFor='';const e=await ensure();if(e.ok){r=await post('/api/http',req);j=parse(r.body)}}
 return {req,r,j}}
export const resOf=x=>(x&&x.j&&x.j.data&&x.j.data[0]&&x.j.data[0].result)||{};
export const curlOf=q=>{let c=`curl -X ${q.method} 'http://${q.host}:${q.port}${q.path}'`;for(const[k,v] of Object.entries(q.headers||{}))c+=` -H '${k}: ${v}'`;if(q.use_session)c+=` -H 'XSRF-TOKEN: <token>' -H 'Cookie: TOKEN=<token>'`;if(q.body)c+=` --data '${q.body.replace(/'/g,"'\\''")}'`;return c};
export async function tq(hex,wait){if(!cfg().host)return {error:NOHOST};return post('/api/tcp',{...cfg(),port:tport(),hex,wait_ms:wait||500})}
