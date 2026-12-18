import {$,esc,S,hist} from '../state.js';
import {OPS} from '../data.js';
import {cfg,post,ensure,parse} from '../api.js';
import {head,resultHtml,navHtml} from '../ui.js';
import {isDirect} from '../mode.js';
/* ---------- custom HTTP request ---------- */
export function vHttp(V){const f=S.fill&&S.fill.kind==='http'?S.fill.req:null;S.fill=null;
 V.innerHTML='<div class="wrap">'+head('Custom request','Build any HTTP request to the printer. Read-only calls send straight away. Anything that could change the printer asks you to confirm.')+
 (isDirect()?'<div class="callout info">Direct mode: this request is sent by your browser. The browser will not let a page set the <code>Cookie</code> header (or <code>Host</code>, <code>Origin</code>), and a reply can only be read if the printer sends CORS headers. Write calls ask you to confirm first, exactly as in bridge mode.</div>':'')+`<div class="card"><label class="f">Start from a read-only call<select id="tmpl"><option value="">Choose...</option>${Object.entries(OPS).map(([o,m])=>`<option value="${o}">${esc(m.t)} (${o})</option>`).join('')}</select></label>
 <div class="row"><select id="method"><option>POST</option><option>GET</option><option>PUT</option><option>DELETE</option></select><input id="path" class="grow" value="/cgi-bin/api.cgi?opcode=0x100b" spellcheck="false"><button class="btn primary" id="send">Send</button></div>
 <label class="f">Body<textarea id="body" rows="7" spellcheck="false"></textarea></label>
 <details class="more" style="margin:0 0 10px"><summary>Headers</summary><div class="in"><textarea id="headers" rows="3" spellcheck="false">{"Content-Type":"application/json"}</textarea></div></details>
 <label><input type="checkbox" id="usesess" style="padding:0"> Send login token (needed for most settings calls)</label></div><div id="cout"></div></div>`;
 const tpl=op=>JSON.stringify({params:[{opcode:op,param:{}}],timestamp:'{{now}}'},null,1).replace('"{{now}}"','{{now}}');
 $('#body').value=tpl('0x100b');$('#usesess').checked=false;
 if(f){$('#method').value=f.method;$('#path').value=f.path;$('#headers').value=JSON.stringify(f.headers);$('#body').value=f.rawBody||'';$('#usesess').checked=!!f.use_session}
 $('#tmpl').onchange=e=>{const o=e.target.value;if(!o)return;$('#method').value='POST';$('#path').value='/cgi-bin/api.cgi?opcode='+o;$('#body').value=tpl(o);$('#usesess').checked=!!OPS[o].login};
 $('#send').onclick=async()=>{let headers;try{headers=JSON.parse($('#headers').value||'{}')}catch(e){alert('Headers must be valid JSON');return}
  const raw=$('#body').value;const req={...cfg(),method:$('#method').value,path:$('#path').value,headers,body:raw?raw.replace(/\{\{now\}\}/g,Date.now()):null,rawBody:raw,use_session:$('#usesess').checked,timeout:15};
  $('#cout').innerHTML='<div class="card muted">Sending...</div>';
  if(req.use_session)await ensure();
  let r=await post('/api/http',req);
  if(r.needs_confirm){if(!confirm(r.needs_confirm)){$('#cout').innerHTML='<div class="card muted">Cancelled. Nothing was sent.</div>';return}req.confirmed=true;r=await post('/api/http',req)}
  hist.push({kind:'http',label:req.method+' '+(req.path.split('opcode=')[1]||req.path),req});navHtml();
  if(r.error){$('#cout').innerHTML=`<div class="callout bad"><b>No usable reply.</b><br>${esc(r.error)}</div>`;return}
  const m=/opcode=(0x[0-9a-fA-F]+)/.exec(req.path);
  $('#cout').innerHTML=resultHtml({req,r,j:parse(r.body)},m?m[1].toLowerCase():null)}}
