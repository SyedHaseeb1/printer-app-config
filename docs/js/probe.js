// "Test printer": a step-by-step capability check for direct mode. It only ever sends
// read-only requests (the model-name opcode 0x100b and, if asked, login plus read-only opcode 0x1006).
// The password is used for the login test only and is never stored.
import {SESSION,sessionReady} from './session.js';
import {run,reach,printerUrl,badTarget,isLoopbackHost,loginRequest,authProbe,isFileOrigin,OFFLINE_REMEDY} from './direct.js';

const API='/cgi-bin/api.cgi?opcode=';
const opBody=op=>JSON.stringify({params:[{opcode:op,param:{}}],timestamp:Date.now()});
const JSONH={'Content-Type':'application/json'},TEXTH={'Content-Type':'text/plain'};
const parse=t=>{try{return JSON.parse(t)}catch(e){return null}};

export async function runProbe(o,on){
 const steps=[];const R={};
 const add=(id,level,title,text)=>{const s={id,level,title,text};steps.push(s);if(on)on(s,steps);return s};
 const bad=badTarget(o.host,o.port);if(bad){add('input','bad','Printer address',bad);return {steps,verdict:verdictOf({})}}
 const {host,port}=o;
 /* (a) page origin and protocol */
 const https=location.protocol==='https:',loop=isLoopbackHost(host);
 R.mixed=https&&!loop;
 const o2=(location.protocol==='file:'||location.protocol==='data:')?'a local file':location.origin;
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
  for(const [id,t] of [['c','Can the page read the reply?'],['d','JSON and custom-header requests (preflight)'],['e','Login test']])add(id,'skip',t,'Skipped, because the printer could not be reached.');
  return {steps,verdict:verdictOf(R)}}
 /* (c) plain GET: can the page READ the response? */
 const c=await run(printerUrl(host,port,API+'0x100b'),{method:'GET'},8000,true);
 if(c.ok){R.read=true;const j=parse(c.text);add('c','ok','A plain GET: the page can read the printer\'s reply','HTTP '+c.resp.status+(c.resp.statusText?' '+c.resp.statusText:'')+', '+c.text.length+' characters in '+c.ms+' ms'+(j?', valid JSON'+(j.errcode!==undefined?' (errcode '+j.errcode+')':''):', not JSON')+'. '+(R.file?'Either the printer sends Access-Control-Allow-Origin for origin "null" (this printer class sends *), or this browser runs with web security off (the offline launcher does that).':'So the printer sends an Access-Control-Allow-Origin header that allows this page.'))}
 else{R.read=false;add('c','bad',c.kind==='timeout'?'The printer answered step b but not this request in time':'Answered, but the page may not read the reply',c.kind==='timeout'?'The request timed out after 8 seconds.':'Something answered in step b, yet the browser refused to hand the reply to this page. That is what happens when the printer sends no Access-Control-Allow-Origin header (or a different origin). Every call that needs the reply will fail in direct mode. '+(R.file?'A page cannot fix this; the browser can be started without that rule, see the remedy at the end.':'This cannot be fixed from the web page.'))}
 /* (c2) the request style direct mode really uses: POST, Content-Type text/plain, JSON body, no custom header, no preflight */
 const c2=await run(printerUrl(host,port,API+'0x100b'),{method:'POST',headers:TEXTH,body:opBody('0x100b')},8000,true);
 if(c2.ok){R.simple=true;const j=parse(c2.text);add('c2','ok','Works right now: POST with Content-Type text/plain (what direct mode sends)','No custom header, so the browser sends no preflight. The printer replied HTTP '+c2.resp.status+(j&&j.errcode!==undefined?' (errcode '+j.errcode+')':'')+' in '+c2.ms+' ms and the page could read it. The body is the same JSON the Python tool sends. This call only asked for the model name (read-only opcode 0x100b).')}
 else{R.simple=false;add('c2','bad','A POST with Content-Type text/plain is blocked',c2.kind==='timeout'?'Timed out after 8 seconds.':'This is the request style direct mode uses, and the browser still refused it or the printer sent no Access-Control-Allow-Origin on POST replies.')}
 /* (d) preflight: JSON POST, then text/plain POST with the XSRF-TOKEN header. Informational: direct mode does not send these. */
 const d1=await run(printerUrl(host,port,API+'0x100b'),{method:'POST',headers:JSONH,body:opBody('0x100b')},8000,true);
 if(d1.ok){R.d1=true;add('d1','ok','A JSON POST (Content-Type application/json) also goes through','The browser asked the printer first (an OPTIONS preflight) and the printer approved it. Direct mode does not need this, it sends text/plain.')}
 else{R.d1=false;add('d1',R.simple?'info':'bad','JSON requests are blocked (preflight refused)','Content-Type: application/json makes the browser send an OPTIONS preflight first, and the printer did not approve it. A printer that answers OPTIONS with 501 Not Implemented behaves exactly like this (the browser hides the status; check it with the curl command in the README). So JSON and custom-header requests are blocked, and text/plain requests work'+(R.simple?' (step c). Direct mode therefore never sends JSON or custom headers.':', but step c failed too.'))}
 const d2=await run(printerUrl(host,port,API+'0x100b'),{method:'POST',headers:{...TEXTH,'XSRF-TOKEN':'probe'},body:opBody('0x100b')},8000,true);
 if(d2.ok){R.d2=true;add('d2','ok','A request with the XSRF-TOKEN header goes through','The preflight for the custom header was approved (or this browser skips preflights, as the launcher profile does). So the token can also be sent as a header.')}
 else{R.d2=false;add('d2',R.simple?'info':'bad','The XSRF-TOKEN header is blocked (preflight refused)','Any custom header, such as XSRF-TOKEN, forces a preflight and the printer refuses it. The printer\'s own web page sends that header together with a Cookie; a page cannot do either in a normal browser.')}
 /* (e) optional login, then the authenticated-read attempt */
 if(!o.login)add('e','skip','Login test','Not run. Tick "Include a login test" to try it. The password is used once and never stored.');
 else if(!R.simple)add('e','skip','Login test','Skipped, because the text/plain POST is blocked (step c).');
 else{
  const l=await loginRequest({host,port,user:o.user,password:o.password});
  if(l.error){R.login='error';add('e','bad','The login request could not be sent or its reply could not be read',l.error)}
  else if(!l.ok){R.login='rejected';add('e','warn','The printer answered and refused the login','It replied (errcode '+(l.errcode===null?'none':l.errcode)+') but returned no token. Check the user name and password. An empty password is allowed only if the printer has none.')}
  else{
   R.login='ok';add('e','ok','Login worked (sent as text/plain, reply read)','The printer returned a token in '+l.ms+' ms.');
   const a=await authProbe(host,port,l.token);R.auth=a.state;R.authStrategy=a.strategy;R.attempts=a.attempts;
   const lines=a.attempts.map(x=>x.label+': '+x.text).join('. ');
   if(a.state==='ok'&&a.strategy==='session')add('e2','ok','Authenticated read worked through the session window (measured)','Read-only opcode 0x1006 was sent from inside the session window, which is at the printer\'s own address, with the login cookie and the XSRF-TOKEN header, the way the printer\'s own web page does it. The printer answered without "not authenticated". Pages that need login can be read.')
   else if(a.state==='ok')add('e2','ok','Authenticated read: the printer answered one way (UNVERIFIED guess)','Read-only opcode 0x1006 was tried with each way a page can present the token. Accepted: '+(a.attempts.find(x=>x.state==='accepted')||{}).label+'. Nothing documents this; it only means this printer answered without "not authenticated". Tried: '+lines+'.')
   else add('e2','warn','Authenticated read: every guess was refused (UNVERIFIED guesses)','Read-only opcode 0x1006 was sent after login with the token in the URL, in the JSON body, and as an XSRF-TOKEN header. The printer answered "not authenticated" or the browser blocked it. Result: '+lines+'. The printer\'s own page uses the Cookie header, which a page cannot set.')
  }}
 R.session=SESSION.state;
 add('g',SESSION.state==='ready'?'ok':'info','Session window (launcher browser only)',SESSION.state==='ready'?'Open at '+SESSION.origin+'. Login and reads that need login are sent from inside it.':SESSION.state==='off'?'Not started. In the launcher browser it starts by itself; elsewhere use "Show session bar" on this page.':SESSION.msg);
 return {steps,verdict:verdictOf(R)}}

/* (f) what the results mean */
export function verdictOf(R){
 const F=[];const f=(name,state,why)=>F.push({name,state,why});
 let level,title,summary;
 const AUTHMSG='Pages that need login (versions, network, Wi-Fi, print settings, cutter, Bluetooth, print log) are refused: the printer wants the Cookie header, which a page cannot set. Start the browser with offline/launch-browser.sh and open the session window, or use bridge mode.';
 if(R.reach!=='answered'){level='bad';title='This page cannot reach the printer';summary='Nothing could be tested beyond reachability.'}
 else if(!R.read&&!R.simple){level='bad';title='The printer answers, but this page may not read its replies';summary=R.file?'This local page reached the printer, but the printer sends no CORS header that allows origin "null", so the browser hides every reply. That is the only blocker. Open the page with the offline launcher (see What to try) and test again.':'The printer sends no usable CORS headers, so nothing the page requests can be read. Direct mode cannot work with this printer.'}
 else if(!R.simple){level='bad';title='Replies to GET can be read, but POST requests are blocked';summary='The API needs POST. Direct mode sends it as text/plain, and the browser or printer still refused it.'}
 else if(R.login==='error'){level='warn';title='Works without login; the login request failed';summary='Model and device type can be read. The login request could not be sent or its reply could not be read (see step e).'}
 else if(R.login==='rejected'){level='warn';title='Works without login; the printer refused the login';summary='The printer answered the login and returned no token. Check the user and password.'}
 else if(R.auth==='none'){level='warn';title='Works without login; reads that need login are refused';summary=AUTHMSG}
 else if(R.auth==='ok'&&R.authStrategy==='session'){level='ok';title='Direct mode works, including reads that need login (through the session window)';summary='Login and an authenticated read were sent from inside a window at the printer address, with the login cookie and the XSRF-TOKEN header, like the printer\'s own web page.'}
 else if(R.auth==='ok'){level='ok';title='Direct mode works, including reads that need login (unverified guess)';summary='Login and an authenticated read worked from this page, by presenting the token in a way that is a guess. Check that the values look right.'}
 else{level='ok';title='Direct mode works for reads that need no login';summary='Model and device type work. Run the test again with "Include a login test" to find out whether the printer accepts a token from a page.'}
 const readOK=R.reach==='answered'&&!!R.simple;
 const authOK=R.auth==='ok'?'yes':(R.auth==='none'||R.login==='error'||R.login==='rejected'||!readOK)?'no':'maybe';
 f('Model and device type (no login needed)',readOK?'yes':'no',readOK?'A text/plain POST of opcode 0x100b is readable.':'Blocked by the browser (see the steps above).');
 f('Settings, network, versions, print log (login needed)',authOK,authOK==='maybe'?'Not known until a login test is run.':authOK==='no'?'Needs a token the printer accepts from a page; it wants the Cookie header, which a page cannot send.':'Accepted via an unverified token placement.');
 f('Overview and report (printable)',readOK?(authOK==='yes'?'yes':'partial'):'no',readOK?'Built in the browser; sections that need login show why they are empty.':'Nothing can be read.');
 f('Custom request (with the same confirm-before-write)',readOK?(authOK==='yes'?'yes':'partial'):'no','Sent as GET/POST, Content-Type text/plain, no custom headers. Calls that need login follow the row above.');
 f('Live status, custom ESC/POS bytes, dummy ticket printing','no','These need raw TCP on port 9100, which a web page cannot open. Use bridge mode.');
 f('Port check and telnet probe','no','Needs raw TCP. Use bridge mode.');
 f('PDF saved by the bridge','no','Direct mode opens a printable page instead (Print, Save as PDF).');
 const rem=[];
 if(R.reach!=='answered'){
  rem.push('Check the printer IP address and web port at the top, and that the printer and this computer are on the same network.');
  if(R.file)rem.push('This page is a local file, so mixed content is not the problem. If you used the launcher, check that the printer is on the same network and that the Chrome "local network" prompt was not denied.');
  if(R.mixed)rem.push('This page is https and the printer is http. In Chrome or Edge: click the padlock or tune icon left of the address, open Site settings, set "Insecure content" to Allow, then reload.');
  rem.push('Chrome and Edge may ask whether this site may "look for and connect to devices on your local network". Choose Allow. If you chose Block earlier: padlock or tune icon, Site settings, "Local network access", Allow.');
 }
 if(R.reach==='answered'&&!R.simple){
  if(R.file)rem.push(OFFLINE_REMEDY);
  else rem.push('The missing CORS headers are the printer\'s; a page cannot add them. Switch to bridge mode (Connection page): the Python bridge makes the calls instead of the browser.');
  rem.push('Only if you control the printer firmware or a proxy in front of it: it must send Access-Control-Allow-Origin on GET and POST replies.');
 }
 if(R.mixed&&R.reach==='answered')rem.push('This page is https. If anything above failed, try: padlock or tune icon, Site settings, "Insecure content", Allow. Or open the same files from http://localhost (any static file server).');
 if(R.auth==='none')rem.push('To read pages that need login without Python: start the browser with offline/launch-browser.sh (the app then opens as a data: page, the only kind of local page Chrome lets reach into another window), click "Open session window" in the bar at the bottom left, then run this test again with a login. The window sits at the printer address, so the login cookie and the XSRF-TOKEN header are sent like the printer\'s own web page does. Otherwise use bridge mode (Python). Measured: without that window, even the launcher profile cannot send the Cookie.');
 if(R.login==='error')rem.push('The login request itself failed (step e). Fix reachability first; this is not a wrong password.');
 rem.push(R.file?'Anything that needs raw TCP (live status, ESC/POS, ticket printing, port check) cannot work in a browser at all, offline or not. Only the Python bridge can do it.':'Anything that needs raw TCP (live status, ESC/POS, ticket printing, port check) works only in bridge mode.');
 return {level,title,summary,features:F,remedies:rem}}
