// Where the Python bridge lives, and how to tell whether this page can use it.
// The browser cannot open raw TCP sockets or set the Cookie header, so every printer
// call goes through the bridge (printer_postman.py running on this computer).
const KEY='printerPostman.bridgeUrl';
export const DEFAULT_BASE='http://127.0.0.1:8765';
/* status: unknown | checking | ok | down | cors | mixed | wrong */
export const B={status:'unknown',msg:''};
const listeners=[];
export const onBridge=f=>listeners.push(f);
const emit=()=>listeners.forEach(f=>f(B));
const set=(status,msg)=>{B.status=status;B.msg=msg||'';emit()};

export function parseBase(v){
 let u;try{u=new URL(String(v).trim())}catch(e){throw new Error('That is not a valid address. Example: '+DEFAULT_BASE)}
 if(u.protocol!=='http:'&&u.protocol!=='https:')throw new Error('The address must start with http:// or https://');
 if(u.username||u.password||u.search||u.hash||u.pathname!=='/')throw new Error('Use only scheme, host and port, for example '+DEFAULT_BASE);
 return u.origin;
}
let memory=null; // used only if localStorage is unavailable
export function bridgeBase(){
 if(memory)return memory;
 try{const s=localStorage.getItem(KEY);return s?parseBase(s):DEFAULT_BASE}catch(e){return DEFAULT_BASE}
}
export function setBridgeBase(v){
 const b=parseBase(v);
 try{localStorage.setItem(KEY,b)}catch(e){/* private mode: keep for this visit only */ memory=b}
 return b;
}
const isLoopback=h=>h==='localhost'||h==='[::1]'||/^127\./.test(h);
/* A page opened from disk reports location.origin 'file://' but sends the request header Origin: null. */
export const pageOrigin=()=>(location.protocol==='file:'||location.protocol==='data:')?'null':location.origin;

export function markBridgeDown(){if(B.status==='ok')set('down','The bridge stopped answering.')}

export async function checkBridge(){
 const b=bridgeBase();set('checking','');
 const u=new URL(b);
 if(location.protocol==='https:'&&u.protocol==='http:'&&!isLoopback(u.hostname)){
  return set('mixed','This page is served over https, so the browser blocks calls to '+b+' (plain http on another machine). Use the bridge on this computer at '+DEFAULT_BASE+', or put the bridge behind https.');
 }
 const ctl=new AbortController();const timer=setTimeout(()=>ctl.abort(),4000);
 try{
  const r=await fetch(b+'/api/ping',{cache:'no-store',signal:ctl.signal});clearTimeout(timer);
  let j=null;try{j=await r.json()}catch(e){}
  if(j&&j.app==='printer-postman')return set('ok','');
  return set('wrong','Something answered at '+b+' (HTTP '+r.status+') but it is not the Printer Postman bridge. Check the address and port.');
 }catch(e){
  clearTimeout(timer);
  // A normal fetch fails the same way when nothing listens and when CORS blocks the reply.
  // A no-cors probe only succeeds if some server answered, which tells the two apart.
  const c2=new AbortController();const t2=setTimeout(()=>c2.abort(),4000);
  try{await fetch(b+'/api/ping',{mode:'no-cors',cache:'no-store',signal:c2.signal});clearTimeout(t2);
   return set('cors','A server answered at '+b+', but the browser will not let this page read the reply. Any HTTP status looks the same here. Most likely the bridge was not started with this page\'s address in its allowed list.');
  }catch(e2){clearTimeout(t2);
   return set('down','Nothing answered at '+b+'. The bridge is not running, the address or port is wrong, or the browser blocked the connection (for example the "local network access" permission was denied).');
  }
 }
}
