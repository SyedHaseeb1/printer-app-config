import {$,esc,S} from '../state.js';
import {cfg,tport,post} from '../api.js';
import {head} from '../ui.js';
import {isDirect} from '../mode.js';
import {WHY_TCP} from '../direct.js';
/* ---------- dummy ticket ---------- */
function ticketLines(cols,title){const sep='-'.repeat(cols),two=(l,r)=>l+r.padStart(cols-l.length),d=new Date(),p=n=>String(n).padStart(2,'0');
 const now=d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+' '+p(d.getHours())+':'+p(d.getMinutes());
 const t=(title||'DUMMY TICKET').replace(/[^\x20-\x7e]/g,'?').slice(0,Math.floor(cols/2))||'DUMMY TICKET';
 return [['c',1,1,t],['c',0,0,'TEST ONLY - NOT A REAL RECEIPT'],['l',0,0,sep],['l',0,0,'Ticket No : D-000123'],['l',0,0,'Date      : '+now],['l',0,0,'Counter   : 01'],['l',0,0,sep],
  ['l',0,0,two('Coffee x2','7.00')],['l',0,0,two('Sandwich x1','5.50')],['l',0,0,two('Water x1','1.00')],['l',0,0,sep],['l',0,0,two('Subtotal','13.50')],['l',0,0,two('Tax 10%','1.35')],
  ['l',1,1,'TOTAL     14.85'],['l',0,0,sep],['c',0,0,'Thank you!'],['c',0,0,'This ticket is for testing']]}
function ticketBytes(lines,cut){const b=[0x1b,0x40];for(const [a,bold,big,t] of lines){b.push(0x1b,0x61,a==='c'?1:0,0x1b,0x45,bold?1:0,0x1d,0x21,big?0x11:0);for(const ch of t)b.push(ch.charCodeAt(0)&0x7f);b.push(10)}
 b.push(0x1b,0x45,0,0x1d,0x21,0,0x1b,0x61,0,0x1b,0x64,3);if(cut)b.push(0x1d,0x56,0x42,0);return b}
const hexOf=b=>b.map(x=>x.toString(16).padStart(2,'0')).join(' ');
export function vTicket(V){
 V.innerHTML='<div class="wrap">'+head('Dummy ticket','Build a short test ticket, preview it, and print it on the printer chosen at the top. Nothing is sent until you press Print and confirm.')+
 `<div class="tk"><div class="card"><label class="f">Title<input id="tkTitle" value="DUMMY TICKET" maxlength="24" spellcheck="false"></label>
  <label class="f">Characters per line<select id="tkCols"><option value="48">48 (80 mm paper)</option><option value="32">32 (58 mm paper)</option></select></label>
  <label><input type="checkbox" id="tkCut" checked style="padding:0"> Cut paper after printing</label>
  <div class="row" style="margin-top:16px"><button class="btn primary" id="tkPrint">Print on this printer...</button></div>${isDirect()?`<div class="callout warn" style="margin-top:12px"><b>Printing is not available in direct mode.</b><br>${esc(WHY_TCP)} You can still preview, download the .bin or copy the hex. To print the file from a terminal: <code>nc PRINTER_IP 9100 &lt; dummy_ticket.bin</code>. Or <button class="btn" data-mode="bridge">use bridge mode</button> to print from here.</div>`:''}
  <div class="row"><button class="btn" id="tkBin">Download .bin</button><button class="btn" id="tkHex">Copy hex</button></div>
  <p class="sub" id="tkNote"></p><div id="tkOut"></div>
  <p class="sub" style="font-size:12.5px">The preview assumes the printer fits this many characters per line. That was not measured on your printers, so a real print may wrap or space differently.</p></div>
  <div class="paperbox"><div class="paper" id="tkPaper"></div></div></div></div>`;
 const draw=()=>{const cols=+$('#tkCols').value,lines=ticketLines(cols,$('#tkTitle').value),bytes=ticketBytes(lines,$('#tkCut').checked);
  $('#tkPaper').style.width='calc('+cols+'ch + 28px)';
  $('#tkPaper').innerHTML=lines.map(l=>`<div style="text-align:${l[0]==='c'?'center':'left'};${l[1]?'font-weight:700;':''}${l[2]?'font-size:200%;line-height:1.1;':''}">${esc(l[3])||'&nbsp;'}</div>`).join('');
  $('#tkNote').textContent=bytes.length+' bytes. Printer: '+cfg().host+' (change it at the top).';S.tk=bytes};
 ['tkTitle','tkCols','tkCut'].forEach(i=>$('#'+i).oninput=draw);$('#host').oninput=draw;draw();
 $('#tkHex').onclick=()=>{navigator.clipboard.writeText(hexOf(S.tk));$('#tkHex').textContent='Copied';setTimeout(()=>$('#tkHex').textContent='Copy hex',1200)};
 $('#tkBin').onclick=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([new Uint8Array(S.tk)]));a.download='dummy_ticket.bin';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)};
 if(isDirect()){$('#tkPrint').disabled=true;$('#tkPrint').title='Needs bridge mode: '+WHY_TCP}
 $('#tkPrint').onclick=async()=>{if(isDirect())return;const bytes=S.tk,host=cfg().host;
  if(!confirm('This will PRINT a test ticket on '+host+' and use paper'+($('#tkCut').checked?' (it will also cut)':'')+'.\n\nContinue?'))return;
  $('#tkOut').innerHTML='<div class="callout info">Sending...</div>';
  const r=await post('/api/tcp',{...cfg(),port:tport(),hex:hexOf(bytes),wait_ms:500,confirmed:true});
  $('#tkOut').innerHTML=r.error?`<div class="callout bad"><b>Not sent.</b><br>${esc(r.error)}</div>`:`<div class="callout ok"><b>Sent ${bytes.length} bytes to ${esc(host)}.</b><br>The printer sends no reply to print data, so this does not prove it printed. Check the paper.</div>`}}
