import {$,esc,S,hist} from '../state.js';
import {TCP} from '../data.js';
import {cfg,tport,post} from '../api.js';
import {head,navHtml,blockedHtml} from '../ui.js';
import {isDirect} from '../mode.js';
import {WHY_TCP} from '../direct.js';
/* ---------- custom ESC/POS ---------- */
const bit=(b,n)=>(b>>n)&1;
export function decodeTcp(hex,bytes,ascii){const k=hex.replace(/\s+/g,'').toLowerCase();if(!bytes.length)return 'No reply. The command may not be supported, or the printer is busy.';const b=bytes[0];
 if(k==='100401')return (bit(b,3)?'Offline':'Online');
 if(k==='100402')return [bit(b,2)&&'Cover is open',bit(b,3)&&'Feed button pressed',bit(b,5)&&'Stopped: paper end',bit(b,6)&&'Error'].filter(Boolean).join(', ')||'Cover closed, no feed button, no paper-end stop, no error';
 if(k==='100403')return [bit(b,3)&&'Cutter/mechanical error',bit(b,5)&&'Unrecoverable error',bit(b,6)&&'Recoverable error'].filter(Boolean).join(', ')||'No errors';
 if(k==='100404')return bit(b,5)||bit(b,6)?'Paper is out':(bit(b,2)||bit(b,3)?'Paper is running low':'Paper OK');
 if(k==='1d7201')return (b&0x0c)?'Paper is out':((b&3)?'Paper is running low':'Paper OK');
 if(k==='1d7202')return 'Drawer connector reads '+(bit(b,0)?'high':'low')+' (not reliable on this printer)';
 if(/^1d49(41|42|43|44|45)$/.test(k))return ascii.replace(/^_/,'').replace(/\.$/,'');
 return 'Raw reply only. No built-in explanation for these bytes.'}
export function vTcp(V){const f=S.fill&&S.fill.kind==='tcp'?S.fill.req:null;S.fill=null;
 if(isDirect()){V.innerHTML='<div class="wrap">'+blockedHtml('Custom ESC/POS bytes','Talk to the printer on its raw print port.',WHY_TCP+' Sending ESC/POS bytes, reading raw status replies and the preset queries all need that socket.')+'</div>';return}
 V.innerHTML='<div class="wrap">'+head('Custom ESC/POS bytes','Talk to the printer on its raw print port. The preset chips only ask questions. Any other bytes could print, cut, feed or open the drawer, so the app asks first.')+
 `<div class="card"><div class="chips" id="pre">${TCP.map(t=>`<button class="chip" data-x="${t[0]}">${esc(t[1])}</button>`).join('')}</div>
 <div class="row"><input id="hex" class="grow" value="10 04 01" spellcheck="false" aria-label="Hex bytes"><button class="btn primary" id="send">Send</button></div></div><div id="tout"></div></div>`;
 if(f)$('#hex').value=f.hex;
 $('#pre').onclick=e=>{const b=e.target.closest('[data-x]');if(b){$('#hex').value=b.dataset.x;$('#send').click()}};
 $('#send').onclick=async()=>{const hex=$('#hex').value;$('#tout').innerHTML='<div class="card muted">Sending...</div>';
  const req={...cfg(),port:tport(),hex,wait_ms:700};let r=await post('/api/tcp',req);
  if(r.needs_confirm){if(!confirm(r.needs_confirm)){$('#tout').innerHTML='<div class="card muted">Cancelled. Nothing was sent.</div>';return}req.confirmed=true;r=await post('/api/tcp',req)}
  hist.push({kind:'tcp',label:'bytes '+hex,req:{hex}});navHtml();
  if(r.error){$('#tout').innerHTML=`<div class="callout bad"><b>No usable reply.</b><br>${esc(r.error)}</div>`;return}
  $('#tout').innerHTML=`<div class="card"><p class="big">${esc(decodeTcp(r.sent,r.bytes,r.ascii))}</p><span class="sub">${r.ms} ms</span></div><details class="more" open><summary>Raw bytes</summary><div class="in"><pre>sent:   ${esc(r.sent.replace(/(..)/g,'$1 ').trim())}\nreply:  ${esc(r.hex||'(none)')}\ntext:   ${esc(r.ascii||'')}</pre></div></details>`}}
