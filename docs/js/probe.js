// "Test printer": a step-by-step capability check for direct mode. It only ever sends
// read-only requests (the model-name opcode 0x100b and, if asked, login plus opcode 0x1006).
// The password is used for the login test only and is never stored.
import {run,reach,printerUrl,badTarget,isLoopbackHost,loginRequest,isFileOrigin,OFFLINE_REMEDY} from './direct.js';

const API='/cgi-bin/api.cgi?opcode=';
const opBody=op=>JSON.stringify({params:[{opcode:op,param:{}}],timestamp:Date.now()});
const JSONH={'Content-Type':'application/json'};
const parse=t=>{try{return JSON.parse(t)}catch(e){return null}};

export async function runProbe(o,on){
 const steps=[];const R={};
 const add=(id,level,title,text)=>{const s={id,level,title,text};steps.push(s);if(on)on(s,steps);return s};
 const bad=badTarget(o.host,o.port);if(bad){add('input','bad','Printer address',bad);return {steps,verdict:verdictOf({})}}
 const {host,port}=o;
 /* (a) page origin and protocol */
 const https=location.protocol==='https:',loop=isLoopbackHost(host);
 R.mixed=https&&!loop;
 const o2=location.protocol==='file:'?'a local file':location.origin;
 R.file=isFileOrigin();
 if(R.file)add('a','info','This page is a local file (offline mode)','Origin: null (the browser\'s name for a page opened from disk). There is no mixed-content problem: a file page may call a plain http printer. The only thing that can stop a call is CORS, which the next steps measure. (Chrome may still ask once for permission to reach devices on your local network.)');
 else if(R.mixed)add('a','warn','This page is https, the printer is plain http','Page: '+o2+'. The printer at http://'+host+':'+port+' is not https, so the browser treats the call as mixed content and normally blocks it. Fixes are listed at the end. The next steps will show whether it is blocked in your browser.');
 else if(https)add('a','ok','This page is https, but the printer address is local','Page: '+o2+'. Browsers allow https pages to call http://localhost and http://127.0.0.1, so mixed content is not a problem for this address.');
 else add('a','ok','This page is plain http','Page: '+o2+'. An http page can call an http printer without a mixed-content block. (Chrome may still ask once for permission to reach devices on your local network.)');
 /* (b) does anything answer */
 const rc=await reach(host,port,5000);R.reach=rc.state;
 if(rc.state==='answered')add('b','ok','Something answers at '+host+':'+port,'A server replied in '+rc.ms+' ms. The browser hides its status code at this stage, so this only proves the address is alive.');
 else if(rc.state==='timeout')add('b','bad','No answer within 5 seconds','Nothing replied. Check the IP address and port, that the printer is on, and that this computer is on the same network. A firewall that silently drops packets looks the same.');
 else add('b','bad','The connection failed at once',(R.mixed?'Most likely the browser blocked it as mixed content (this page is https, the printer is http). ':'')+'Otherwise nothing listens at '+host+':'+port+' (connection refused, wrong address or port), or Chrome blocked it because the "local network" permission was denied for this site. The browser does not say which, so check these in order. Fixes are listed at the end.');
 if(R.reach!=='answered'){
  for(const [id,t] of [['c','Can the page read the reply?'],['d','Can the login request be made? (preflight)'],['e','Login test']])add(id,'skip',t,'Skipped, because the printer could not be reached.');
  return {steps,verdict:verdictOf(R)}}
 /* (c) plain GET: can the page READ the response? */
 const c=await run(printerUrl(host,port,API+'0x100b'),{method:'GET'},8000,true);
 if(c.ok){R.read=true;const j=parse(c.text);add('c','ok','The page can read the printer\'s reply','HTTP '+c.resp.status+(c.resp.statusText?' '+c.resp.statusText:'')+', '+c.text.length+' characters in '+c.ms+' ms'+(j?', valid JSON'+(j.errcode!==undefined?' (errcode '+j.errcode+')':''):', not JSON')+'. '+(R.file?'Either the printer sends CORS headers that allow origin "null", or this browser runs with web security off (the offline launcher does that).':'So the printer sends CORS headers that allow this page.'))}
 else{R.read=false;add('c','bad',c.kind==='timeout'?'The printer answered step b but not this request in time':'Answered, but the page may not read the reply',c.kind==='timeout'?'The request timed out after 8 seconds.':'Something answered in step b, yet the browser refused to hand the reply to this page. That is what happens when the printer sends no Access-Control-Allow-Origin header (or a different origin). Every call that needs the reply will fail in direct mode. '+(R.file?'A page cannot fix this; the browser can be started without that rule, see the remedy at the end.':'This cannot be fixed from the web page.'))}
 /* (d) preflight: JSON POST, then JSON POST with the XSRF-TOKEN header */
 const d1=await run(printerUrl(host,port,API+'0x100b'),{method:'POST',headers:JSONH,body:opBody('0x100b')},8000,true);
 if(d1.ok){R.d1=true;const j=parse(d1.text);add('d1','ok','A JSON POST (the login style) goes through','Content-Type: application/json makes the browser ask the printer first (an OPTIONS preflight). The printer allowed it and replied HTTP '+d1.resp.status+(j&&j.errcode!==undefined?' (errcode '+j.errcode+')':'')+' in '+d1.ms+' ms. This call only asked for the model name (read-only opcode 0x100b).')}
 else{R.d1=false;add('d1','bad','A JSON POST is blocked','The browser sent a preflight (OPTIONS) because of Content-Type: application/json, and the printer did not approve it (no answer to OPTIONS, or no Access-Control-Allow-Origin / -Headers / -Methods). Without this the login request cannot be made from a page.')}
 if(R.d1){
  const d2=await run(printerUrl(host,port,API+'0x100b'),{method:'POST',headers:{...JSONH,'XSRF-TOKEN':'probe'},body:opBody('0x100b')},8000,true);
  if(d2.ok){R.d2=true;add('d2','ok','A request with the XSRF-TOKEN header goes through','The printer lists XSRF-TOKEN in Access-Control-Allow-Headers, so calls made after login can carry the token header.')}
  else{R.d2=false;add('d2','bad','The XSRF-TOKEN header is blocked','Plain JSON posts work, but the preflight for the custom header XSRF-TOKEN was refused. Login might work, but later calls cannot carry the token.')}
 }else add('d2','skip','Request with the XSRF-TOKEN header','Skipped, because even a plain JSON post is blocked.');
 /* (e) optional login */
 if(!o.login)add('e','skip','Login test','Not run. Tick "Include a login test" to try it. The password is used once and never stored.');
 else if(!R.d1)add('e','skip','Login test','Skipped, because the login request cannot be made (step d).');
 else{
  const l=await loginRequest({host,port,user:o.user,password:o.password});
  if(l.error){R.login='error';add('e','bad','Login request failed',l.error)}
  else if(!l.ok){R.login='rejected';add('e','warn','The printer refused the login','It answered (errcode '+(l.errcode===null?'none':l.errcode)+') but returned no token. Check the user name and password. An empty password is allowed only if the printer has none.')}
  else{
   R.login='ok';
   const a=await run(printerUrl(host,port,API+'0x1006'),{method:'POST',headers:{...JSONH,'XSRF-TOKEN':l.token},body:opBody('0x1006')},8000,true);
   const j=a.ok?parse(a.text):null;const code=j&&j.errcode;
   if(!a.ok){R.auth='error';add('e','warn','Login worked, but the next call failed','The login returned a token in '+l.ms+' ms. A follow-up read with the XSRF-TOKEN header then failed: '+(a.kind==='timeout'?'timed out.':'blocked by the browser.'))}
   else if(code===-1003||code===-1002||a.resp.status===401||a.resp.status===403){R.auth='cookie';add('e','warn','Login worked, but the token header alone is not accepted','The printer gave a token, yet a read that sent only the XSRF-TOKEN header was refused (errcode '+(code===undefined?'none':code)+', HTTP '+a.resp.status+'). This printer most likely also wants the header Cookie: TOKEN=<token>, which a browser is forbidden to set. Settings pages cannot work in direct mode.')}
   else{R.auth='ok';add('e','ok','Login and an authenticated read both worked','Token received in '+l.ms+' ms; a read (opcode 0x1006) with only the XSRF-TOKEN header was accepted'+(code!==undefined?' (errcode '+code+')':'')+'. So the Cookie is not needed here.')}
  }}
 return {steps,verdict:verdictOf(R)}}

/* (f) what the results mean */
export function verdictOf(R){
 const F=[];const f=(name,state,why)=>F.push({name,state,why});
 let level,title,summary;
 if(R.reach!=='answered'){level='bad';title='This page cannot reach the printer';summary='Nothing could be tested beyond reachability.'}
 else if(!R.read){level='bad';title='The printer answers, but this page may not read its replies';summary=R.file?'This local page reached the printer, but the printer sends no CORS header that allows origin "null", so the browser hides every reply. That is the only blocker. Open the page with the offline launcher (see What to try) and test again.':'The printer sends no usable CORS headers, so nothing the page requests can be read. Direct mode cannot work with this printer.'}
 else if(!R.d1){level='bad';title='Replies can be read, but JSON requests are blocked';summary='The API needs JSON posts and the printer refuses the preflight, so the page cannot even log in.'}
 else if(!R.d2){level='warn';title='Login may work, but calls with the token header are blocked';summary='Only calls that need no login can be expected to work.'}
 else if(R.auth==='cookie'){level='warn';title='Only calls that need no login work (cookie-only authentication)';summary='The printer wants the Cookie header, which a browser cannot send.'}
 else if(R.auth==='ok'){level='ok';title='Direct mode should work for HTTP reads';summary='Login and an authenticated read worked from this page.'}
 else{level='ok';title='Direct mode looks workable, login not tested';summary='Reads that need no login should work. Run the test again with a password to find out whether the Cookie is needed.'}
 const readOK=R.reach==='answered'&&R.read&&R.d1;
 const authOK=R.auth==='ok'?'yes':(R.auth==='cookie'||R.d2===false||!readOK)?'no':'maybe';
 f('Model, serial and paper width (no login needed)',readOK?'yes':'no',readOK?'Plain JSON posts work.':'Blocked by the browser (see the steps above).');
 f('Settings, network, versions, print log (login needed)',authOK,authOK==='maybe'?'Not known until a login test is run.':authOK==='no'?'Needs a login whose token the printer accepts without the Cookie header.':'Token header alone is accepted.');
 f('Overview and report (printable, without ports and live status)',authOK==='no'&&!readOK?'no':(authOK==='yes'?'yes':'partial'),'Built in the browser from the reads above.');
 f('Custom request (with the same confirm-before-write)',readOK?(authOK==='yes'?'yes':'partial'):'no','Calls that need login follow the row above.');
 f('Live status, custom ESC/POS bytes, dummy ticket printing',  'no','These need raw TCP on port 9100, which a web page cannot open. Use bridge mode.');
 f('Port check and telnet probe','no','Needs raw TCP. Use bridge mode.');
 f('PDF saved by the bridge','no','Direct mode opens a printable page instead (Print, Save as PDF).');
 const rem=[];
 if(R.reach!=='answered'){
  rem.push('Check the printer IP address and web port at the top, and that the printer and this computer are on the same network.');
  if(R.file)rem.push('This page is a local file, so mixed content is not the problem. If you used the launcher, check that the printer is on the same network and that the Chrome "local network" prompt was not denied.');
  if(R.mixed)rem.push('This page is https and the printer is http. In Chrome or Edge: click the padlock or tune icon left of the address, open Site settings, set "Insecure content" to Allow, then reload.');
  rem.push('Chrome and Edge may ask whether this site may "look for and connect to devices on your local network". Choose Allow. If you chose Block earlier: padlock or tune icon, Site settings, "Local network access", Allow.');
 }
 if(R.reach==='answered'&&(!R.read||!R.d1||R.d2===false)){
  if(R.file)rem.push(OFFLINE_REMEDY);
  else rem.push('The missing CORS headers are the printer\'s; a page cannot add them. Switch to bridge mode (Connection page): the Python bridge makes the calls instead of the browser.');
  rem.push('Only if you control the printer firmware or a proxy in front of it: it must answer OPTIONS and send Access-Control-Allow-Origin, Access-Control-Allow-Methods (GET, POST) and Access-Control-Allow-Headers (Content-Type, XSRF-TOKEN).');
 }
 if(R.file&&R.reach==='answered'&&(!R.read||!R.d1||R.d2===false))rem.push('The launcher also skips the OPTIONS preflight, so JSON POSTs and the XSRF-TOKEN header are not blocked either. It cannot set the Cookie header.');
 if(R.mixed&&R.reach==='answered')rem.push('This page is https. If anything above failed, try: padlock or tune icon, Site settings, "Insecure content", Allow. Or open the same files from http://localhost (any static file server, for example the docs folder served on port 8000).');
 if(R.auth==='cookie')rem.push('Cookie-only login cannot be done by a browser. Use bridge mode for everything that needs login.');
 rem.push(R.file?'Anything that needs raw TCP (live status, ESC/POS, ticket printing, port check) cannot work in a browser at all, offline or not. Only the Python bridge can do it.':'Anything that needs raw TCP (live status, ESC/POS, ticket printing, port check) works only in bridge mode.');
 return {level,title,summary,features:F,remedies:rem}}
